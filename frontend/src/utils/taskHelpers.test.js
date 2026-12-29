import { normalizeTask } from "./taskHelpers";

describe("normalizeTask", () => {
  it("should normalize an API task (lifepoints, category array, _id)", () => {
    expect(normalizeTask({ _id: "abc", title: "T", lifepoints: 15, category: ["Health", "X"], icon: "water" })).toEqual(
      {
        id: "abc",
        title: "T",
        description: undefined,
        category: "Health",
        icon: "water",
        lp: 15
      }
    );
  });

  // Form von mapTask (GET /tasks): id, lp und lifepoints, Kategorien als Array; kein eigenes XP mehr
  it("should normalize a mapped backend task without XP", () => {
    const task = normalizeTask({
      id: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e",
      title: "Bed Boost",
      lp: 50,
      lifepoints: 50,
      category: ["selfcare"]
    });

    expect(task).toMatchObject({ id: "0190a5c4-7d1e-7c3a-9b2e-1f2a3b4c5d6e", lp: 50, category: "selfcare" });
    expect(task).not.toHaveProperty("xp");
  });

  it("should return null for invalid input", () => {
    expect(normalizeTask(null)).toBeNull();
    expect(normalizeTask("1")).toBeNull();
    expect(normalizeTask({ title: "no id" })).toBeNull();
  });
});
