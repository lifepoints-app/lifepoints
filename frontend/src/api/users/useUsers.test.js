import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { SEARCH_DEBOUNCE_MS, toSearchQuery } from "@/api/users/usersOptions";
import { useFollowing, usePublicProfile, useSuggestions, useUserSearch } from "@/api/users/useUsers";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({ apiRequest: (...args) => mockApiRequest(...args) }));

const user = (id, overrides = {}) => ({
  id,
  name: `Name ${id}`,
  username: `user.${id}`,
  image: null,
  level: 1,
  isFollowing: false,
  ...overrides
});
const progress = {
  level: 1,
  currentXp: 0,
  nextLevelXp: 100,
  lifepoints: 0,
  totalEarnedLifepoints: 0,
  streak: 0
};
const me = { id: "me", name: "Mira", username: "mira.lp", image: null, bio: "", progress, counts: { following: 60 } };

describe("useUsers", () => {
  let queryClient;
  let wrapper;

  beforeEach(() => {
    mockApiRequest.mockReset();
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
  });

  afterEach(() => {
    jest.useRealTimers();
    queryClient.clear();
  });

  describe("useFollowing", () => {
    it("loads who I follow page by page with my own id", async () => {
      mockApiRequest.mockImplementation(async (endpoint) => {
        if (endpoint === "/me") return me;
        return endpoint.includes("cursor=")
          ? { data: [user("a", { isFollowing: true })], pagination: { nextCursor: null, hasNextPage: false } }
          : { data: [user("b", { isFollowing: true })], pagination: { nextCursor: "b", hasNextPage: true } };
      });
      const { result } = await renderHook(() => useFollowing(), { wrapper });

      expect(result.current.isLoading).toBe(true);
      await waitFor(() => expect(result.current.users.map(({ id }) => id)).toEqual(["b"]));
      expect(mockApiRequest).toHaveBeenLastCalledWith("/users/me/following?limit=50");
      // Weitere Seiten offen: Gesamtzahl aus GET /me
      expect(result.current.total).toBe(60);

      await act(() => result.current.fetchNextPage());

      await waitFor(() => expect(result.current.users.map(({ id }) => id)).toEqual(["b", "a"]));
      expect(mockApiRequest).toHaveBeenLastCalledWith("/users/me/following?limit=50&cursor=b");
      expect(result.current.total).toBe(2);
    });

    // Ohne GET /me fehlt die eigene ID: kein endloser Ladezustand, „Erneut versuchen“ lädt GET /me neu
    it("reports an error when the own profile cannot be loaded and recovers on retry", async () => {
      mockApiRequest.mockRejectedValueOnce(new Error("offline"));
      const { result } = await renderHook(() => useFollowing(), { wrapper });
      await waitFor(() => expect(result.current.isError).toBe(true));
      expect(result.current.isLoading).toBe(false);

      mockApiRequest.mockImplementation(async (endpoint) =>
        endpoint === "/me" ? me : { data: [], pagination: { nextCursor: null, hasNextPage: false } }
      );
      await act(async () => {
        await result.current.retry();
      });

      await waitFor(() => expect(result.current).toMatchObject({ isLoading: false, isError: false, users: [] }));
    });
  });

  it("loads suggestions and leaves out users I already follow", async () => {
    mockApiRequest.mockResolvedValue({ data: [user("a"), user("b", { isFollowing: true })] });
    const { result } = await renderHook(() => useSuggestions(), { wrapper });

    await waitFor(() => expect(result.current.users.map(({ id }) => id)).toEqual(["a"]));
    expect(mockApiRequest).toHaveBeenCalledWith("/users/suggestions?limit=10");
  });

  describe("useUserSearch", () => {
    it("asks the backend only after a pause in typing", async () => {
      jest.useFakeTimers();
      mockApiRequest.mockResolvedValue({ data: [user("a")] });
      const { result, rerender } = await renderHook(({ query }) => useUserSearch(query), {
        wrapper,
        initialProps: { query: "" }
      });

      await rerender({ query: "j" });
      await act(() => jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
      await rerender({ query: "jo&n" });
      await act(() => jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1));
      expect(mockApiRequest).not.toHaveBeenCalled();
      expect(result.current.isLoading).toBe(true);

      await act(() => jest.advanceTimersByTime(1));
      await waitFor(() => expect(result.current.users.map(({ id }) => id)).toEqual(["a"]));
      expect(mockApiRequest).toHaveBeenCalledTimes(1);
      expect(mockApiRequest).toHaveBeenCalledWith("/users/search?q=jo%26n");
    });

    it("reports a failed search", async () => {
      mockApiRequest.mockRejectedValue(new Error("offline"));
      const { result } = await renderHook(() => useUserSearch("jonas"), { wrapper });

      await waitFor(() => expect(result.current).toMatchObject({ isLoading: false, isError: true, users: [] }));
    });

    it("cleans up the typed text", () => {
      expect(toSearchQuery("  @Jonas ")).toBe("Jonas");
      expect(toSearchQuery(" @ ")).toBe("");
      expect(toSearchQuery("x".repeat(60))).toHaveLength(50);
    });
  });

  it("loads a public profile by username", async () => {
    mockApiRequest.mockResolvedValue({ ...user("a"), bio: "Hallo", counts: {} });
    const { result } = await renderHook(() => usePublicProfile("Jonas.LP"), { wrapper });

    await waitFor(() => expect(result.current.data).toMatchObject({ id: "a", description: "Hallo" }));
    expect(mockApiRequest).toHaveBeenCalledWith("/users/by-username/Jonas.LP");
  });
});
