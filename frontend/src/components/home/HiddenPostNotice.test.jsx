import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import HiddenPostNotice from "@/components/home/HiddenPostNotice";
import { POST_TASK_WINDOW_MS } from "@/utils/postHelpers";

const mockDeletePost = jest.fn();
jest.mock("@/api/posts/usePosts", () => ({ useDeletePost: () => ({ mutateAsync: mockDeletePost }) }));

const mockStore = { startRepostDraft: jest.fn() };
jest.mock("@/store/useStore", () => ({ __esModule: true, default: (selector) => selector(mockStore) }));

const NOW = new Date("2026-12-10T10:00:00.000Z").getTime();
const REPOST_HINT =
  "Your post could not be published. Only you can see it. Try again with a different image or caption.";
const EXPIRED_HINT = "Your post could not be published. Only you can see it.";

const props = {
  postId: "p1",
  taskId: "task-1",
  taskRunId: "run-1",
  taskTitle: "Bed Boost",
  taskIcon: "bed",
  taskPoints: 50,
  taskCompletedAt: "2026-12-10T09:00:00.000Z",
  caption: "Bett gemacht",
  now: NOW
};

describe("HiddenPostNotice", () => {
  let dateNow;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDeletePost.mockReset().mockResolvedValue(undefined);
    dateNow = jest.spyOn(Date, "now").mockReturnValue(NOW);
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it("deletes the post and opens the create screen with its run and caption", async () => {
    await render(<HiddenPostNotice {...props} />);
    expect(screen.getByText(REPOST_HINT)).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "Post again" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/post/create"));
    expect(mockDeletePost).toHaveBeenCalledWith("p1");
    expect(mockStore.startRepostDraft).toHaveBeenCalledWith(
      {
        taskId: "task-1",
        runId: "run-1",
        title: "Bed Boost",
        icon: "bed",
        points: 50,
        time: "2026-12-10T09:00:00.000Z"
      },
      "Bett gemacht"
    );
  });

  it("stays in the feed and keeps the draft when deleting fails", async () => {
    mockDeletePost.mockRejectedValue(new Error("Network request failed"));
    await render(<HiddenPostNotice {...props} />);

    await fireEvent.press(screen.getByRole("button", { name: "Post again" }));

    expect(await screen.findByText("The post could not be deleted. Please try again.")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(mockStore.startRepostDraft).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Post again" })).toBeEnabled();
  });

  it("deletes only after the confirmation", async () => {
    await render(<HiddenPostNotice {...props} />);

    await fireEvent.press(screen.getByRole("button", { name: "Delete post" }));
    expect(mockDeletePost).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete post" }));
    await fireEvent.press(screen.getByRole("button", { name: "Delete" }));

    expect(mockDeletePost).toHaveBeenCalledWith("p1");
    expect(router.push).not.toHaveBeenCalled();
  });

  // Das Backend lehnt ältere Durchläufe mit run_too_old ab
  it("offers only deleting when the task was completed more than 24 hours ago", async () => {
    await render(<HiddenPostNotice {...props} now={NOW + POST_TASK_WINDOW_MS} />);

    expect(screen.getByText(EXPIRED_HINT)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Post again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Delete post" })).toBeTruthy();
  });

  it("does not delete the post when the 24 hours ran out while the feed was open", async () => {
    await render(<HiddenPostNotice {...props} />);
    dateNow.mockReturnValue(NOW + POST_TASK_WINDOW_MS);

    await fireEvent.press(screen.getByRole("button", { name: "Post again" }));

    expect(
      screen.getByText("This task was completed more than 24 hours ago and can no longer be posted.")
    ).toBeTruthy();
    expect(mockDeletePost).not.toHaveBeenCalled();
  });
});
