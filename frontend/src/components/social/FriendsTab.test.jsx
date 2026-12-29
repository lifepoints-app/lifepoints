import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, userEvent, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import FriendsTab from "./FriendsTab";

// Echte Hooks gegen ein kleines Backend im Speicher (nur apiRequest ist ersetzt)
const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({ apiRequest: (...args) => mockApiRequest(...args) }));

jest.mock("@/store/useStore", () => ({
  __esModule: true,
  default: (selector) => selector({ profile: { username: "me" } })
}));

jest.mock("@/components/profile/InviteFriendCard", () => {
  const { View } = require("react-native");
  return function InviteFriendCard() {
    return <View testID="invite-friend-card" />;
  };
});

jest.mock("@/utils/haptics", () => ({ triggerHaptic: jest.fn() }));

const PROGRESS = {
  level: 1,
  currentXp: 0,
  nextLevelXp: 100,
  lifepoints: 0,
  totalEarnedLifepoints: 0,
  streak: 0
};

describe("FriendsTab", () => {
  let users;
  let failing;
  let queryClient;
  let errorSpy;

  // Antwortet wie das Backend; `failing` enthält Teile von Endpunkten, die scheitern
  const backend = async (endpoint, { method = "GET" } = {}) => {
    if (failing.some((part) => `${method} ${endpoint}`.includes(part))) throw new Error("offline");
    if (endpoint === "/me") return { id: "me", username: "me", progress: PROGRESS, counts: {} };
    const follow = endpoint.match(/^\/users\/(.+)\/follow$/);
    if (follow) {
      users = users.map((user) => (user.id === follow[1] ? { ...user, isFollowing: method === "POST" } : user));
      return null;
    }
    if (endpoint.startsWith("/users/me/following")) {
      return { data: users.filter((user) => user.isFollowing), pagination: { nextCursor: null, hasNextPage: false } };
    }
    if (endpoint.startsWith("/users/suggestions")) return { data: users.filter((user) => !user.isFollowing) };
    const query = decodeURIComponent(endpoint.split("/users/search?q=")[1]).toLowerCase();
    return { data: users.filter((user) => `${user.name} ${user.username}`.toLowerCase().includes(query)) };
  };

  const renderTab = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <FriendsTab />
      </QueryClientProvider>
    );
  const search = (text) => fireEvent.changeText(screen.getByPlaceholderText("Search by name or username"), text);

  beforeEach(() => {
    jest.clearAllMocks();
    errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    failing = [];
    users = [
      { id: "c", name: "Velo Mindset", username: "Velo_Mind", image: null, level: 22, isFollowing: true },
      { id: "b", name: "Jan Pixel", username: "PixelPionier", image: null, level: 4, isFollowing: false },
      { id: "a", name: "Elena Nox", username: "Nox_Echo", image: null, level: 15, isFollowing: false }
    ];
    mockApiRequest.mockReset();
    mockApiRequest.mockImplementation(backend);
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } }
    });
  });

  afterEach(() => {
    errorSpy.mockRestore();
    queryClient.clear();
  });

  it("shows placeholders first, then followed users, suggestions and the invite card", async () => {
    let answer;
    const gate = new Promise((resolve) => {
      answer = resolve;
    });
    mockApiRequest.mockImplementation(async (...args) => {
      await gate;
      return backend(...args);
    });
    await renderTab();

    expect(screen.getByTestId("following-loading")).toBeTruthy();
    expect(screen.getByTestId("suggestions-loading")).toBeTruthy();
    expect(screen.queryByText("You are not following anyone yet")).toBeNull();

    await act(async () => answer());

    expect(await screen.findByText("Following (1)")).toBeTruthy();
    expect(screen.getByLabelText("Unfollow Velo Mindset")).toBeTruthy();
    expect(await screen.findByLabelText("Follow Jan Pixel")).toBeTruthy();
    expect(screen.getByTestId("invite-friend-card")).toBeTruthy();
  });

  it("shows empty states when there is nobody to show", async () => {
    users = [];
    await renderTab();

    expect(await screen.findByText("You are not following anyone yet")).toBeTruthy();
    expect(await screen.findByText("No suggestions right now")).toBeTruthy();
  });

  it("shows errors with a retry instead of the empty states", async () => {
    failing = ["/following", "/suggestions"];
    await renderTab();
    expect(await screen.findByText("Could not load who you follow")).toBeTruthy();
    expect(await screen.findByText("Could not load suggestions")).toBeTruthy();

    failing = [];
    for (const button of screen.getAllByText("Try again")) await fireEvent.press(button);

    expect(await screen.findByText("Velo Mindset")).toBeTruthy();
    expect(await screen.findByText("Jan Pixel")).toBeTruthy();
  });

  it("finds users by partial username, case-insensitive and with a leading @", async () => {
    await renderTab();
    await search("@pixel");

    expect(screen.getByTestId("search-loading")).toBeTruthy();
    expect(await screen.findByText("Search results (1)")).toBeTruthy();
    expect(screen.getByText("Jan Pixel")).toBeTruthy();
    expect(screen.queryByText("Velo Mindset")).toBeNull();
  });

  it("finds users by partial display name", async () => {
    await renderTab();
    await search("elena");

    expect(await screen.findByText("Elena Nox")).toBeTruthy();
  });

  it("shows an empty state when nobody matches", async () => {
    await renderTab();
    await search("zzzz-nobody");

    expect(await screen.findByText("No users found")).toBeTruthy();
  });

  it("shows an error with a retry when the search fails", async () => {
    failing = ["/search"];
    await renderTab();
    await search("elena");
    expect(await screen.findByText("Search is not available right now")).toBeTruthy();

    failing = [];
    await fireEvent.press(screen.getByText("Try again"));

    expect(await screen.findByText("Elena Nox")).toBeTruthy();
  });

  it("follows a user from the search results and lists them under Following", async () => {
    await renderTab();
    // userEvent löst nur an nativen Elementen aus, fireEvent fände die Handler auch in den Props von AppInput/AppButton
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Search by name or username"), "pixel");
    // Jan Pixel steht auch ohne Suche in den Vorschlägen: erst die Trefferliste zeigt, dass die Suche läuft
    expect(await screen.findByText("Search results (1)")).toBeTruthy();
    await user.press(screen.getByLabelText("Follow Jan Pixel"));

    expect(await screen.findByLabelText("Unfollow Jan Pixel")).toBeTruthy();
    expect(mockApiRequest).toHaveBeenCalledWith("/users/b/follow", { method: "POST" });

    await search("");
    expect(await screen.findByText("Following (2)")).toBeTruthy();
  });

  it("unfollows a user", async () => {
    await renderTab();
    await fireEvent.press(await screen.findByLabelText("Unfollow Velo Mindset"));

    expect(await screen.findByText("Following (0)")).toBeTruthy();
    expect(mockApiRequest).toHaveBeenCalledWith("/users/c/follow", { method: "DELETE" });
  });

  it("jumps back and says so when following fails", async () => {
    let fail;
    mockApiRequest.mockImplementation((endpoint, options) =>
      endpoint.endsWith("/follow")
        ? new Promise((_, reject) => {
            fail = () => reject(new Error("offline"));
          })
        : backend(endpoint, options)
    );
    await renderTab();
    await screen.findByText("Following (1)");
    await fireEvent.press(await screen.findByLabelText("Follow Jan Pixel"));
    expect(await screen.findByText("Following (2)")).toBeTruthy();

    await act(async () => fail());

    expect(await screen.findByText("Your change could not be saved. Please try again.")).toBeTruthy();
    expect(screen.getByText("Following (1)")).toBeTruthy();
    expect(screen.getByLabelText("Follow Jan Pixel")).toBeTruthy();
  });

  // Alle Zeilen teilen sich eine Mutation: der Fehler beim ersten Nutzer darf nicht untergehen
  it("says so when following fails after another user was already tapped", async () => {
    let fail;
    mockApiRequest.mockImplementation((endpoint, options) =>
      endpoint === "/users/b/follow"
        ? new Promise((_, reject) => {
            fail = () => reject(new Error("offline"));
          })
        : backend(endpoint, options)
    );
    await renderTab();
    await fireEvent.press(await screen.findByLabelText("Follow Jan Pixel"));
    await fireEvent.press(await screen.findByLabelText("Follow Elena Nox"));

    await act(async () => fail());

    expect(await screen.findByLabelText("Unfollow Elena Nox")).toBeTruthy();
    expect(await screen.findByLabelText("Follow Jan Pixel")).toBeTruthy();
    expect(await screen.findByText("Your change could not be saved. Please try again.")).toBeTruthy();
  });

  it("opens the profile of a user", async () => {
    await renderTab();
    await fireEvent.press(await screen.findByRole("link", { name: "Velo Mindset" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/user/Velo_Mind"));
  });
});
