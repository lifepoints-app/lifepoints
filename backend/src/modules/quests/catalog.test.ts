import { describe, expect, it } from "vitest";

import { evaluateQuest, periodStart, QUESTS } from "./catalog.js";

const daily = QUESTS.find((q) => q.period === "day")!;
const weekly = QUESTS.find((q) => q.period === "week")!;

describe("quests", () => {
  it("beginnt Wochen am Montag", () => {
    expect(periodStart("week", "2026-11-28")).toBe("2026-11-23"); // Samstag → Montag
    expect(periodStart("week", "2026-11-29")).toBe("2026-11-23"); // Sonntag → Montag davor
    expect(periodStart("week", "2026-11-23")).toBe("2026-11-23");
    expect(periodStart("day", "2026-11-28")).toBe("2026-11-28");
  });

  it("zählt nur Abschlüsse im laufenden Zeitraum", () => {
    const byDay = new Map([
      ["2026-11-22", 5], // Vorwoche
      ["2026-11-24", 1],
      ["2026-11-28", 1]
    ]);
    expect(evaluateQuest(daily, "2026-11-28", byDay, false)).toMatchObject({ progress: 1, completed: false });
    expect(evaluateQuest(weekly, "2026-11-28", byDay, false)).toMatchObject({ progress: 2, completed: false });
  });

  it("deckelt den Fortschritt beim Ziel", () => {
    const byDay = new Map([["2026-11-28", 7]]);
    expect(evaluateQuest(daily, "2026-11-28", byDay, true)).toMatchObject({
      progress: daily.target,
      completed: true,
      claimed: true
    });
  });
});
