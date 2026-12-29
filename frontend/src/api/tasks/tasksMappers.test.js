import { isServerId, mapTask } from "./tasksMappers";

const dto = {
  id: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e",
  slug: "bed-boost",
  title: "Bed Boost",
  description: "Bett machen",
  categories: ["home", "habits"],
  icon: "bed",
  image: null,
  substeps: [],
  inputUnit: null,
  estimatedMinutes: 5,
  defaultTier: "middle",
  points: { easy: 5, middle: 10, hard: 20 },
  lifepoints: 10
};

describe("tasksMappers", () => {
  it("maps a TaskDto to the app task shape", () => {
    expect(mapTask(dto)).toEqual(
      expect.objectContaining({
        id: dto.id,
        title: "Bed Boost",
        category: ["home", "habits"],
        lifepoints: 10,
        lp: 10
      })
    );
  });

  it("recognizes backend ids (UUID) only", () => {
    expect(isServerId(dto.id)).toBe(true);
    expect(isServerId(1)).toBe(false);
    expect(isServerId("task-1")).toBe(false);
  });
});
