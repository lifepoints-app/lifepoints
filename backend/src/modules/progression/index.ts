// Öffentliche Schnittstelle des Moduls progression (Level, Streaks; Ligen, Saisons und Trophäen folgen).
import { levelFromTotal } from "./level.js";
import { getStreakState, recordCompletionDay } from "./store.js";
import { advanceStreak, currentStreak } from "./streak.js";

export type { LevelState } from "./level.js";
export type { StreakState } from "./streak.js";

export default {
  levelFromTotal,
  advanceStreak,
  currentStreak,
  getStreakState,
  recordCompletionDay
};
