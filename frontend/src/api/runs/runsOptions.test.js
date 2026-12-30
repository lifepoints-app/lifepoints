import { QueryClient } from "@tanstack/react-query";

import {
  createActiveRunsQueryOptions,
  createJournalQueryOptions,
  createTaskHistoryQueryOptions,
  runsKeys
} from "./runsOptions";
import { getRunSync } from "./runsSync";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));

const task = { id: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e", title: "Bed Boost", icon: "bed", categories: ["selfcare"] };
const doneRun = (id) => ({
  id,
  status: "done",
  startedAt: "2026-12-10T07:00:00.000Z",
  completedAt: "2026-12-10T08:00:00.000Z",
  lifepointsAwarded: 75,
  task
});

describe("runsOptions", () => {
  beforeEach(() => {
    mockApiRequest.mockReset();
  });

  it("loads the active runs", async () => {
    mockApiRequest.mockResolvedValue({ data: [{ ...doneRun("run-1"), status: "active" }] });
    const options = createActiveRunsQueryOptions();

    const runs = await options.queryFn();

    expect(options.queryKey).toEqual(runsKeys.active);
    expect(mockApiRequest).toHaveBeenCalledWith("/runs?status=active&limit=100");
    expect(runs).toEqual([expect.objectContaining({ id: task.id, runId: "run-1" })]);
  });

  // Deckt ab: Ein Task, dessen Abschluss unterwegs ist, kommt beim Nachladen nicht zurück in Today, auch wenn der
  // Server ihn noch als aktiv führt (sonst ließe er sich ein zweites Mal abschließen)
  it("leaves out tasks whose completion is pending at the start or the end of the request", async () => {
    const client = new QueryClient();
    const otherTask = { ...task, id: "0190a5c4-7d1e-7c3a-9b2e-000000000002" };
    const laterTask = { ...task, id: "0190a5c4-7d1e-7c3a-9b2e-000000000003" };
    const sync = getRunSync(client);
    sync.completing.add(task.id);
    let respond;
    mockApiRequest.mockReturnValue(new Promise((resolve) => (respond = resolve)));

    const request = createActiveRunsQueryOptions().queryFn({ client });
    // Der erste Abschluss ist fertig, ein zweiter beginnt, bevor die (veraltete) Antwort eintrifft
    sync.completing.delete(task.id);
    sync.completing.add(laterTask.id);
    respond({
      data: [
        { ...doneRun("run-1"), status: "active" },
        { ...doneRun("run-2"), status: "active", task: otherTask },
        { ...doneRun("run-3"), status: "active", task: laterTask }
      ]
    });

    expect((await request).map((run) => run.id)).toEqual([otherTask.id]);
  });

  // Deckt ab: das Journal lädt seitenweise per Cursor
  it("pages the journal with the cursor from the previous page", async () => {
    const options = createJournalQueryOptions();
    mockApiRequest.mockResolvedValue({
      data: [doneRun("run-1")],
      pagination: { nextCursor: "run-1", hasNextPage: true }
    });

    const firstPage = await options.queryFn({ pageParam: options.initialPageParam });
    expect(mockApiRequest).toHaveBeenLastCalledWith("/runs?status=done&limit=20");
    expect(firstPage.entries).toEqual([expect.objectContaining({ id: "run-1", points: 75 })]);

    const nextCursor = options.getNextPageParam(firstPage);
    expect(nextCursor).toBe("run-1");

    await options.queryFn({ pageParam: nextCursor });
    expect(mockApiRequest).toHaveBeenLastCalledWith("/runs?status=done&limit=20&cursor=run-1");
  });

  it("stops paging on the last page", () => {
    const options = createJournalQueryOptions();

    expect(
      options.getNextPageParam({ entries: [], pagination: { nextCursor: null, hasNextPage: false } })
    ).toBeUndefined();
  });

  // Deckt ab: Die Detailseite zeigt zu jedem Eintrag Datum (time) und LP (points)
  it("loads the history of one task", async () => {
    mockApiRequest.mockResolvedValue({
      data: [doneRun("run-2"), { ...doneRun("run-1"), completedAt: "2026-12-09T18:30:00.000Z", lifepointsAwarded: 40 }]
    });
    const options = createTaskHistoryQueryOptions(task.id);

    const history = await options.queryFn();

    expect(options.queryKey).toEqual(runsKeys.taskHistory(task.id));
    expect(mockApiRequest.mock.calls).toEqual([[`/runs?status=done&taskId=${task.id}&limit=50`]]);
    expect(history).toEqual([
      expect.objectContaining({ id: "run-2", time: "2026-12-10T08:00:00.000Z", points: 75 }),
      expect.objectContaining({ id: "run-1", time: "2026-12-09T18:30:00.000Z", points: 40 })
    ]);
  });
});
