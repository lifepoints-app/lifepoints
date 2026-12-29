import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { getRunSync } from "@/api/runs/runsSync";
import { useCompletionReward } from "@/api/runs/useCompletionReward";
import { useCompleteRun, useStartRun } from "@/api/runs/useRunMutations";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));
jest.mock("@/utils/haptics", () => ({ triggerHaptic: jest.fn() }));
jest.mock("@/store/useStore", () => {
  const { create } = require("zustand");
  return { __esModule: true, default: create(() => ({ setShowLevelUpModal: jest.fn() })) };
});

const progress = { lifepoints: 90, totalEarnedLifepoints: 90, level: 1, currentXp: 90, nextLevelXp: 1000, streak: 1 };
const rewardResult = (lifepoints) => ({ run: { id: "run-1" }, reward: { lifepoints, leveledUp: false, progress } });

// Mutationen und Hook teilen sich den QueryClient wie in der App (Erfolgsscreen liest den Mutation-Cache)
const useHarness = (ref) => ({
  start: useStartRun(),
  complete: useCompleteRun(),
  reward: useCompletionReward(ref)
});

describe("useCompletionReward", () => {
  let wrapper;
  let queryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockApiRequest.mockReset();
    // gcTime Infinity: keine Aufräum-Timer, die Jest nach den Tests offen halten
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } }
    });
    jest.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
  });

  // Leeren in act: clear() und ausstehende Meldungen des notifyManager (setTimeout) rendern die Hooks noch einmal
  afterEach(async () => {
    await act(async () => {
      queryClient.clear();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  it("returns null without a completion ref", async () => {
    const { result } = await renderHook(() => useCompletionReward(undefined), { wrapper });

    expect(result.current).toBeNull();
  });

  it("is pending until the server answers, then returns the awarded LP incl. bonus", async () => {
    let resolveRequest;
    mockApiRequest.mockReturnValue(new Promise((resolve) => (resolveRequest = resolve)));
    // useTaskActions meldet den Abschluss an, bevor es zum Erfolgsscreen geht
    getRunSync(queryClient).pendingCompletions.add("ref-1");
    const { result } = await renderHook(() => useHarness("ref-1"), { wrapper });

    expect(result.current.reward).toEqual({ status: "pending", lifepoints: null });

    await act(async () => {
      result.current.start.mutate({ taskId: "task-1", complete: true, completionRef: "ref-1" });
    });
    expect(result.current.reward.status).toBe("pending");

    await act(async () => resolveRequest(rewardResult(90)));

    await waitFor(() => expect(result.current.reward).toEqual({ status: "success", lifepoints: 90 }));
  });

  // Deckt ab: nur der eigene Abschluss zählt, nicht das Starten eines Tasks oder ein anderer Abschluss
  it("ignores other completions and plain starts", async () => {
    mockApiRequest.mockResolvedValue(rewardResult(50));
    getRunSync(queryClient).pendingCompletions.add("ref-1");
    const { result } = await renderHook(() => useHarness("ref-1"), { wrapper });

    await act(async () => {
      await result.current.start.mutateAsync({ taskId: "task-1", completionRef: "ref-1" });
      await result.current.complete.mutateAsync({ runId: "run-2", completionRef: "ref-other" });
      // notifyManager meldet den Mutationsstatus per setTimeout: abwarten, sonst rendert der Hook nach dem Test
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.reward).toEqual({ status: "pending", lifepoints: null });
  });

  // Deckt ab: Neuladen des Erfolgsscreens im Web, App-Neustart oder Deep-Link. Ohne Mutation und ohne laufenden
  // Abschluss bleibt der Platzhalter nicht für immer stehen.
  it("is unknown when no completion with this ref is pending or cached", async () => {
    const { result } = await renderHook(() => useCompletionReward("ref-from-url"), { wrapper });

    expect(result.current).toEqual({ status: "unknown", lifepoints: null });
  });

  // Abgelaufene Run-ID: erst Fehler, dann Insta-Abschluss mit derselben Kennung; der letzte Versuch zählt
  it("uses the last attempt of a completion", async () => {
    mockApiRequest
      .mockRejectedValueOnce(Object.assign(new Error("run_not_found"), { status: 404, code: "run_not_found" }))
      .mockResolvedValueOnce(rewardResult(75));
    const { result } = await renderHook(() => useHarness("ref-1"), { wrapper });

    await act(async () => {
      await result.current.complete.mutateAsync({ runId: "run-1", completionRef: "ref-1" }).catch(() => {});
    });
    await waitFor(() => expect(result.current.reward.status).toBe("error"));

    await act(async () => {
      await result.current.start.mutateAsync({ taskId: "task-1", complete: true, completionRef: "ref-1" });
    });

    await waitFor(() => expect(result.current.reward).toEqual({ status: "success", lifepoints: 75 }));
  });

  // Tageslimit: der Erfolgsscreen braucht den Code, um den Grund anzuzeigen
  it("returns the error code of a rejected completion", async () => {
    // Wie apiRequest: Der Code steht in error.code, error.message ist ein anderer Text
    mockApiRequest.mockRejectedValue(
      Object.assign(new Error("API error: 429 (daily_task_limit_reached)"), {
        status: 429,
        code: "daily_task_limit_reached"
      })
    );
    const { result } = await renderHook(() => useHarness("ref-1"), { wrapper });

    await act(async () => {
      await result.current.start
        .mutateAsync({ taskId: "task-1", complete: true, completionRef: "ref-1" })
        .catch(() => {});
    });

    await waitFor(() =>
      expect(result.current.reward).toEqual({
        status: "error",
        lifepoints: null,
        errorCode: "daily_task_limit_reached"
      })
    );
  });

  // TanStack räumt Mutationen ohne Beobachter nach gcTime weg; der Erfolgsscreen ist dann evtl. noch offen
  it("keeps the last known reward when the mutation is garbage collected", async () => {
    mockApiRequest.mockResolvedValue(rewardResult(60));
    const { result } = await renderHook(() => useHarness("ref-1"), { wrapper });

    await act(async () => {
      await result.current.start.mutateAsync({ taskId: "task-1", complete: true, completionRef: "ref-1" });
    });
    await waitFor(() => expect(result.current.reward).toEqual({ status: "success", lifepoints: 60 }));

    // Wie der GC nach gcTime: remove() pro Mutation (clear() meldet die Mutationen vor dem Löschen)
    const mutationCache = queryClient.getMutationCache();
    await act(async () => {
      mutationCache.getAll().forEach((mutation) => mutationCache.remove(mutation));
      // useMutationState meldet Änderungen über notifyManager (setTimeout): abwarten, bis neu gerendert ist
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
    expect(result.current.reward).toEqual({ status: "success", lifepoints: 60 });
  });
});
