import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { runsKeys } from "./runsOptions";
import { useActiveRun, useJournal, useTaskHistory } from "./useRuns";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));

const TASK_ID = "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e";
const doneRun = (id, completedAt) => ({
  id,
  status: "done",
  startedAt: "2026-12-10T07:00:00.000Z",
  completedAt,
  lifepointsAwarded: 75,
  task: { id: TASK_ID, title: "Bed Boost", icon: "bed", categories: ["selfcare"] }
});

const activeRun = {
  id: "run-1",
  status: "active",
  startedAt: "2026-12-10T07:00:00.000Z",
  task: { id: TASK_ID, title: "Bed Boost", icon: "bed", categories: ["selfcare"] }
};

describe("useRuns", () => {
  let queryClient;
  let wrapper;

  beforeEach(() => {
    mockApiRequest.mockReset();
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
  });

  afterEach(() => {
    queryClient.clear();
  });

  // Deckt ab: das Journal führt alle geladenen Seiten zusammen, neueste Abschlüsse zuerst
  it("merges all journal pages and sorts them by completion time", async () => {
    mockApiRequest
      .mockResolvedValueOnce({
        data: [doneRun("run-2", "2026-12-10T08:00:00.000Z"), doneRun("run-1", "2026-12-10T06:00:00.000Z")],
        pagination: { nextCursor: "run-1", hasNextPage: true }
      })
      .mockResolvedValueOnce({
        data: [doneRun("run-0", "2026-12-10T09:00:00.000Z")],
        pagination: { nextCursor: null, hasNextPage: false }
      });
    const { result } = await renderHook(() => useJournal(), { wrapper });

    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    expect(result.current.hasNextPage).toBe(true);

    await act(() => result.current.fetchNextPage());

    await waitFor(() => expect(result.current.entries).toHaveLength(3));
    expect(result.current.entries.map((entry) => entry.id)).toEqual(["run-0", "run-2", "run-1"]);
    expect(result.current.hasNextPage).toBe(false);
    expect(mockApiRequest).toHaveBeenLastCalledWith("/runs?status=done&limit=20&cursor=run-1");
  });

  // Deckt ab: Die Detailseite zeigt zu jedem Eintrag Datum (time) und LP (points)
  it("loads the history of a backend task", async () => {
    mockApiRequest.mockResolvedValue({
      data: [
        doneRun("run-2", "2026-12-10T08:00:00.000Z"),
        { ...doneRun("run-1", "2026-12-09T18:30:00.000Z"), lifepointsAwarded: 40 }
      ]
    });
    const { result } = await renderHook(() => useTaskHistory(TASK_ID), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockApiRequest.mock.calls).toEqual([[`/runs?status=done&taskId=${TASK_ID}&limit=50`]]);
    expect(result.current.data).toEqual([
      expect.objectContaining({ id: "run-2", time: "2026-12-10T08:00:00.000Z", points: 75 }),
      expect.objectContaining({ id: "run-1", time: "2026-12-09T18:30:00.000Z", points: 40 })
    ]);
  });

  // Deckt ab: Status eines einzelnen Tasks; verschwindet, sobald der Cache ihn nicht mehr enthält (Abschluss)
  it("finds the active run of a task and drops it when the cache changes", async () => {
    mockApiRequest.mockResolvedValue({ data: [activeRun] });
    const { result } = await renderHook(() => useActiveRun(TASK_ID), { wrapper });

    await waitFor(() => expect(result.current.data?.runId).toBe("run-1"));
    expect(mockApiRequest).toHaveBeenCalledWith("/runs?status=active&limit=100");

    await act(async () => queryClient.setQueryData(runsKeys.active, []));
    await waitFor(() => expect(result.current.data).toBeNull());
  });

  it("returns null for a task that is not running", async () => {
    mockApiRequest.mockResolvedValue({ data: [activeRun] });
    const { result } = await renderHook(() => useActiveRun("0190a5c4-7d1e-7c3a-9b2e-000000000000"), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  // Alte Zahlen-IDs aus dem früheren Mock-Katalog erreichen das Backend nicht
  it("does not request a history for ids that are no UUID", async () => {
    const { result } = await renderHook(() => useTaskHistory("1"), { wrapper });

    expect(result.current.fetchStatus).toBe("idle");
    expect(mockApiRequest).not.toHaveBeenCalled();
  });
});
