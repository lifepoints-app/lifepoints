import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";

import { runsKeys } from "@/api/runs/runsOptions";
import { getRunSync } from "@/api/runs/runsSync";
import { useTaskActions } from "@/hooks/useTaskActions";
import useStore from "@/store/useStore";

const mockStartRun = jest.fn();
const mockCompleteRun = jest.fn();

jest.mock("@/api/runs/useRunMutations", () => ({
  useStartRun: () => ({ mutateAsync: mockStartRun }),
  useCompleteRun: () => ({ mutateAsync: mockCompleteRun })
}));

jest.mock("@/store/useStore", () => {
  const { create } = require("zustand");
  return {
    __esModule: true,
    default: create((set) => ({
      trackError: null,
      setTrackError: (trackError) => set({ trackError })
    }))
  };
});

// Form von mapTask (GET /tasks)
const serverTask = {
  id: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e",
  title: "Bed Boost",
  category: ["home"],
  icon: "bed",
  lifepoints: 10,
  lp: 10
};
// Form von mapActiveRun (GET /runs?status=active)
const activeRun = { id: serverTask.id, runId: "run-1", title: "Bed Boost", icon: "bed", category: "home" };
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("useTaskActions", () => {
  let queryClient;
  let wrapper;
  let warnSpy;

  // Fehlerpfade warnen gewollt: Warnung abfangen und prüfen, statt sie in die Testausgabe zu schreiben
  const expectSyncWarning = () => {
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    return (action, code) =>
      expect(warnSpy).toHaveBeenCalledWith(
        `Task konnte nicht mit dem Backend synchronisiert werden (${action}):`,
        code
      );
  };

  const activeRuns = () => queryClient.getQueryData(runsKeys.active);
  const renderActions = () => renderHook(() => useTaskActions(), { wrapper });

  beforeEach(() => {
    jest.clearAllMocks();
    useStore.setState({ trackError: null });
    mockStartRun.mockReset();
    mockCompleteRun.mockReset();
    mockStartRun.mockResolvedValue({ run: { id: "run-1" } });
    mockCompleteRun.mockResolvedValue({ run: { id: "run-1" } });
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    jest.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    queryClient.setQueryData(runsKeys.active, []);
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
  });

  afterEach(() => {
    queryClient.clear();
    warnSpy?.mockRestore();
    warnSpy = undefined;
  });

  // Deckt ab: Tracken zeigt den Task sofort im Today-Tab und startet den Durchlauf im Backend
  // Ablauf: Antwort auf den Start zurückhalten, Eintrag steht schon im Cache; nach der Antwort bleibt es bei dem einen
  // (die Run-ID schreibt useStartRun hinein, hier gemockt)
  it("adds the task to the active runs right away and starts a run", async () => {
    const start = deferred();
    mockStartRun.mockReturnValue(start.promise);
    const { result } = await renderActions();
    const trackedRun = expect.objectContaining({ id: serverTask.id, title: "Bed Boost", runId: null });

    await act(async () => result.current.trackTask(serverTask));

    expect(activeRuns()).toEqual([trackedRun]);
    expect(mockStartRun).toHaveBeenCalledWith({ taskId: serverTask.id });

    await act(async () => start.resolve({ run: { id: "run-1" } }));
    expect(activeRuns()).toEqual([trackedRun]);
  });

  it("does not track a task twice", async () => {
    queryClient.setQueryData(runsKeys.active, [activeRun]);
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));

    expect(activeRuns()).toHaveLength(1);
    expect(mockStartRun).not.toHaveBeenCalled();
  });

  it("removes the task again when starting fails", async () => {
    const expectWarned = expectSyncWarning();
    mockStartRun.mockRejectedValue({ status: 500, code: "internal_error" });
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));

    expect(activeRuns()).toEqual([]);
    expectWarned("starten", "internal_error");
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: runsKeys.active });
    // Hinweis im Tasks-Screen, statt dass der Task kommentarlos verschwindet
    expect(useStore.getState().trackError).toEqual({ title: "Bed Boost" });
  });

  // Deckt ab: abgelaufene Session (401) zeigt dem nächsten Konto keinen Hinweis zum Task des alten Kontos
  it("shows no notice when the start fails because the session expired", async () => {
    const expectWarned = expectSyncWarning();
    mockStartRun.mockRejectedValue({ status: 401, code: "unauthorized" });
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));

    expect(useStore.getState().trackError).toBeNull();
    expectWarned("starten", "unauthorized");
  });

  // Deckt ab: ein neuer Versuch blendet den alten Hinweis aus
  it("clears the notice when a task is tracked again", async () => {
    useStore.setState({ trackError: { title: "Bed Boost" } });
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));

    expect(useStore.getState().trackError).toBeNull();
  });

  // Deckt ab: Logout während der Start unterwegs ist, ein später Fehler legt den geleerten Cache nicht neu an
  it("does not refill the cleared cache when the start fails after a logout", async () => {
    const expectWarned = expectSyncWarning();
    const start = deferred();
    mockStartRun.mockReturnValue(start.promise);
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));
    queryClient.clear();
    await act(async () => start.reject({ status: 401, code: "unauthorized" }));

    expect(activeRuns()).toBeUndefined();
    expectWarned("starten", "unauthorized");
  });

  // Läuft schon im Backend (z. B. von einem anderen Gerät): Eintrag bleibt, Nachladen holt die Run-ID
  it("keeps the task and reloads when it is already active on the server", async () => {
    mockStartRun.mockRejectedValue({ status: 409, code: "task_already_active" });
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));

    expect(activeRuns()).toHaveLength(1);
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: runsKeys.active });
  });

  it("completes the active run by its id and removes it from Today", async () => {
    queryClient.setQueryData(runsKeys.active, [activeRun]);
    const { result } = await renderActions();

    let completed;
    await act(async () => {
      completed = result.current.completeTask(serverTask.id);
    });

    expect(completed).toMatchObject({ id: serverTask.id, title: "Bed Boost", completionRef: expect.any(String) });
    expect(mockCompleteRun).toHaveBeenCalledWith({ runId: "run-1", completionRef: completed.completionRef });
    expect(activeRuns()).toEqual([]);
  });

  it("creates a completed run for insta-tracked tasks", async () => {
    const { result } = await renderActions();

    await act(async () => {
      result.current.completeTask(serverTask);
    });

    expect(mockStartRun).toHaveBeenCalledWith({
      taskId: serverTask.id,
      complete: true,
      completionRef: expect.any(String)
    });
    expect(mockCompleteRun).not.toHaveBeenCalled();
  });

  // Deckt ab: Abschluss, während der Start noch unterwegs ist. Kein zweiter POST /runs parallel zum Start,
  // der Abschluss wartet auf die Run-ID des Starts.
  it("waits for a pending start and completes its run", async () => {
    const start = deferred();
    mockStartRun.mockReturnValueOnce(start.promise);
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));
    let completed;
    await act(async () => {
      completed = result.current.completeTask(serverTask.id);
    });

    expect(completed).toMatchObject({ id: serverTask.id, completionRef: expect.any(String) });
    expect(activeRuns()).toEqual([]);
    expect(mockStartRun).toHaveBeenCalledTimes(1);
    expect(mockCompleteRun).not.toHaveBeenCalled();

    await act(async () => start.resolve({ run: { id: "run-9" }, reward: null }));

    expect(mockCompleteRun).toHaveBeenCalledWith({ runId: "run-9", completionRef: completed.completionRef });
    expect(mockStartRun).toHaveBeenCalledTimes(1);
  });

  // Start fehlgeschlagen (z. B. Netzwerk): der Abschluss geht als Insta-Abschluss an den Server
  it("insta-completes when the pending start fails", async () => {
    const start = deferred();
    mockStartRun.mockReturnValueOnce(start.promise);
    const { result } = await renderActions();

    await act(async () => result.current.trackTask(serverTask));
    await act(async () => {
      result.current.completeTask(serverTask.id);
    });
    await act(async () => start.reject({ status: 500, code: "internal_error" }));

    expect(mockCompleteRun).not.toHaveBeenCalled();
    expect(mockStartRun).toHaveBeenLastCalledWith(expect.objectContaining({ taskId: serverTask.id, complete: true }));
    // Der Abschluss lädt selbst nach; der fehlgeschlagene Start zeigt keinen Hinweis zu einem erledigten Task
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
    expect(useStore.getState().trackError).toBeNull();
  });

  // Run-ID unbekannt und kein Start unterwegs (z. B. nach einem Neustart): der Server schließt den aktiven Durchlauf ab
  it("insta-completes when the run id is not known yet", async () => {
    queryClient.setQueryData(runsKeys.active, [{ ...activeRun, runId: null }]);
    const { result } = await renderActions();

    await act(async () => {
      result.current.completeTask(serverTask.id);
    });

    expect(mockCompleteRun).not.toHaveBeenCalled();
    expect(mockStartRun).toHaveBeenCalledWith(expect.objectContaining({ complete: true }));
  });

  it("falls back to insta-complete with the same ref when the stored run is gone", async () => {
    queryClient.setQueryData(runsKeys.active, [activeRun]);
    mockCompleteRun.mockRejectedValue({ status: 404, code: "run_not_found" });
    const { result } = await renderActions();

    let completed;
    await act(async () => {
      completed = result.current.completeTask(serverTask.id);
    });

    expect(mockStartRun).toHaveBeenLastCalledWith({
      taskId: serverTask.id,
      complete: true,
      completionRef: completed.completionRef
    });
  });

  // Deckt ab: Doppeltipp auf „Erledigt“. Solange der erste Abschluss unterwegs ist, gibt es keinen zweiten
  // (sonst Insta-Abschluss nach run_not_active und doppelte LP)
  it("ignores a second completion of the same task while the first is pending", async () => {
    const complete = deferred();
    mockCompleteRun.mockReturnValueOnce(complete.promise);
    queryClient.setQueryData(runsKeys.active, [activeRun]);
    const { result } = await renderActions();

    let first;
    let second;
    await act(async () => {
      first = result.current.completeTask(activeRun);
      second = result.current.completeTask(activeRun);
    });

    expect(first).toMatchObject({ completionRef: expect.any(String) });
    expect(second).toBeNull();
    // Die erste Anfrage ist jetzt beim Server, die Antwort steht noch aus
    expect(mockCompleteRun).toHaveBeenCalledTimes(1);

    let whileRunning;
    await act(async () => {
      whileRunning = result.current.completeTask(serverTask);
    });

    expect(whileRunning).toBeNull();
    expect(mockCompleteRun).toHaveBeenCalledTimes(1);
    expect(mockStartRun).not.toHaveBeenCalled();

    await act(async () => complete.resolve({ run: { id: "run-1" } }));
    // Nach dem Abschluss ist der Task wieder abschließbar (z. B. erneut über den Katalog)
    await act(async () => {
      second = result.current.completeTask(serverTask);
    });
    expect(second).toMatchObject({ completionRef: expect.any(String) });
  });

  // Deckt ab: Der Erfolgsscreen zeigt den Platzhalter, solange der Abschluss noch auf die Run-ID des Starts wartet
  // (noch keine Mutation im Cache), und weiß danach, dass nichts mehr kommt
  it("registers the completion ref until the completion has been sent", async () => {
    const start = deferred();
    mockStartRun.mockReturnValueOnce(start.promise);
    const { result } = await renderActions();
    const { pendingCompletions } = getRunSync(queryClient);

    await act(async () => result.current.trackTask(serverTask));
    let completed;
    await act(async () => {
      completed = result.current.completeTask(serverTask.id);
    });
    expect(pendingCompletions.has(completed.completionRef)).toBe(true);

    await act(async () => start.resolve({ run: { id: "run-9" }, reward: null }));

    expect(mockCompleteRun).toHaveBeenCalledWith({ runId: "run-9", completionRef: completed.completionRef });
    expect(pendingCompletions.has(completed.completionRef)).toBe(false);
  });

  // Fehlgeschlagener Abschluss: der Task wird freigegeben, bevor nachgeladen wird, damit er wieder in Today steht
  it("releases the task before reloading when the completion fails", async () => {
    const expectWarned = expectSyncWarning();
    queryClient.setQueryData(runsKeys.active, [activeRun]);
    mockCompleteRun.mockRejectedValue({ status: 500, code: "internal_error" });
    const reloads = [];
    queryClient.invalidateQueries.mockImplementation((filters) => {
      reloads.push({ filters, released: !getRunSync(queryClient).completing.has(serverTask.id) });
      return Promise.resolve();
    });
    const { result } = await renderActions();

    await act(async () => {
      result.current.completeTask(serverTask.id);
    });

    // Genau die laufenden Tasks (Today), nicht z. B. das Journal
    expect(reloads).toEqual([{ filters: { queryKey: runsKeys.active }, released: true }]);
    expectWarned("abschließen", "internal_error");
  });

  it("returns null for unknown ids and ids that are no UUID", async () => {
    const { result } = await renderActions();

    let unknown;
    let local;
    await act(() => {
      unknown = result.current.completeTask("0190a5c4-0000-7c3a-9b2e-1f2a3b4c5d6e");
      local = result.current.completeTask(1);
    });
    await act(async () => result.current.trackTask({ id: 1, title: "Old Mock Task" }));

    expect(unknown).toBeNull();
    expect(local).toBeNull();
    expect(mockStartRun).not.toHaveBeenCalled();
    expect(mockCompleteRun).not.toHaveBeenCalled();
  });
});
