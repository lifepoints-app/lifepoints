import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import FeedItem from "@/components/home/FeedItem";

jest.mock("@/store/useStore", () => {
  const state = { profile: { id: "u1", username: "mira.lp", name: "Mira" } };
  return { __esModule: true, default: (selector) => selector(state) };
});

// Optimistisches Update und Zurückspringen: src/api/posts/useToggleLike.test.js
const mockLike = { mutate: jest.fn(), isError: false };
jest.mock("@/api/posts/useToggleLike", () => ({ useToggleLike: () => mockLike }));
jest.mock("@/api/posts/usePosts", () => ({ useDeletePost: () => ({ mutateAsync: jest.fn() }) }));

const post = {
  id: "p1",
  username: "mira.lp",
  description: "Bett gemacht",
  image: null,
  likeCount: 0,
  likedByMe: false,
  taskId: "task-1",
  taskName: "Bed Boost",
  taskPoints: 50,
  createdAt: "2026-12-10T09:00:00.000Z",
  now: new Date("2026-12-10T10:00:00.000Z").getTime()
};

describe("FeedItem", () => {
  // Direkt nach POST /posts: das Bild wird noch geprüft, nur der Autor sieht den Post
  it("tells the author that a new post is still being checked", async () => {
    await render(<FeedItem {...post} status="processing" />);

    expect(screen.getByText("Your post is being checked and will be visible to others shortly.")).toBeTruthy();
  });

  // Bild oder Text abgelehnt: nur der Autor sieht den Post (Knöpfe: HiddenPostNotice.test.jsx)
  it("offers posting again and deleting on a hidden post", async () => {
    await render(<FeedItem {...post} status="hidden" taskCompletedAt="2026-12-10T08:00:00.000Z" />);

    expect(screen.getByText(/Your post could not be published/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Post again" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete post" })).toBeTruthy();
  });

  it("shows no hint for published posts", async () => {
    await render(<FeedItem {...post} status="published" />);

    expect(screen.queryByText(/Your post could not be published/)).toBeNull();
    expect(screen.queryByText("Your post is being checked and will be visible to others shortly.")).toBeNull();
  });

  describe("like", () => {
    beforeEach(() => {
      mockLike.mutate.mockClear();
      mockLike.isError = false;
    });

    it("shows heart and count of the post and toggles the like", async () => {
      const { rerender } = await render(<FeedItem {...post} likeCount={4} />);
      await fireEvent.press(screen.getByLabelText("Like, 4 Likes"));
      expect(mockLike.mutate).toHaveBeenLastCalledWith({ liked: true });

      await rerender(<FeedItem {...post} likeCount={5} likedByMe />);
      await fireEvent.press(screen.getByLabelText("Remove like, 5 Likes"));
      expect(mockLike.mutate).toHaveBeenLastCalledWith({ liked: false });
    });

    it("likes with a double tap on the image but never removes a like", async () => {
      const { rerender } = await render(<FeedItem {...post} image="http://localhost:9000/m/p1.webp" />);
      await fireEvent.press(screen.getByRole("image"));
      expect(mockLike.mutate).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole("image"));
      expect(mockLike.mutate).toHaveBeenCalledWith({ liked: true });

      await rerender(<FeedItem {...post} image="http://localhost:9000/m/p1.webp" likedByMe />);
      await fireEvent.press(screen.getByRole("image"));
      await fireEvent.press(screen.getByRole("image"));
      expect(mockLike.mutate).toHaveBeenCalledTimes(1);
    });

    it("says when the like could not be changed", async () => {
      mockLike.isError = true;
      await render(<FeedItem {...post} />);

      expect(screen.getByText("Your like could not be changed. Please try again.")).toBeTruthy();
    });
  });

  describe("profile link", () => {
    beforeEach(() => {
      router.push.mockClear();
    });

    // Eigener Post: Name/Avatar im Header und Name unter dem Bild führen nirgendwohin
    it("does not navigate when the own name is pressed", async () => {
      await render(<FeedItem {...post} />);

      await fireEvent.press(screen.getByLabelText("mira.lp"));
      await fireEvent.press(screen.getAllByText(/mira\.lp/)[1]);

      expect(router.push).not.toHaveBeenCalled();
    });

    // Nach dem Umbenennen steht im geladenen Feed noch der alte Benutzername
    it("recognizes own posts by the author ID, not by the username", async () => {
      const { rerender } = await render(<FeedItem {...post} authorId="u1" username="mira.alt" />);
      expect(screen.queryByRole("button", { name: "mira.alt" })).toBeNull();

      await rerender(<FeedItem {...post} authorId="u2" username="mira.lp" />);
      expect(screen.getByRole("button", { name: "mira.lp" })).toBeTruthy();
    });

    it("announces the own name in the header as plain text, neither as a button nor as disabled", async () => {
      await render(<FeedItem {...post} />);

      expect(screen.queryByRole("button", { name: "mira.lp" })).toBeNull();
      expect(screen.getByLabelText("mira.lp")).toBeEnabled();
    });

    it("opens the profile of another user from the header and from the caption", async () => {
      await render(<FeedItem {...post} username="jonas.lp" />);
      const target = { pathname: "/user/jonas.lp", params: { sourceId: "p1" } };

      await fireEvent.press(screen.getByRole("button", { name: "jonas.lp" }));
      expect(router.push).toHaveBeenLastCalledWith(target);

      await fireEvent.press(screen.getByRole("link", { name: /jonas\.lp/ }));
      expect(router.push).toHaveBeenLastCalledWith(target);
      expect(router.push).toHaveBeenCalledTimes(2);
    });

    it("does not link authors without a profile page", async () => {
      await render(<FeedItem {...post} username="Jonas" hasProfile={false} />);

      expect(screen.queryByRole("button", { name: "Jonas" })).toBeNull();
    });

    it("keeps the task link working on own posts", async () => {
      await render(<FeedItem {...post} />);

      await fireEvent.press(screen.getByText(/Bed Boost/));

      expect(router.push).toHaveBeenCalledWith("/task/task-1");
    });
  });
});
