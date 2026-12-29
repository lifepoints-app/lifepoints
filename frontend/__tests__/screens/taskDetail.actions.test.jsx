import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, userEvent, waitFor } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";

import { runsKeys } from "@/api/runs/runsOptions";
import TaskDetailScreen from "@/app/task/[id]";

// Detailseite mit echten Hooks (useTask, useRuns, useTaskActions); nur der HTTP-Aufruf ist gemockt.
// Welche Buttons wann erscheinen, prüft taskDetail.test.jsx.
const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));
jest.mock("@/utils/haptics", () => ({ triggerHaptic: jest.fn() }));

const TASK_ID = "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e";
// Form des Backends (TaskDto)
const taskDto = {
  id: TASK_ID,
  slug: "bed-boost",
  title: "Bed Boost",
  description: "Make your bed",
  categories: ["home"],
  icon: "bed",
  image: null,
  substeps: [],
  inputUnit: null,
  estimatedMinutes: 5,
  lifepoints: 75
};
const activeRunDto = { id: "run-1", status: "active", startedAt: "2026-12-10T07:00:00.000Z", task: taskDto };

const notFound = () => Object.assign(new Error("not_found"), { status: 404, code: "not_found" });
// Schreibende Anfragen: [Adresse, Body]
const posts = () =>
  mockApiRequest.mock.calls
    .filter(([, options]) => options?.method === "POST")
    .map(([endpoint, options]) => [endpoint, JSON.parse(options.body)]);

describe("TaskDetailScreen with the real hooks", () => {
  let queryClient;
  let activeRuns;

  const renderDetail = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <TaskDetailScreen />
      </QueryClientProvider>
    );
  const renderLoadedDetail = async () => {
    await renderDetail();
    await screen.findByText("Bed Boost");
    // „Track now“ ist gesperrt, bis die laufenden Tasks geladen sind
    await waitFor(() => expect(queryClient.getQueryState(runsKeys.active).status).toBe("success"));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useLocalSearchParams.mockReturnValue({ id: TASK_ID });
    router.canGoBack.mockReturnValue(true);
    activeRuns = [];
    mockApiRequest.mockReset();
    // Jede andere Adresse gibt es nicht (404)
    mockApiRequest.mockImplementation(async (endpoint, { method = "GET" } = {}) => {
      switch (`${method} ${endpoint}`) {
        case `GET /tasks/${TASK_ID}`:
          return taskDto;
        case "GET /runs?status=active&limit=100":
          return { data: activeRuns };
        case `GET /runs?status=done&taskId=${TASK_ID}&limit=50`:
          return { data: [] };
        case "POST /runs":
        case "POST /runs/run-1/complete":
          return { run: { id: "run-1" }, reward: null };
        default:
          throw notFound();
      }
    });
    // gcTime Infinity: keine Aufräum-Timer, die Jest nach den Tests offen halten
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } }
    });
  });

  afterEach(() => {
    queryClient.clear();
  });

  it("loads the task of the route from GET /tasks/:id", async () => {
    await renderDetail();

    await waitFor(() => expect(mockApiRequest).toHaveBeenCalledWith(`/tasks/${TASK_ID}`));
    expect(await screen.findByText("Make your bed")).toBeTruthy();
  });

  // userEvent löst nur am nativen Element aus, ein Button ohne Handler fiele mit fireEvent nicht auf
  it("starts a run when Track now is pressed", async () => {
    await renderLoadedDetail();

    await userEvent.press(screen.getByRole("button", { name: "Track now" }));

    expect(posts()).toEqual([["/runs", { taskId: TASK_ID, complete: false }]]);
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  // Deckt ab: Der Haken schließt einen Task ohne laufenden Durchlauf direkt ab
  it("completes a task that is not running and opens the success screen", async () => {
    await renderLoadedDetail();

    await userEvent.press(screen.getByRole("button", { name: "Complete task" }));

    expect(posts()).toEqual([["/runs", { taskId: TASK_ID, complete: true }]]);
    expect(router.replace.mock.calls).toEqual([
      [
        {
          pathname: "/task-completed",
          params: { title: "Bed Boost", completionRef: expect.any(String), redirectUrl: "/(tabs)/tasks" }
        }
      ]
    ]);
  });

  // Deckt ab: „Finish“ beendet den laufenden Durchlauf, statt einen neuen anzulegen
  it("completes the running run and opens the success screen", async () => {
    activeRuns = [activeRunDto];
    await renderLoadedDetail();

    await userEvent.press(await screen.findByRole("button", { name: "Finish" }));

    expect(posts()).toEqual([["/runs/run-1/complete", {}]]);
    expect(router.replace.mock.calls).toEqual([
      [
        {
          pathname: "/task-completed",
          params: { title: "Bed Boost", completionRef: expect.any(String), redirectUrl: "/(tabs)/tasks" }
        }
      ]
    ]);
  });
});
