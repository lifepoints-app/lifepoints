import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { profileKeys } from "@/api/profile/profileOptions";
import { questsKeys } from "@/api/quests/questsOptions";
import { useClaimQuest, useQuests } from "@/api/quests/useQuests";
import useStore from "@/store/useStore";
import { triggerHaptic } from "@/utils/haptics";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));

jest.mock("@/utils/haptics", () => ({ triggerHaptic: jest.fn() }));

jest.mock("@/store/useStore", () => {
  const { create } = require("zustand");
  return {
    __esModule: true,
    default: create((set) => ({
      showLevelUpModal: false,
      setShowLevelUpModal: (visible) => set({ showLevelUpModal: visible })
    }))
  };
});

const questDto = (overrides = {}) => ({
  id: "q_daily_01",
  title: "Log 2 tasks",
  period: "day",
  trigger: "TASK_COMPLETED",
  target: 2,
  progress: 2,
  reward: 50,
  completed: true,
  claimed: false,
  periodStart: "2026-12-10",
  resetsOn: "2026-12-11",
  ...overrides
});
const weeklyDto = questDto({
  id: "q_weekly_03",
  period: "week",
  target: 3,
  progress: 1,
  reward: 300,
  completed: false
});
// LP bewusst nicht Cache + Belohnung (100 + 50): eine lokale Rechnung fiele sonst nicht auf
const progress = (level) => ({
  lifepoints: 180,
  totalEarnedLifepoints: 420,
  level,
  currentXp: 70,
  nextLevelXp: 200,
  streak: 4
});

describe("useQuests", () => {
  let queryClient;
  let wrapper;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockApiRequest.mockReset();
    await act(() => useStore.setState({ showLevelUpModal: false }));
    // gcTime Infinity: keine Aufräum-Timer, die Jest nach den Tests offen halten
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } }
    });
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
  });

  afterEach(() => {
    queryClient.clear();
  });

  it("loads the quests from GET /quests", async () => {
    mockApiRequest.mockResolvedValue({ data: [questDto(), weeklyDto] });
    const { result } = await renderHook(() => useQuests(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockApiRequest).toHaveBeenCalledWith("/quests");
    expect(result.current.data.map((quest) => [quest.id, quest.currentProgress, quest.points])).toEqual([
      ["q_daily_01", 2, 50],
      ["q_weekly_03", 1, 300]
    ]);
  });

  describe("useClaimQuest", () => {
    beforeEach(() => {
      queryClient.setQueryData(
        questsKeys.all,
        [questDto(), weeklyDto].map((dto) => ({ id: dto.id, collected: false }))
      );
      queryClient.setQueryData(profileKeys.me, {
        name: "Tester",
        level: 1,
        profileXp: 0,
        maxXp: 100,
        lifepoints: 100,
        totalEarnedLifepoints: 340,
        streak: 3
      });
      jest.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    });

    // Deckt ab: LP nach dem Einlösen kommen aus der Antwort des Servers, nicht aus einer lokalen Rechnung
    it("writes the claimed quest and the new progress into the cache", async () => {
      mockApiRequest.mockResolvedValue({ quest: questDto({ claimed: true }), progress: progress(1) });
      const { result } = await renderHook(() => useClaimQuest(), { wrapper });

      await act(() => result.current.mutateAsync("q_daily_01"));
      // Der Hook-Status folgt per Timer; abwarten, damit kein Update außerhalb von act() landet
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(mockApiRequest.mock.calls).toEqual([["/quests/q_daily_01/claim", { method: "POST", body: "{}" }]]);
      expect(queryClient.getQueryData(questsKeys.all)).toEqual([
        {
          id: "q_daily_01",
          title: "Log 2 tasks",
          period: "day",
          target: 2,
          currentProgress: 2,
          points: 50,
          completed: true,
          collected: true,
          periodStart: "2026-12-10",
          resetsOn: "2026-12-11"
        },
        { id: "q_weekly_03", collected: false }
      ]);
      expect(queryClient.getQueryData(profileKeys.me)).toEqual({
        name: "Tester",
        level: 1,
        profileXp: 70,
        maxXp: 200,
        lifepoints: 180,
        totalEarnedLifepoints: 420,
        streak: 4
      });
      expect(useStore.getState().showLevelUpModal).toBe(false);
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.me });
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: questsKeys.all });
    });

    it("opens the level-up modal when the claim raises the level", async () => {
      mockApiRequest.mockResolvedValue({ quest: questDto({ claimed: true }), progress: progress(2) });
      const { result } = await renderHook(() => useClaimQuest(), { wrapper });

      await act(() => result.current.mutateAsync("q_daily_01"));
      // Der Hook-Status folgt per Timer; abwarten, damit kein Update außerhalb von act() landet
      await waitFor(() => expect(result.current.isSuccess).toBe(true));

      expect(queryClient.getQueryData(profileKeys.me)).toMatchObject({ level: 2 });
      expect(useStore.getState().showLevelUpModal).toBe(true);
      expect(triggerHaptic).toHaveBeenCalledWith("success");
    });

    // Schon eingelöst (z. B. auf einem anderen Gerät): der Stand des Servers gilt, nichts lokal ändern;
    // auch GET /me neu laden, weil die LP aus dem Einlösen auf dem anderen Gerät hier noch fehlen
    it("keeps the cache and reloads quests and profile when the claim fails", async () => {
      const error = Object.assign(new Error("conflict"), { status: 409, code: "quest_already_claimed" });
      mockApiRequest.mockRejectedValue(error);
      const { result } = await renderHook(() => useClaimQuest(), { wrapper });

      await act(async () => {
        await expect(result.current.mutateAsync("q_daily_01")).rejects.toBe(error);
      });
      await waitFor(() => expect(result.current.isError).toBe(true));

      expect(queryClient.getQueryData(questsKeys.all)[0]).toEqual({ id: "q_daily_01", collected: false });
      expect(queryClient.getQueryData(profileKeys.me)).toMatchObject({ lifepoints: 100 });
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: questsKeys.all });
      expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.me });
    });
  });
});
