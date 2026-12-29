// Level-Formel: 1.000 LP für Level 2, danach je Level +350 LP mehr als für das vorige.
// Das Level wird nicht gespeichert, sondern aus total_earned_lifepoints berechnet (XP = verdiente LP).
export const BASE_LEVEL_LP = 1000;
export const LEVEL_LP_INCREMENT = 350;

const lpRequiredForNextLevel = (level: number): number => BASE_LEVEL_LP + (level - 1) * LEVEL_LP_INCREMENT;

export type LevelState = {
  readonly level: number;
  // LP innerhalb des aktuellen Levels
  readonly currentXp: number;
  // LP, die für das nächste Level im aktuellen Level nötig sind
  readonly nextLevelXp: number;
};

export const levelFromTotal = (totalEarned: number): LevelState => {
  let level = 1;
  let remaining = Math.max(0, Math.floor(totalEarned));
  while (remaining >= lpRequiredForNextLevel(level)) {
    remaining -= lpRequiredForNextLevel(level);
    level += 1;
  }
  return { level, currentXp: remaining, nextLevelXp: lpRequiredForNextLevel(level) };
};
