import { getContrastRatio } from "@/utils/colorHelpers";

import { Colors } from "./Colors";

const AA_TEXT = 4.5;

describe("Colors Kontrast (WCAG AA)", () => {
  describe.each(["background", "surface"])("auf %s", (bg) => {
    it.each(["text", "textMuted", "accent", "success", "error"])("%s erreicht 4.5:1", (token) => {
      expect(getContrastRatio(Colors[token], Colors[bg])).toBeGreaterThanOrEqual(AA_TEXT);
    });
  });

  it("textOnAccent erreicht 4.5:1 auf accent (Primärbutton)", () => {
    expect(getContrastRatio(Colors.textOnAccent, Colors.accent)).toBeGreaterThanOrEqual(AA_TEXT);
  });
});
