import { Shadows } from "./Shadows";

describe("Shadows", () => {
  it.each(["raised", "floating", "sheet"])("%s ist ein boxShadow-String mit Schattenfarbe", (token) => {
    expect(Shadows[token]).toMatch(/^-?\d+px -?\d+px \d+px rgba\(0, 0, 0, [\d.]+\)$/);
  });

  it("card behält den seitlichen Versatz", () => {
    expect(Shadows.card).toBe("-2px 0px 5px rgba(0, 0, 0, 0.2)");
  });
});
