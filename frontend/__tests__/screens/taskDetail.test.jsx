import { fireEvent, render, screen } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";

import TaskDetailScreen from "@/app/task/[id]";

const TASK_ID = "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e";

// GET /tasks/:id (Form von mapTask)
jest.mock("@/api/tasks/useTask", () => ({
  useTask: () => ({
    data: {
      id: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e",
      title: "Bed Boost",
      description: "Make your bed",
      category: ["home"],
      lifepoints: 75,
      isLocked: false
    },
    isLoading: false
  })
}));

// Eigene erledigte Durchläufe (GET /runs?status=done&taskId=…, Form von mapDoneRun)
let mockHistory;
// Laufender Durchlauf dieses Tasks (Form von mapActiveRun), null = läuft nicht
let mockActiveRun;
jest.mock("@/api/runs/useRuns", () => ({
  useTaskHistory: () => ({ data: mockHistory }),
  useActiveRun: () => mockActiveRun
}));

const mockTrackTask = jest.fn();
const mockCompleteTask = jest.fn();
jest.mock("@/hooks/useTaskActions", () => ({
  useTaskActions: () => ({ trackTask: mockTrackTask, completeTask: mockCompleteTask })
}));

jest.mock("@/utils/haptics", () => ({ triggerHaptic: jest.fn() }));

describe("TaskDetailScreen", () => {
  beforeEach(() => {
    useLocalSearchParams.mockReturnValue({ id: TASK_ID });
    jest.clearAllMocks();
    mockHistory = [];
    mockActiveRun = { data: null, isLoading: false };
  });

  it("offers tracking and direct completion for a task that is not running", async () => {
    await render(<TaskDetailScreen />);

    expect(screen.queryByText("Active")).toBeNull();
    expect(screen.queryByText("Finish")).toBeNull();
    expect(screen.getByLabelText("Complete task")).toBeTruthy();

    await fireEvent.press(screen.getByText("Track now"));
    expect(mockTrackTask).toHaveBeenCalledWith(expect.objectContaining({ id: TASK_ID }));
  });

  it("goes back after tracking", async () => {
    router.canGoBack.mockReturnValue(true);
    await render(<TaskDetailScreen />);

    await fireEvent.press(screen.getByText("Track now"));

    expect(router.back).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
  });

  // Deckt ab (Regression): Neuladen im Web oder Deep-Link. Bliebe die Seite offen, träfe ein Doppeltipp auf
  // „Track now“ den Button „Finish“ an derselben Stelle
  it("leaves to the tasks tab after tracking without history", async () => {
    router.canGoBack.mockReturnValue(false);
    await render(<TaskDetailScreen />);

    await fireEvent.press(screen.getByText("Track now"));

    expect(router.replace).toHaveBeenCalledWith("/(tabs)/tasks");
    expect(router.back).not.toHaveBeenCalled();
  });

  // Deckt ab: ein laufender Task lässt sich nicht noch einmal starten, Abschließen ist die Hauptaktion
  it("marks a running task and offers finishing instead of tracking", async () => {
    mockActiveRun = { data: { id: TASK_ID, runId: "run-1" }, isLoading: false };
    mockCompleteTask.mockReturnValue({ title: "Bed Boost", completionRef: "ref-1" });

    await render(<TaskDetailScreen />);

    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.queryByText("Track now")).toBeNull();
    expect(screen.queryByLabelText("Complete task")).toBeNull();

    await fireEvent.press(screen.getByText("Finish"));
    expect(mockCompleteTask).toHaveBeenCalledWith(expect.objectContaining({ id: TASK_ID }));
    expect(router.replace).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: "/task-completed",
        params: expect.objectContaining({ completionRef: "ref-1" })
      })
    );
  });

  // Deckt ab: solange unklar ist, ob der Task läuft, kein (womöglich doppelter) Start
  it("blocks tracking while the active runs are loading", async () => {
    mockActiveRun = { data: undefined, isLoading: true };

    await render(<TaskDetailScreen />);

    expect(screen.getByRole("button", { name: "Track now" })).toBeDisabled();
  });

  it("keeps tracking available when the active runs could not be loaded", async () => {
    mockActiveRun = { data: undefined, isLoading: false, isError: true };

    await render(<TaskDetailScreen />);

    expect(screen.getByRole("button", { name: "Track now" })).toBeEnabled();
  });

  // Deckt ab (Regression): mit erledigten Durchläufen stürzte die Seite ab, weil `subtitle` eine Funktion war
  // („Functions are not valid as a React child“)
  it("shows the date of every completed run in the history", async () => {
    mockHistory = [
      { id: "run-2", runId: "run-2", taskId: TASK_ID, time: "2026-12-09T08:30:00.000Z", points: 75 },
      { id: "run-1", runId: "run-1", taskId: TASK_ID, time: "2026-11-23T09:15:00.000Z", points: 75 }
    ];

    await render(<TaskDetailScreen />);

    expect(screen.getByText("Bed Boost")).toBeTruthy();
    // Ortszeit Berlin; Tag und Monat je nach Sprache des Rechners in beiden Reihenfolgen
    expect(screen.getByText(/^(0?9[./]12|12[./]0?9)[./]2026 • 0?9:30/)).toBeTruthy();
    expect(screen.getByText(/^(23[./]11|11[./]23)[./]2026 • 10:15/)).toBeTruthy();
  });
});
