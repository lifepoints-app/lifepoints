import React from "react";

import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { postsKeys } from "@/api/posts/postsOptions";
import { profileKeys } from "@/api/profile/profileOptions";
import { usersKeys } from "@/api/users/usersOptions";
import { useToggleFollow } from "@/api/users/useToggleFollow";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({ apiRequest: (...args) => mockApiRequest(...args) }));

const user = (id, isFollowing = false) => ({
  id,
  name: `Name ${id}`,
  username: `user.${id}`,
  avatar: null,
  level: 1,
  isFollowing
});
const jonas = user("b");

// Anfragen, die der Test selbst beantwortet
const deferRequests = () => {
  const requests = [];
  mockApiRequest.mockImplementation(
    (endpoint, options) =>
      new Promise((resolve, reject) => requests.push({ endpoint, method: options.method, resolve, reject }))
  );
  return requests;
};

describe("useToggleFollow", () => {
  let queryClient;
  let wrapper;
  let errorSpy;

  const read = (key) => queryClient.getQueryData(key);
  const followingIds = () =>
    read(usersKeys.following("me"))
      .pages.flatMap((page) => page.users)
      .filter((entry) => entry.isFollowing)
      .map((entry) => entry.id);
  const isFollowingEverywhere = () => [
    read(usersKeys.suggestions).find(({ id }) => id === "b").isFollowing,
    read(usersKeys.search("jonas"))[0].isFollowing,
    read(usersKeys.profile("user.b")).isFollowing,
    followingIds().includes("b")
  ];

  beforeEach(() => {
    mockApiRequest.mockReset();
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } }
    });
    jest.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);

    queryClient.setQueryData(usersKeys.following("me"), {
      pages: [{ users: [user("c", true), user("a", true)], pagination: { hasNextPage: false } }],
      pageParams: [null]
    });
    queryClient.setQueryData(usersKeys.suggestions, [jonas, user("d")]);
    queryClient.setQueryData(usersKeys.search("jonas"), [jonas]);
    queryClient.setQueryData(usersKeys.profile("user.b"), { ...jonas, description: "Hallo" });
    queryClient.setQueryData(postsKeys.feed, {
      pages: [
        {
          posts: [
            { id: "p2", authorId: "a" },
            { id: "p1", authorId: "me" }
          ]
        }
      ],
      pageParams: [null]
    });
  });

  afterEach(() => {
    errorSpy.mockRestore();
    queryClient.clear();
  });

  it("follows at once in every loaded list, before the backend answers", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });

    await act(async () => result.current.mutate({ user: jonas, follow: true }));

    expect(isFollowingEverywhere()).toEqual([true, true, true, true]);
    // Gleiche Reihenfolge wie GET /users/:id/following (absteigend nach ID)
    expect(followingIds()).toEqual(["c", "b", "a"]);
    expect(requests).toMatchObject([{ endpoint: "/users/b/follow", method: "POST" }]);
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();

    await act(async () => requests[0].resolve(null));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    [usersKeys.all, postsKeys.feed, profileKeys.me].forEach((queryKey) =>
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey })
    );
  });

  // Die Antwort auf das erste Laden kann den Stand vor dem Folgen enthalten
  it("restarts a list that is still loading for the first time", async () => {
    queryClient.invalidateQueries.mockRestore();
    queryClient.removeQueries({ queryKey: usersKeys.suggestions });
    const answers = [];
    const observer = new QueryObserver(queryClient, {
      queryKey: usersKeys.suggestions,
      queryFn: () => new Promise((resolve) => answers.push(resolve))
    });
    const unsubscribe = observer.subscribe(() => {});
    expect(answers).toHaveLength(1);
    mockApiRequest.mockResolvedValue(null);
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });

    await act(() => result.current.mutateAsync({ user: jonas, follow: true }));
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => {
      answers[0]([jonas]);
      answers[1]([user("b", true)]);
    });

    await waitFor(() => expect(read(usersKeys.suggestions)).toEqual([user("b", true)]));
    unsubscribe();
  });

  it("follows with POST and no body", async () => {
    mockApiRequest.mockResolvedValue(null);
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });

    await act(() => result.current.mutateAsync({ user: jonas, follow: true }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiRequest).toHaveBeenCalledWith("/users/b/follow", { method: "POST" });
  });

  it("jumps back when following fails", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });
    await act(async () => result.current.mutate({ user: jonas, follow: true }));
    expect(isFollowingEverywhere()).toEqual([true, true, true, true]);

    await act(async () => requests[0].reject(new Error("offline")));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(isFollowingEverywhere()).toEqual([false, false, false, false]);
  });

  it("unfollows at once and takes the posts of the user out of the feed", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });

    await act(async () => result.current.mutate({ user: user("a", true), follow: false }));
    expect(followingIds()).toEqual(["c"]);
    expect(requests).toMatchObject([{ endpoint: "/users/a/follow", method: "DELETE" }]);

    await act(async () => requests[0].resolve(null));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(read(postsKeys.feed).pages[0].posts.map(({ id }) => id)).toEqual(["p1"]);
  });

  it("puts a user back in place when unfollowing fails and keeps the posts", async () => {
    mockApiRequest.mockRejectedValue(new Error("offline"));
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });

    await act(async () => result.current.mutate({ user: user("c", true), follow: false }));
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(followingIds()).toEqual(["c", "a"]);
    expect(read(postsKeys.feed).pages[0].posts).toHaveLength(2);
  });

  // Schnell gefolgt und wieder entfolgt, beides scheitert: zurück auf den Stand vor dem ersten Tippen
  it("runs quick toggles one after the other and falls back to the last confirmed state", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });

    await act(async () => result.current.mutate({ user: jonas, follow: true }));
    await act(async () => result.current.mutate({ user: { ...jonas, isFollowing: true }, follow: false }));
    expect(requests).toHaveLength(1);

    await act(async () => requests[0].reject(new Error("offline")));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
    await act(async () => requests[1].reject(new Error("offline")));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(isFollowingEverywhere()).toEqual([false, false, false, false]);
  });

  // Folgen zweier Nutzer kurz nacheinander: ein Fehler beim ersten lässt den zweiten unberührt
  it("only rolls back the user whose request failed", async () => {
    const requests = deferRequests();
    const { result } = await renderHook(() => useToggleFollow(), { wrapper });
    await act(async () => result.current.mutate({ user: jonas, follow: true }));
    await act(async () => result.current.mutate({ user: user("d"), follow: true }));

    await act(async () => requests[0].reject(new Error("offline")));
    await waitFor(() => expect(requests).toHaveLength(2));

    expect(followingIds()).toEqual(["d", "c", "a"]);
    await act(async () => requests[1].resolve(null));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });
});
