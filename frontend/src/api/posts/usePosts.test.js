import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { uploadImage } from "@/api/media/uploadImage";
import {
  createFeedQueryOptions,
  postsKeys,
  PROCESSING_POLL_MAX_AGE_MS,
  PROCESSING_REFETCH_MS
} from "@/api/posts/postsOptions";
import { useCreatePost, useDeletePost, useFeed, useUserPosts } from "@/api/posts/usePosts";
import { profileKeys } from "@/api/profile/profileOptions";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));

jest.mock("@/api/media/uploadImage", () => ({ uploadImage: jest.fn() }));

const postDto = (id, overrides = {}) => ({
  id,
  author: { id: "user-1", name: "Mira", username: "mira.lp", image: null, level: 3, isFollowing: false },
  caption: "Bett gemacht",
  status: "published",
  image: {
    url: `http://localhost:9000/m/${id}.webp`,
    thumbUrl: "http://localhost:9000/m/t.webp",
    width: null,
    height: null
  },
  likeCount: 0,
  likedByMe: false,
  task: { id: "task-1", runId: "run-1", title: "Bed Boost", icon: "bed", lifepoints: 50, completedAt: null },
  createdAt: "2026-12-10T09:00:00.000Z",
  ...overrides
});

describe("usePosts", () => {
  let queryClient;
  let wrapper;

  beforeEach(() => {
    jest.clearAllMocks();
    mockApiRequest.mockReset();
    // gcTime Infinity: keine Aufräum-Timer, die Jest nach den Tests offen halten
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } }
    });
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
  });

  afterEach(() => {
    queryClient.clear();
  });

  it("loads the feed page by page with the cursor", async () => {
    mockApiRequest
      .mockResolvedValueOnce({ data: [postDto("p2")], pagination: { nextCursor: "p2", hasNextPage: true } })
      .mockResolvedValueOnce({ data: [postDto("p1")], pagination: { nextCursor: null, hasNextPage: false } });
    const { result } = await renderHook(() => useFeed(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockApiRequest).toHaveBeenCalledWith("/feed?limit=20");
    expect(result.current.posts.map((post) => post.id)).toEqual(["p2"]);

    await act(() => result.current.fetchNextPage());

    await waitFor(() => expect(result.current.posts.map((post) => post.id)).toEqual(["p2", "p1"]));
    expect(mockApiRequest).toHaveBeenLastCalledWith("/feed?limit=20&cursor=p2");
    expect(result.current.hasNextPage).toBe(false);
  });

  // Am Listenende meldet die Liste mehrfach „Ende erreicht“: nach einem Fehler nicht endlos neu anfragen
  it("loads the next page at the end of the list and waits for a retry after an error", async () => {
    mockApiRequest.mockResolvedValueOnce({
      data: [postDto("p2")],
      pagination: { nextCursor: "p2", hasNextPage: true }
    });
    const { result } = await renderHook(() => useFeed(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    mockApiRequest.mockRejectedValueOnce(new Error("offline"));
    await act(async () => result.current.loadMore());
    await waitFor(() => expect(result.current.isFetchNextPageError).toBe(true));
    await act(async () => result.current.loadMore());
    expect(mockApiRequest).toHaveBeenCalledTimes(2);
    expect(result.current.posts.map((post) => post.id)).toEqual(["p2"]);

    mockApiRequest.mockResolvedValueOnce({
      data: [postDto("p1")],
      pagination: { nextCursor: null, hasNextPage: false }
    });
    await act(async () => result.current.retryNextPage());
    await waitFor(() => expect(result.current.posts.map((post) => post.id)).toEqual(["p2", "p1"]));

    await act(async () => result.current.loadMore());
    expect(mockApiRequest).toHaveBeenCalledTimes(3);
  });

  // Ans Ende gescrollt, während der Feed neu lädt (z. B. nach dem Folgen): neue Posts und nächste Seite kommen beide an
  it("waits for a running refetch before it loads the next page", async () => {
    mockApiRequest.mockResolvedValueOnce({
      data: [postDto("p2")],
      pagination: { nextCursor: "p2", hasNextPage: true }
    });
    const { result } = await renderHook(() => useFeed(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    let answerRefetch;
    mockApiRequest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerRefetch = resolve;
        })
    );
    await act(async () => {
      queryClient.invalidateQueries({ queryKey: postsKeys.feed });
    });
    await waitFor(() => expect(result.current.isFetching).toBe(true));
    await act(async () => result.current.loadMore());
    expect(mockApiRequest).toHaveBeenCalledTimes(2);

    mockApiRequest.mockResolvedValueOnce({
      data: [postDto("p1")],
      pagination: { nextCursor: null, hasNextPage: false }
    });
    await act(async () =>
      answerRefetch({ data: [postDto("p3"), postDto("p2")], pagination: { nextCursor: "p2", hasNextPage: true } })
    );

    await waitFor(() => expect(result.current.posts.map((post) => post.id)).toEqual(["p3", "p2", "p1"]));
    expect(mockApiRequest).toHaveBeenCalledTimes(3);
  });

  it("loads the posts of another user once the id is known", async () => {
    mockApiRequest.mockResolvedValue({ data: [postDto("p1")], pagination: { nextCursor: null, hasNextPage: false } });
    const { result, rerender } = await renderHook(({ userId }) => useUserPosts(userId), {
      wrapper,
      initialProps: { userId: undefined }
    });
    expect(mockApiRequest).not.toHaveBeenCalled();

    await rerender({ userId: "user-1" });

    await waitFor(() => expect(result.current.posts.map((post) => post.id)).toEqual(["p1"]));
    expect(mockApiRequest).toHaveBeenCalledWith("/users/user-1/posts?limit=20");
  });

  describe("polling while a post is processing", () => {
    const withPosts = (posts) => ({ state: { data: { pages: [{ posts }] } } });
    const createdAgo = (ms) => new Date(Date.now() - ms).toISOString();
    const processing = (ageMs) => ({ id: "p1", status: "processing", createdAt: createdAgo(ageMs) });

    // Eigener Post wird noch geprüft: der Feed lädt nach, bis das Bild da ist
    it("polls only while a new post is processing", () => {
      const { refetchInterval } = createFeedQueryOptions();

      expect(refetchInterval(withPosts([processing(10_000)]))).toBe(PROCESSING_REFETCH_MS);
      expect(refetchInterval(withPosts([{ id: "p1", status: "published", createdAt: createdAgo(0) }]))).toBe(false);
      expect(refetchInterval({ state: { data: undefined } })).toBe(false);
    });

    // Post hängt (worker aus, Job gescheitert): kein endloses Nachladen
    it("stops polling when a post has been processing for too long", () => {
      const { refetchInterval } = createFeedQueryOptions();

      expect(refetchInterval(withPosts([processing(PROCESSING_POLL_MAX_AGE_MS + 1000)]))).toBe(false);
    });

    // Home-Tab nicht sichtbar: kein Nachladen
    it("does not poll when polling is switched off", () => {
      const { refetchInterval } = createFeedQueryOptions({ poll: false });

      expect(refetchInterval(withPosts([processing(10_000)]))).toBe(false);
    });
  });

  describe("useCreatePost", () => {
    const image = { uri: "file:///photo.jpg", mimeType: "image/jpeg", fileSize: 1000 };

    beforeEach(() => {
      queryClient.setQueryData(postsKeys.feed, {
        pages: [{ posts: [{ id: "p1" }], pagination: { hasNextPage: false } }],
        pageParams: [null]
      });
      jest.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    });

    // Deckt ab: der Post liegt auf dem Server (POST /posts), nicht im Store, und steht sofort oben im Feed
    it("uploads the image, creates the post and puts it on top of the feed", async () => {
      uploadImage.mockResolvedValue("media-1");
      mockApiRequest.mockResolvedValue(postDto("p-new", { status: "processing", image: null }));
      const { result } = await renderHook(() => useCreatePost(), { wrapper });

      await act(() => result.current.mutateAsync({ image, taskRunId: "run-1", caption: " Bett gemacht " }));
      // Auf den gemeldeten Status warten: TanStack benachrichtigt den Hook verzögert, sonst kommt das Update nach dem Test
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(uploadImage).toHaveBeenCalledWith(image, "post");
      expect(mockApiRequest).toHaveBeenCalledWith("/posts", {
        method: "POST",
        body: JSON.stringify({ mediaId: "media-1", taskRunId: "run-1", caption: "Bett gemacht" })
      });
      const feed = queryClient.getQueryData(postsKeys.feed);
      expect(feed.pages[0].posts.map((post) => post.id)).toEqual(["p-new", "p1"]);
      expect(feed.pages[0].posts[0]).toMatchObject({ status: "processing", image: null });
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: postsKeys.feed });
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.me });
    });

    it("does not create a post when the upload fails", async () => {
      const error = Object.assign(new Error("upload_failed"), { code: "upload_failed" });
      uploadImage.mockRejectedValue(error);
      const { result } = await renderHook(() => useCreatePost(), { wrapper });

      await act(async () => {
        await expect(result.current.mutateAsync({ image, taskRunId: "run-1", caption: "x" })).rejects.toBe(error);
      });
      await waitFor(() => expect(result.current.isError).toBe(true));

      expect(mockApiRequest).not.toHaveBeenCalled();
      expect(queryClient.getQueryData(postsKeys.feed).pages[0].posts).toEqual([{ id: "p1" }]);
    });
  });

  describe("useDeletePost", () => {
    beforeEach(() => {
      queryClient.setQueryData(postsKeys.feed, {
        pages: [
          { posts: [{ id: "p3" }, { id: "p2" }], pagination: { hasNextPage: true, nextCursor: "p2" } },
          { posts: [{ id: "p1" }], pagination: { hasNextPage: false } }
        ],
        pageParams: [null, "p2"]
      });
      jest.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    });

    const feedIds = () =>
      queryClient.getQueryData(postsKeys.feed).pages.map((page) => page.posts.map((post) => post.id));

    it("deletes the post and removes it from the feed", async () => {
      mockApiRequest.mockResolvedValue(null);
      const { result } = await renderHook(() => useDeletePost(), { wrapper });

      await act(() => result.current.mutateAsync("p2"));
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(mockApiRequest).toHaveBeenCalledWith("/posts/p2", { method: "DELETE" });
      expect(feedIds()).toEqual([["p3"], ["p1"]]);
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: postsKeys.feed });
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.me });
    });

    it("removes the post from the own profile page too", async () => {
      mockApiRequest.mockResolvedValue(null);
      queryClient.setQueryData(postsKeys.ofUser("me"), {
        pages: [{ posts: [{ id: "p2" }, { id: "p1" }], pagination: { hasNextPage: false } }],
        pageParams: [null]
      });
      const { result } = await renderHook(() => useDeletePost(), { wrapper });

      await act(() => result.current.mutateAsync("p2"));

      expect(queryClient.getQueryData(postsKeys.ofUser("me")).pages[0].posts).toEqual([{ id: "p1" }]);
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: postsKeys.ofUser() });
    });

    it("treats an already deleted post as deleted", async () => {
      mockApiRequest.mockRejectedValue(
        Object.assign(new Error("API error: 404"), { status: 404, code: "post_not_found" })
      );
      const { result } = await renderHook(() => useDeletePost(), { wrapper });

      await act(() => result.current.mutateAsync("p1"));
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(feedIds()).toEqual([["p3", "p2"], []]);
    });

    it("keeps the post in the feed when the request fails", async () => {
      const error = new Error("Network request failed");
      mockApiRequest.mockRejectedValue(error);
      const { result } = await renderHook(() => useDeletePost(), { wrapper });

      await act(async () => {
        await expect(result.current.mutateAsync("p2")).rejects.toBe(error);
      });
      await waitFor(() => expect(result.current.isError).toBe(true));

      expect(feedIds()).toEqual([["p3", "p2"], ["p1"]]);
    });
  });
});
