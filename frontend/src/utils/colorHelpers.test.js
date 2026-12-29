import { addOpacity, getContrastRatio } from "./colorHelpers";

describe("addOpacity", () => {
  it("should return 'transparent' if no color is provided", () => {
    expect(addOpacity(undefined, 0.5)).toBe("transparent");
    expect(addOpacity(null, 0.5)).toBe("transparent");
    expect(addOpacity("", 0.5)).toBe("transparent");
  });

  it("should return formated color for rgb values", () => {
    expect(addOpacity("rgb(0, 0, 0)", 0.5)).toBe("rgba(0, 0, 0, 0.5)");
  });

  it("should overwrite current opacity with new one for rgba values", () => {
    expect(addOpacity("rgba(0, 0, 0, 0.5)", 0.7)).toBe("rgba(0, 0, 0, 0.7)");
  });
});

describe("getContrastRatio", () => {
  it("liefert 21 für Schwarz auf Weiß und 1 für gleiche Farben", () => {
    expect(getContrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(getContrastRatio("rgb(10, 20, 30)", "rgb(10, 20, 30)")).toBeCloseTo(1, 5);
  });

  it("mischt transparente Vordergründe auf den Hintergrund", () => {
    expect(getContrastRatio("rgba(0, 0, 0, 0)", "#ffffff")).toBeCloseTo(1, 5);
  });

  it("gibt null für unbekannte Farben zurück", () => {
    expect(getContrastRatio("noColor", "#fff")).toBeNull();
  });
});
