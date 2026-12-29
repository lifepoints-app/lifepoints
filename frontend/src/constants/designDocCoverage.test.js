import fs from "fs";
import path from "path";

import { Colors } from "./Colors";
import { Curve, Duration, Press, Pulse, Spring } from "./Motion";
import { Radius } from "./Radius";
import { Shadows } from "./Shadows";
import { Spacing } from "./Spacing";
import { FontFamily, Typography } from "./Typography";

// DESIGN.md beschreibt jeden Token mit seinem Wert. Ändert sich ein Token im Code, muss die
// Tabelle in DESIGN.md mitgezogen werden, sonst schlägt dieser Test fehl.
const DOC = fs.readFileSync(path.join(__dirname, "..", "..", "DESIGN.md"), "utf8");

// --- Markdown lesen ---------------------------------------------------------------------------

// Abschnitt "## <Nummer>. <Titel>" bis zur nächsten "## "-Überschrift.
const section = (title) => {
  const parts = DOC.split(/^## /m);
  const match = parts.find((part) => new RegExp(`^\\d+\\. ${title}\\s*$`, "m").test(part.split("\n")[0]));
  if (!match) throw new Error(`Abschnitt "${title}" fehlt in DESIGN.md`);
  return match;
};

const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());

// Alle Tabellen eines Abschnitts als Zeilen-Objekte { <Spaltenkopf>: <Zelle> }.
const tableRows = (text) => {
  const rows = [];
  let header = null;
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("|")) {
      header = null;
      continue;
    }
    const row = cells(line);
    if (!header) header = row;
    else if (!row.every((cell) => /^:?-+:?$/.test(cell))) {
      rows.push(Object.fromEntries(header.map((name, i) => [name, row[i]])));
    }
  }
  return rows;
};

// Zeile, deren erste Zelle den Token nennt (`key` oder `key(...)`).
const findRow = (rows, key) =>
  rows.find((row) => new RegExp("^`" + key + "(\\([^`]*\\))?`$").test(Object.values(row)[0]));

// --- Erwartete Zellen aus den Token-Werten ------------------------------------------------------

const code = (value) => `\`${value}\``;

const WEIGHT = { [FontFamily.regular]: "Regular", [FontFamily.semiBold]: "SemiBold", [FontFamily.bold]: "Bold" };

// "-2px 0px 5px rgba(0, 0, 0, 0.2)" → "`-2px 0px 5px` black 20 %"
const shadowCell = (value) => {
  const match = /^(.+px) rgba\(0, 0, 0, ([\d.]+)\)$/.exec(value);
  if (!match) throw new Error(`Unerwartetes Schattenformat: ${value}`);
  return `${code(match[1])} black ${Math.round(Number(match[2]) * 100)} %`;
};

// { speed: 500, bounciness: 10 } → "speed 500, bounciness 10"
const springCell = (value) =>
  Object.entries(value)
    .map(([name, number]) => `${name} ${number}`)
    .join(", ");

// Je Gruppe: Abschnitt, Spalte und wie der Token-Wert dort steht.
// `pick` schneidet aus der Zelle den Teil, der verglichen wird (z. B. nur das Gewicht vor dem Komma).
const SPECS = [
  { name: "Colors", tokens: Colors, section: "Color", column: "Value", expected: code },
  { name: "FontFamily", tokens: FontFamily, section: "Typography", column: "Font", expected: code },
  {
    name: "Typography (Größe)",
    tokens: Typography,
    section: "Typography",
    column: "Size / line height",
    expected: (v) => `${v.fontSize} / ${v.lineHeight}`
  },
  {
    name: "Typography (Schnitt)",
    tokens: Typography,
    section: "Typography",
    column: "Weight",
    expected: (v) => WEIGHT[v.fontFamily],
    pick: (cell) => cell.split(",")[0].trim()
  },
  { name: "Spacing", tokens: Spacing, section: "Spacing and layout", column: "Value", expected: String },
  { name: "Radius", tokens: Radius, section: "Shape", column: "Value", expected: String },
  { name: "Shadows", tokens: Shadows, section: "Depth", column: "Value", expected: shadowCell },
  { name: "Duration", tokens: Duration, section: "Motion and haptics", column: "Value", expected: String },
  { name: "Spring", tokens: Spring, section: "Motion and haptics", column: "Value", expected: springCell },
  { name: "Press", tokens: Press, section: "Motion and haptics", column: "Value", expected: String },
  { name: "Pulse", tokens: Pulse, section: "Motion and haptics", column: "Value", expected: String }
];

const isFunction = (value) => typeof value === "function";

// Werte, die Funktionen sind (z. B. Easing-Kurven), lassen sich nicht vergleichen.
const valueEntries = (tokens) => Object.entries(tokens).filter(([, value]) => !isFunction(value));

// --- Tests --------------------------------------------------------------------------------------

// Nur Token ohne Wertetest: Funktionen und Gruppen ohne Eintrag in SPECS. Für alle anderen verlangt
// der Wertetest unten bereits eine Tabellenzeile mit dem Namen.
describe("DESIGN.md nennt jeden Token ohne Wertetest", () => {
  const TOKENS = { Colors, Typography, FontFamily, Spacing, Radius, Shadows, Duration, Curve, Spring, Press, Pulse };
  const documented = (key) => new RegExp("`" + key + "(\\([^`]*\\))?`").test(DOC);
  const hasValueTest = (tokens, value) => !isFunction(value) && SPECS.some((spec) => spec.tokens === tokens);

  const nameOnly = Object.entries(TOKENS).flatMap(([group, tokens]) =>
    Object.entries(tokens)
      .filter(([, value]) => !hasValueTest(tokens, value))
      .map(([key]) => [group, key])
  );

  it.each(nameOnly)("%s > %s", (_, key) => {
    expect(documented(key)).toBe(true);
  });
});

describe("DESIGN.md nennt die Werte wie im Code", () => {
  describe.each(SPECS.map((spec) => [spec.name, spec]))("%s", (_, spec) => {
    const rows = tableRows(section(spec.section));

    it.each(valueEntries(spec.tokens))("%s", (key, value) => {
      const row = findRow(rows, key);
      if (!row) throw new Error(`Keine Tabellenzeile für \`${key}\` im Abschnitt "${spec.section}"`);
      if (!(spec.column in row)) throw new Error(`Spalte "${spec.column}" fehlt in der Tabelle für \`${key}\``);

      const pick = spec.pick ?? ((cell) => cell);
      expect(pick(row[spec.column])).toBe(spec.expected(value));
    });
  });
});
