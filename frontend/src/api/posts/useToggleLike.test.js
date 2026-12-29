import React from "react";

import { InfiniteQueryObserver, QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { postsKeys } from "@/api/posts/postsOptions";
import { useToggleLike } from "@/api/posts/useToggleLike";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({ apiRequest: (...args) => mockApiRequest(...args) }));

const list = (...posts) => ({ pages: [{ posts }], pageParams: [null] });
const post = (id, overrides = {}) => ({ id, likedByMe: false, likeCount: 4, ...overrides });

const deferRequests = () => {
  const requests = [];
  mockApiRequest.mockImplementation(
    (endpoint, options) =>
      new Promise((resolve, reject) => requests.push({ endpoint, method: options.method, resolve, reject }))
  );
  return requests;
};

describe("useToggleLike", () => {
  let queryClient;
  let wrapper;
  let errorSpy;

  const likeState = (key) => {
    const { likedByMe, likeCount } = queryClient.getQueryData(key).pages[0].posts.find(({ id }) => id === "p1");
    return [likedByMe, likeCount];
  };

  beforeEach(() => {
    mockApiRequest.mockReset();
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } }
    });
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
    queryClient.setQueryData(postsKeys.feed, list(post("p1"), post("p2")));
    queryClient.setQueryData(postsKeys.ofUser("user-1"), list(post("p1")));
  });

  afterEach(() => {
    errorSpy.mockRestore();
    queryClient.clear();
  });

  it("likes at once in the feed and in the profile, then takes over the count of the server", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleLike("p1"), { wrapper });

    await act(async () => result.current.mutate({ liked: true }));

    expect(likeState(postsKeys.feed)).toEqual([true, 5]);
    expect(likeState(postsKeys.ofUser("user-1"))).toEqual([true, 5]);
    expect(queryClient.getQueryData(postsKeys.feed).pages[0].posts[1]).toEqual(post("p2"));
    expect(mockApiRequest).toHaveBeenCalledWith("/posts/p1/like", { method: "POST" });

    // Inzwischen haben auch andere geliked
    await act(async () => requests[0].resolve({ likeCount: 9, likedByMe: true }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(likeState(postsKeys.feed)).toEqual([true, 9]);
  });

  it("removes a like", async () => {
    queryClient.setQueryData(postsKeys.feed, list(post("p1", { likedByMe: true })));
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleLike("p1"), { wrapper });

    await act(async () => result.current.mutate({ liked: false }));

    expect(likeState(postsKeys.feed)).toEqual([false, 3]);
    expect(requests).toMatchObject([{ endpoint: "/posts/p1/like", method: "DELETE" }]);
    await act(async () => requests[0].resolve({ likeCount: 3, likedByMe: false }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it("jumps back and marks the lists as outdated when the like fails", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleLike("p1"), { wrapper });
    await act(async () => result.current.mutate({ liked: true }));
    expect(likeState(postsKeys.feed)).toEqual([true, 5]);

    await act(async () => requests[0].reject(Object.assign(new Error("404"), { code: "post_not_found" })));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(likeState(postsKeys.feed)).toEqual([false, 4]);
    expect(likeState(postsKeys.ofUser("user-1"))).toEqual([false, 4]);
    expect(queryClient.getQueryState(postsKeys.feed).isInvalidated).toBe(true);
  });

  // Like kommt an, das schnelle Entfernen danach scheitert: der Server führt das Like, also zeigt es auch die App
  it("falls back to the state the server confirmed last", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleLike("p1"), { wrapper });
    await act(async () => result.current.mutate({ liked: true }));
    await act(async () => result.current.mutate({ liked: false }));
    expect(requests).toHaveLength(1);

    await act(async () => requests[0].resolve({ likeCount: 5, likedByMe: true }));
    await waitFor(() => expect(requests).toHaveLength(2));
    // Die Antwort auf das erste Tippen überschreibt das zweite nicht
    expect(likeState(postsKeys.feed)).toEqual([false, 4]);

    await act(async () => requests[1].reject(new Error("offline")));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(likeState(postsKeys.feed)).toEqual([true, 5]);
  });

  // Ein laufendes Nachladen mit dem Stand vor dem Like darf das Herz nicht zurücksetzen und läuft danach neu
  it("restarts a running refetch instead of letting it overwrite the like", async () => {
    const answers = [];
    const observer = new QueryObserver(queryClient, {
      queryKey: postsKeys.feed,
      queryFn: () => new Promise((resolve) => answers.push(resolve)),
      staleTime: Infinity
    });
    const unsubscribe = observer.subscribe(() => {});
    observer.refetch();
    await waitFor(() => expect(answers).toHaveLength(1));

    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleLike("p1"), { wrapper });
    await act(async () => result.current.mutate({ liked: true }));
    await act(async () => answers[0](list(post("p1"))));
    expect(likeState(postsKeys.feed)).toEqual([true, 5]);

    await act(async () => requests[0].resolve({ likeCount: 5, likedByMe: true }));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[1](list(post("p1", { likedByMe: true, likeCount: 6 }))));
    await waitFor(() => expect(likeState(postsKeys.feed)).toEqual([true, 6]));
    unsubscribe();
  });

  // Am Listenende lädt gerade die nächste Seite: das Like bricht sie ab und muss sie danach nachholen
  it.each([
    ["succeeds", true],
    ["fails", false]
  ])("still loads the next page when the like %s", async (_name, succeeds) => {
    const serverPost = post("p1", succeeds ? { likedByMe: true, likeCount: 5 } : {});
    const nextPages = [];
    const observer = new InfiniteQueryObserver(queryClient, {
      queryKey: postsKeys.feed,
      queryFn: ({ pageParam }) =>
        pageParam ? new Promise((resolve) => nextPages.push(resolve)) : Promise.resolve({ posts: [serverPost] }),
      initialPageParam: null,
      getNextPageParam: (_page, pages) => (pages.length < 2 ? "p1" : undefined),
      staleTime: Infinity
    });
    const unsubscribe = observer.subscribe(() => {});
    observer.fetchNextPage();
    await waitFor(() => expect(nextPages).toHaveLength(1));

    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleLike("p1"), { wrapper });
    await act(async () => result.current.mutate({ liked: true }));
    await act(async () =>
      succeeds ? requests[0].resolve({ likeCount: 5, likedByMe: true }) : requests[0].reject(new Error("offline"))
    );

    await waitFor(() => expect(nextPages).toHaveLength(2));
    await act(async () => nextPages[1]({ posts: [post("p0")] }));
    await waitFor(() => expect(queryClient.getQueryData(postsKeys.feed).pages).toHaveLength(2));
    expect(likeState(postsKeys.feed)).toEqual(succeeds ? [true, 5] : [false, 4]);
    unsubscribe();
  });
});
