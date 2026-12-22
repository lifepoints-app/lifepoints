import { findViolations, listSourceFiles } from "./sourceFiles.testUtils";

// Farben kommen aus Colors.js (über useAppTheme). Dieser Test findet Farbliterale im übrigen Code.

// Datenpaletten und Hilfsfunktionen, keine Theme-Farben (siehe DESIGN.md §3.2)
const IGNORED = [/^constants\/(Colors|Progression)\.js$/, /^utils\/colorHelpers\.js$/];

// Erlaubte Literale je Datei. Schatten, Scrims und Glas laufen über Tokens (Colors.js, Shadows.js).
const ALLOWED = {};

const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|["'](?:white|black|gray|grey|red)["']/g;

const files = listSourceFiles({ ignore: IGNORED });
const sorted = (list) => [...list].sort();

describe("keine hardcodierten Farben", () => {
  it("keine Farbliterale außerhalb der Allowlist", () => {
    const violations = findViolations(files, (source, file) => {
      const found = sorted(source.match(COLOR_LITERAL) ?? []);
      const allowed = sorted(ALLOWED[file] ?? []);
      return JSON.stringify(found) === JSON.stringify(allowed) ? [] : found;
    });
    expect(violations).toEqual([]);
  });

  it("Allowlist enthält nur existierende Dateien", () => {
    expect(Object.keys(ALLOWED).filter((file) => !files.includes(file))).toEqual([]);
  });
});
