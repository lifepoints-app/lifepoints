import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";

import PublicProfileScreen from "@/app/user/[username]";

// Echte Hooks, nur apiRequest ist ersetzt
const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({ apiRequest: (...args) => mockApiRequest(...args) }));

jest.mock("@/store/useStore", () => ({
  __esModule: true,
  default: (selector) => selector({ profile: { username: "me", name: "Me" } })
}));

jest.mock("@/components/layout/ScreenWrapper", () => {
  const { View } = require("react-native");
  return function ScreenWrapper({ children }) {
    return <View>{children}</View>;
  };
});
jest.mock("@/components/layout/AnimatedScreenList", () => {
  const { FlatList } = require("react-native");
  return function AnimatedScreenList(props) {
    return <FlatList {...props} />;
  };
});

const PROGRESS = {
  level: 1,
  currentXp: 0,
  nextLevelXp: 100,
  lifepoints: 0,
  totalEarnedLifepoints: 0,
  streak: 0
};
const summary = { id: "b", name: "Jonas", username: "jonas.lp", image: null, level: 4 };
const postDto = (id, caption) => ({
  id,
  author: { ...summary, isFollowing: false },
  caption,
  status: "published",
  image: null,
  likeCount: 2,
  likedByMe: false,
  task: { id: "task-1", runId: "run-1", title: "Bed Boost", icon: "bed", lifepoints: 50, completedAt: null },
  createdAt: "2026-12-10T09:00:00.000Z"
});
const notFound = () => Object.assign(new Error("404"), { status: 404, code: "user_not_found" });

describe("PublicProfileScreen", () => {
  let answers;
  let queryClient;
  let errorSpy;

  const renderScreen = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <PublicProfileScreen />
      </QueryClientProvider>
    );

  beforeEach(() => {
    jest.clearAllMocks();
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    useLocalSearchParams.mockReturnValue({ username: "jonas.lp" });
    let isFollowing = false;
    // Antworten je Endpunkt; einzelne Tests ersetzen einen davon
    answers = {
      "/me": async () => ({ id: "me", username: "me", progress: PROGRESS, counts: {} }),
      "/users/by-username/jonas.lp": async () => ({ ...summary, isFollowing, bio: "Läuft gern", counts: {} }),
      "/users/b/posts?limit=20": async () => ({
        data: [postDto("p2", "Zweiter"), postDto("p1", "Erster")],
        pagination: { nextCursor: null, hasNextPage: false }
      }),
      "/users/b/follow": async ({ method }) => {
        isFollowing = method === "POST";
        return null;
      },
      "/posts/p2/like": async () => ({ likeCount: 3, likedByMe: true })
    };
    mockApiRequest.mockReset();
    mockApiRequest.mockImplementation((endpoint, options) => answers[endpoint](options));
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } }
    });
  });

  afterEach(() => {
    errorSpy.mockRestore();
    useLocalSearchParams.mockReset();
    useLocalSearchParams.mockReturnValue({});
    queryClient.clear();
  });

  it("shows the profile with the posts of the user, without links back to the same profile", async () => {
    await renderScreen();

    expect(await screen.findByText("Läuft gern")).toBeTruthy();
    expect(screen.getByText("@jonas.lp")).toBeTruthy();
    expect(screen.getByText("LVL 4")).toBeTruthy();
    expect(await screen.findByText(/Zweiter/)).toBeTruthy();
    expect(screen.getByText(/Erster/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "jonas.lp" })).toBeNull();
  });

  it("shows neither data nor an empty state while loading", async () => {
    answers["/users/by-username/jonas.lp"] = () => new Promise(() => {});
    await renderScreen();

    expect(screen.queryByText("No posts yet")).toBeNull();
    expect(screen.queryByLabelText(/Follow/)).toBeNull();
    expect(screen.queryByText("Profile not found")).toBeNull();
  });

  it("does not ask for posts without an ID when refreshing before the profile is loaded", async () => {
    answers["/users/by-username/jonas.lp"] = () => new Promise(() => {});
    await renderScreen();

    await act(async () => {
      screen.getByTestId("user-posts").props.refreshControl.props.onRefresh();
    });

    const endpoints = mockApiRequest.mock.calls.map(([endpoint]) => endpoint);
    expect(endpoints.filter((endpoint) => endpoint.includes("/posts"))).toEqual([]);
  });

  it("shows an empty state for a user without posts", async () => {
    answers["/users/b/posts?limit=20"] = async () => ({ data: [], pagination: { hasNextPage: false } });
    await renderScreen();

    expect(await screen.findByText("No posts yet")).toBeTruthy();
  });

  it("says when the profile does not exist", async () => {
    answers["/users/by-username/jonas.lp"] = async () => {
      throw notFound();
    };
    await renderScreen();

    expect(await screen.findByText("Profile not found")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("offers a retry when the profile cannot be loaded", async () => {
    const load = answers["/users/by-username/jonas.lp"];
    answers["/users/by-username/jonas.lp"] = async () => {
      throw new Error("offline");
    };
    await renderScreen();
    expect(await screen.findByText("Could not load the profile")).toBeTruthy();

    answers["/users/by-username/jonas.lp"] = load;
    await fireEvent.press(screen.getByText("Try again"));

    expect(await screen.findByText("Läuft gern")).toBeTruthy();
  });

  it("keeps the profile and offers a retry when only the posts fail", async () => {
    const load = answers["/users/b/posts?limit=20"];
    answers["/users/b/posts?limit=20"] = async () => {
      throw new Error("offline");
    };
    await renderScreen();
    expect(await screen.findByText("Could not load the posts")).toBeTruthy();
    expect(screen.getByText("Läuft gern")).toBeTruthy();

    answers["/users/b/posts?limit=20"] = load;
    await fireEvent.press(screen.getByText("Try again"));

    expect(await screen.findByText(/Zweiter/)).toBeTruthy();
  });

  it("follows and unfollows", async () => {
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText("Follow Jonas"));
    expect(mockApiRequest).toHaveBeenCalledWith("/users/b/follow", { method: "POST" });

    await fireEvent.press(await screen.findByLabelText("Unfollow Jonas"));
    expect(await screen.findByLabelText("Follow Jonas")).toBeTruthy();
    expect(mockApiRequest).toHaveBeenCalledWith("/users/b/follow", { method: "DELETE" });
  });

  it("jumps back and says so when following fails", async () => {
    let fail;
    answers["/users/b/follow"] = () =>
      new Promise((_, reject) => {
        fail = () => reject(new Error("offline"));
      });
    await renderScreen();
    await fireEvent.press(await screen.findByLabelText("Follow Jonas"));
    expect(await screen.findByLabelText("Unfollow Jonas")).toBeTruthy();

    await act(async () => fail());

    expect(await screen.findByText("Your change could not be saved. Please try again.")).toBeTruthy();
    expect(screen.getByLabelText("Follow Jonas")).toBeTruthy();
  });

  it("likes a post on the profile", async () => {
    await renderScreen();
    const [likeButton] = await screen.findAllByLabelText("Like, 2 Likes");
    await fireEvent.press(likeButton);

    expect(await screen.findByLabelText("Remove like, 3 Likes")).toBeTruthy();
    expect(mockApiRequest).toHaveBeenCalledWith("/posts/p2/like", { method: "POST" });
  });

  // Direkter Link auf das eigene Profil: sich selbst folgen lehnt das Backend ab
  it("offers editing instead of following on the own profile", async () => {
    answers["/me"] = async () => ({ id: "b", username: "jonas.lp", progress: PROGRESS, counts: {} });
    await renderScreen();

    expect(await screen.findByText("Edit Profile")).toBeTruthy();
    expect(screen.queryByLabelText("Follow Jonas")).toBeNull();
  });
});
