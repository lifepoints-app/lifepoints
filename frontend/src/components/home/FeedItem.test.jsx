import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";

import FeedItem from "@/components/home/FeedItem";

jest.mock("@/store/useStore", () => {
  const state = { profile: { username: "mira.lp", name: "Mira" } };
  return { __esModule: true, default: (selector) => selector(state) };
});

jest.mock("@/api/posts/usePosts", () => ({ useDeletePost: () => ({ mutateAsync: jest.fn() }) }));

const post = {
  id: "p1",
  username: "mira.lp",
  description: "Bett gemacht",
  image: null,
  initialLikes: 0,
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

    it("keeps the task link working on own posts", async () => {
      await render(<FeedItem {...post} />);

      await fireEvent.press(screen.getByText(/Bed Boost/));

      expect(router.push).toHaveBeenCalledWith("/task/task-1");
    });
  });
});
