import { render } from "@testing-library/react-native";

import CatalogTab from "./CatalogTab";

const RUNNING_ID = "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e";
const IDLE_ID = "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6f";

jest.mock("@/api/tasks/useTasks", () => ({ useTasks: jest.fn() }));

// Laufende Tasks aus GET /runs?status=active (Form von mapActiveRun)
let mockActiveRuns;
jest.mock("@/api/runs/useRuns", () => ({
  useActiveRuns: () => ({ data: mockActiveRuns })
}));

jest.mock("@/hooks/useTaskActions", () => ({
  useTaskActions: () => ({ trackTask: jest.fn(), completeTask: jest.fn() })
}));

jest.mock("@/components/layout/AnimatedScreenList", () => {
  const { FlatList } = require("react-native");
  return function MockAnimatedScreenList({ scrollY: _scrollY, withTopPadding: _withTopPadding, ...props }) {
    return <FlatList {...props} />;
  };
});

// Nur die Übergabe des Status prüfen, die Darstellung testet TaskItem.test.jsx
jest.mock("@/components/tasks/TaskItem", () => {
  const { Text } = require("react-native");
  return function MockTaskItem({ title, isActive }) {
    return <Text>{`${title}: ${isActive ? "active" : "idle"}`}</Text>;
  };
});

describe("CatalogTab", () => {
  beforeEach(() => {
    const { useTasks } = require("@/api/tasks/useTasks");
    useTasks.mockReturnValue({
      data: [
        { id: RUNNING_ID, title: "Bed Boost", category: ["selfcare"] },
        { id: IDLE_ID, title: "Plant Daddy", category: ["selfcare"] }
      ],
      isLoading: false,
      isError: false
    });
    mockActiveRuns = [{ id: RUNNING_ID, runId: "run-1" }];
  });

  // Deckt ab: nur der laufende Task ist markiert; nach dem Abschluss (Cache ohne ihn) sofort nicht mehr
  it("marks only running tasks and drops the mark once they are done", async () => {
    const { getByText, rerender } = await render(<CatalogTab />);

    expect(getByText("Bed Boost: active")).toBeTruthy();
    expect(getByText("Plant Daddy: idle")).toBeTruthy();

    mockActiveRuns = [];
    await rerender(<CatalogTab onOpenInstaTracking={jest.fn()} />);
    expect(getByText("Bed Boost: idle")).toBeTruthy();
  });

  it("shows the catalog without marks while the active runs are unknown", async () => {
    mockActiveRuns = undefined;

    const { getByText } = await render(<CatalogTab />);

    expect(getByText("Bed Boost: idle")).toBeTruthy();
  });
});
