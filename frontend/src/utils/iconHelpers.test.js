import { getName } from "./iconHelpers";

describe("getName", () => {
  it("should return -line if outline is true", () => {
    expect(getName("ball", true)).toBe("ball-line");
    expect(getName("home", true)).toBe("home-line");
  });

  it("should return -fill if outline is false", () => {
    expect(getName("ball", false)).toBe("ball-fill");
    expect(getName("home", false)).toBe("home-fill");
  });
});
