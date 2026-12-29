import { findViolations, listSourceFiles } from "./sourceFiles.testUtils";

// Farben kommen aus Colors.js (über useAppTheme). Dieser Test findet Farbliterale im übrigen Code.

// Datenpaletten und Hilfsfunktionen, keine Theme-Farben (siehe DESIGN.md §3.2)
const IGNORED = [/^constants\/(Colors|Progression)\.js$/, /^utils\/colorHelpers\.js$/];

const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|["'](?:white|black|gray|grey|red)["']/g;

const files = listSourceFiles({ ignore: IGNORED });

// Ausnahmen je Datei gibt es bewusst nicht: Schatten, Scrims und Glas laufen über Tokens (Colors.js, Shadows.js).
describe("keine hardcodierten Farben", () => {
  it("keine Farbliterale außerhalb der Tokens und Datenpaletten", () => {
    expect(findViolations(files, (source) => source.match(COLOR_LITERAL) ?? [])).toEqual([]);
  });
});
