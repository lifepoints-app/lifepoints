import { describe, expect, it } from "vitest";

import { levelFromTotal } from "./level.js";

describe("level", () => {
  // Level-Formel: 1.000 LP für Level 2, danach je 350 mehr (nextLevelXp 1000, 1350, 1700)
  it("berechnet Level und Fortschritt aus den verdienten LP", () => {
    expect(levelFromTotal(0)).toEqual({ level: 1, currentXp: 0, nextLevelXp: 1000 });
    expect(levelFromTotal(999)).toEqual({ level: 1, currentXp: 999, nextLevelXp: 1000 });
    expect(levelFromTotal(1000)).toEqual({ level: 2, currentXp: 0, nextLevelXp: 1350 });
    expect(levelFromTotal(2400)).toEqual({ level: 3, currentXp: 50, nextLevelXp: 1700 });
  });
});
