import { act, renderHook } from "@testing-library/react-native";
import { useFocusEffect } from "expo-router";

import { useHome } from "@/hooks/useHome";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn() }));

let mockFeed;
let mockFeedArgs;
jest.mock("@/api/posts/usePosts", () => ({
  useFeed: (args) => {
    mockFeedArgs = args;
    return mockFeed;
  }
}));

const setFeed = (changes = {}) => {
  mockFeed = {
    data: { pages: [{ posts: [{ id: "p1", type: "image" }] }] },
    posts: [{ id: "p1", type: "image" }],
    isLoading: false,
    isError: false,
    refetch: jest.fn().mockResolvedValue(),
    loadMore: jest.fn(),
    retryNextPage: jest.fn(),
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    ...changes
  };
};

describe("useHome", () => {
  beforeEach(() => setFeed());

  it("shows only the posts from GET /feed", async () => {
    const { result } = await renderHook(() => useHome());

    expect(result.current.feedItems.map((item) => item.id)).toEqual(["p1"]);
  });

  // Wann geladen wird (weitere Seite da, keine Anfrage unterwegs), prüft usePosts.test.js
  it("passes on loading and retrying the next feed page", async () => {
    setFeed({ isFetchingNextPage: true });
    const { result } = await renderHook(() => useHome());

    await act(() => result.current.loadMore());
    await act(() => result.current.retryNextPage());

    expect(mockFeed.loadMore).toHaveBeenCalledTimes(1);
    expect(mockFeed.retryNextPage).toHaveBeenCalledTimes(1);
    expect(result.current.isFetchingNextPage).toBe(true);
  });

  // Die Tabs bleiben gemountet: verlässt man Home, hört das Nachladen eines geprüften Posts auf
  it("polls the feed only while the home tab is focused", async () => {
    let onFocus;
    useFocusEffect.mockImplementation((callback) => {
      onFocus = callback;
    });
    await renderHook(() => useHome());

    let onBlur;
    await act(() => {
      onBlur = onFocus();
    });
    expect(mockFeedArgs).toEqual({ poll: true });

    await act(() => onBlur());
    expect(mockFeedArgs).toEqual({ poll: false });

    // Zurück auf Home: Erst hier zeigt sich, dass der Fokus das Nachladen einschaltet (am Anfang ist es schon an)
    await act(() => {
      onFocus();
    });
    expect(mockFeedArgs).toEqual({ poll: true });
    useFocusEffect.mockReset();
  });

  it("reloads the feed on pull to refresh", async () => {
    const { result } = await renderHook(() => useHome());

    await act(() => result.current.refreshHomeData());

    expect(mockFeed.refetch).toHaveBeenCalledTimes(1);
    expect(result.current.isRefreshing).toBe(false);
  });

  it("reports an error when the first feed page fails", async () => {
    setFeed({ data: undefined, posts: [], isError: true });
    const { result } = await renderHook(() => useHome());

    expect(result.current.isError).toBe(true);
  });

  // TanStack setzt isError auch, wenn nur ein Nachladen scheitert: die Posts bleiben ohne Hinweis stehen
  it("hides the error when a refresh fails but posts are loaded", async () => {
    setFeed({ isError: true });
    const { result } = await renderHook(() => useHome());

    expect(result.current.isError).toBe(false);
    expect(result.current.feedItems.map((item) => item.id)).toEqual(["p1"]);
  });

  it("reports a failed next feed page only at the end of the list", async () => {
    setFeed({ isError: true, isFetchNextPageError: true });
    const { result } = await renderHook(() => useHome());

    expect(result.current.isError).toBe(false);
    expect(result.current.isNextPageError).toBe(true);
  });
});
