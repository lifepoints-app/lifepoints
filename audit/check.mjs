// Prüft das Test-Audit: node audit/check.mjs (Exit-Code 1, solange etwas fehlt oder eine Regel verletzt ist)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AUDIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(AUDIT);
const RESULTS = path.join(AUDIT, "results");

const HERKUNFT = ["anforderung", "offensichtlich", "code", "nicht-feststellbar"];
const ERGEBNIS = ["rot", "gruen", "nicht-moeglich"];
const URTEIL = ["behalten", "verbessern", "löschen", "unklar"];
const PRIORITAET = ["hoch", "mittel", "niedrig"];
const ART = ["assertion", "naheliegender-fehler", "handler-weitergabe", "sperre-entfernt"];
const LUECKE = ["gegenprobe", "sonstige"];
const LOESCHGRUND = ["toter-code", "duplikat", "kein-sinnvolles-verhalten"];
// Vor "nur vom Code übernommen" (herkunft "code") zu durchsuchen
const ANFORDERUNGEN = ["frontend/DESIGN.md", "MVP-SCOPE.md", "CLAUDE.md", "frontend/CLAUDE.md", "backend/CLAUDE.md"];

const errors = [];
const fail = (rule, text) => errors.push(`[${rule}] ${text}`);
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
const empty = (value) => typeof value !== "string" || value.trim() === "";
const list = (value) => (Array.isArray(value) ? value : []);
// Vergleich ohne Rücksicht auf Leerraum, damit umbrochene Assertions passen
const squash = (text) => String(text).replace(/\s+/g, "");

const inventory = JSON.parse(readFileSync(path.join(AUDIT, "inventory.json"), "utf8"));
const base = inventory.basisCommit;
const known = new Map(inventory.tests.map((test) => [test.id, test]));
if (known.size !== inventory.tests.length) fail("doppelt", "inventory.json enthält doppelte IDs");

// --- Außerhalb von audit/ darf nichts vom Basis-Commit abweichen ---
const lines = (out) => out.split("\0").filter(Boolean);
const OUTSIDE = ["--", ".", ":(exclude)audit"];
const changed = new Set([
  ...lines(git("diff", "--name-only", "--no-renames", "-z", base, "HEAD", ...OUTSIDE)), // committet
  ...lines(git("diff", "--name-only", "--no-renames", "-z", "--cached", base, ...OUTSIDE)), // vorgemerkt
  ...lines(git("diff", "--name-only", "--no-renames", "-z", base, ...OUTSIDE)), // Arbeitsverzeichnis
  ...lines(git("ls-files", "--others", "--exclude-standard", "-z", ...OUTSIDE)) // neu, nicht versioniert
]);
for (const file of changed) fail("abweichung", `${file} weicht vom Basis-Commit ab`);

// --- Ergebnisse ---
const baseFiles = new Map();
const baseContent = (file) => {
  if (!baseFiles.has(file)) {
    let content = null;
    try {
      content = execFileSync("git", ["show", `${base}:${file}`], {
        cwd: ROOT,
        encoding: "utf8",
        maxBuffer: 1 << 28,
        stdio: ["ignore", "pipe", "ignore"]
      });
    } catch {
      // Datei gibt es im Basis-Commit nicht: wird unten gemeldet
    }
    baseFiles.set(file, content);
  }
  return baseFiles.get(file);
};

const checkProof = (at, proof) => {
  if (!ERGEBNIS.includes(proof?.ergebnis)) return fail("pflichtfeld", `${at}.ergebnis fehlt oder ist ungültig`);
  if (proof.ergebnis === "nicht-moeglich") {
    if (empty(proof.begruendung)) fail("pflichtfeld", `${at}.begruendung ist leer`);
    return;
  }
  for (const field of ["datei", "vorher"]) if (empty(proof[field])) fail("pflichtfeld", `${at}.${field} ist leer`);
  // "nachher" darf leer sein (Code gelöscht), muss aber angegeben sein und sich unterscheiden
  if (typeof proof.nachher !== "string") fail("pflichtfeld", `${at}.nachher fehlt`);
  else if (proof.nachher === proof.vorher) fail("beweis", `${at} ändert nichts`);
  if (!empty(proof.datei) && !empty(proof.vorher)) {
    const content = baseContent(proof.datei);
    if (content === null) fail("beweis", `${at}: ${proof.datei} gibt es im Basis-Commit nicht`);
    else if (!content.includes(proof.vorher)) fail("beweis", `${at}: "vorher" steht nicht in ${proof.datei}`);
  }
  if (proof.ergebnis === "rot") {
    if (empty(proof.fehlermeldung)) fail("pflichtfeld", `${at}.fehlermeldung ist leer`);
    if (typeof proof.anAssertion !== "boolean") fail("pflichtfeld", `${at}.anAssertion fehlt`);
  }
};

const checkTest = (test) => {
  const id = test.id;
  for (const field of ["verhalten", "begruendung"]) {
    if (!empty(test[field])) continue;
    if (field === "begruendung" && test.urteil === "löschen") fail("löschen", `${id}: "löschen" ohne Begründung`);
    else fail("pflichtfeld", `${id}: ${field} ist leer`);
  }
  if (!HERKUNFT.includes(test.erwarteterWert?.herkunft)) {
    fail("pflichtfeld", `${id}: erwarteterWert.herkunft fehlt oder ist ungültig`);
  }
  if (test.erwarteterWert?.herkunft === "anforderung" && empty(test.erwarteterWert.quelle)) {
    fail("pflichtfeld", `${id}: erwarteterWert.quelle ist leer`);
  }
  if (test.erwarteterWert?.herkunft === "code") {
    const open = ANFORDERUNGEN.filter((file) => !list(test.erwarteterWert.geprueft).includes(file));
    if (open.length > 0) fail("herkunft", `${id}: "code", aber nicht geprüft: ${open.join(", ")}`);
  }
  if (typeof test.nurMocks !== "boolean") fail("pflichtfeld", `${id}: nurMocks fehlt`);
  if (!Array.isArray(test.duplikate)) fail("pflichtfeld", `${id}: duplikate fehlt`);
  for (const other of list(test.duplikate)) {
    if (other === id || !known.has(other)) fail("duplikate", `${id}: ungültige Duplikat-ID "${other}"`);
  }
  const proofs = list(test.beweise);
  if (proofs.length === 0) fail("pflichtfeld", `${id}: beweise ist leer`);
  proofs.forEach((proof, index) => {
    const at = `${id}: beweise[${index}]`;
    if (!ART.includes(proof?.art)) fail("pflichtfeld", `${at}.art fehlt oder ist ungültig`);
    if (empty(proof?.ziel)) fail("pflichtfeld", `${at}.ziel ist leer`);
    checkProof(at, proof);
  });

  // Lücken ändern das Urteil nicht. Ein Beweis ist freiwillig, muss dann aber grün sein
  if (!Array.isArray(test.luecken)) fail("pflichtfeld", `${id}: luecken fehlt`);
  list(test.luecken).forEach((gap, index) => {
    const at = `${id}: luecken[${index}]`;
    if (!LUECKE.includes(gap?.art)) fail("luecken", `${at}.art fehlt oder ist ungültig`);
    if (empty(gap?.beschreibung)) fail("luecken", `${at}.beschreibung ist leer`);
    if (gap?.beweis === undefined) return;
    checkProof(`${at}.beweis`, gap.beweis);
    if (gap.beweis?.ergebnis !== "gruen") fail("luecken", `${at}.beweis ist nicht grün, also keine Lücke`);
  });

  // Je Assertion eine Probe, dazu ein naheliegender Fehler und bei Events die Handler-Weitergabe
  const source = baseContent(known.get(id).datei) ?? "";
  const ofKind = (art) => proofs.filter((proof) => proof?.art === art);
  const assertions = list(test.assertionen);
  if (assertions.length === 0) fail("pflichtfeld", `${id}: assertionen ist leer`);
  for (const assertion of assertions) {
    if (empty(assertion) || !squash(source).includes(squash(assertion))) {
      fail("assertion", `${id}: Assertion steht nicht in der Testdatei: "${assertion}"`);
    } else if (![...ofKind("assertion"), ...ofKind("sperre-entfernt")].some((proof) => proof.ziel === assertion)) {
      fail("assertion", `${id}: keine Probe für "${assertion}"`);
    }
  }
  for (const proof of [...ofKind("assertion"), ...ofKind("sperre-entfernt")]) {
    if (!assertions.includes(proof.ziel)) fail("assertion", `${id}: Probe mit unbekanntem Ziel "${proof.ziel}"`);
  }
  if (ofKind("naheliegender-fehler").length === 0) fail("naheliegend", `${id}: keine Probe "naheliegender-fehler"`);
  if (/\b(fireEvent|userEvent)\b/.test(source) && typeof test.loestEventAus !== "boolean") {
    fail("handler", `${id}: loestEventAus fehlt, die Testdatei nutzt fireEvent/userEvent`);
  }
  if (typeof test.negativtest !== "boolean") fail("pflichtfeld", `${id}: negativtest fehlt`);
  if (test.negativtest === true) {
    // Entscheidend ist die entfernte Sperre, die Handler-Weitergabe zählt hier nicht
    if (ofKind("sperre-entfernt").length === 0) fail("negativtest", `${id}: keine Probe "sperre-entfernt"`);
    if (test.gegenprobe === null) {
      if (!list(test.luecken).some((gap) => gap?.art === "gegenprobe")) {
        fail("negativtest", `${id}: ohne Gegenprobe fehlt die Lücke mit art "gegenprobe"`);
      }
    } else if (test.gegenprobe === id || known.get(test.gegenprobe)?.datei !== known.get(id).datei) {
      fail("negativtest", `${id}: gegenprobe muss die ID eines anderen Tests derselben Datei oder null sein`);
    }
  } else {
    if (test.gegenprobe !== undefined || ofKind("sperre-entfernt").length > 0) {
      fail("negativtest", `${id}: gegenprobe und "sperre-entfernt" nur bei negativtest: true`);
    }
    if (test.loestEventAus === true && ofKind("handler-weitergabe").length === 0) {
      fail("handler", `${id}: keine Probe "handler-weitergabe"`);
    }
    const deadHandlerMissed = ofKind("handler-weitergabe").some((proof) => proof.ergebnis === "gruen");
    if (deadHandlerMissed && !["verbessern", "löschen"].includes(test.urteil)) {
      fail("handler", `${id}: grün trotz unterbrochenem Handler, Urteil muss "verbessern" sein (oder "löschen")`);
    }
  }
  // Beweise, die über das Urteil entscheiden
  const decisive = proofs.filter((proof) => !(test.negativtest === true && proof?.art === "handler-weitergabe"));
  const green = decisive.some((proof) => proof?.ergebnis === "gruen");

  if (test.urteil === "löschen") {
    if (!LOESCHGRUND.includes(test.loeschgrund)) fail("löschen", `${id}: loeschgrund fehlt oder ist ungültig`);
    if (test.loeschgrund === "duplikat" && list(test.duplikate).length === 0) {
      fail("löschen", `${id}: loeschgrund "duplikat" ohne ID in duplikate`);
    }
  } else if (test.loeschgrund !== undefined) {
    fail("löschen", `${id}: loeschgrund nur beim Urteil "löschen"`);
  }

  if (test.urteil === "verbessern") {
    if (!PRIORITAET.includes(test.prioritaet)) fail("verbessern", `${id}: prioritaet fehlt oder ist ungültig`);
    if (!green) fail("verbessern", `${id}: "verbessern" ohne grüne Probe im abgesicherten Verhalten`);
  } else if (test.prioritaet !== undefined) {
    fail("verbessern", `${id}: prioritaet nur beim Urteil "verbessern"`);
  }

  if (!URTEIL.includes(test.urteil)) fail("pflichtfeld", `${id}: urteil fehlt oder ist ungültig`);
  if (test.urteil === "behalten") {
    const allRed = decisive.length > 0 && decisive.every((p) => p?.ergebnis === "rot" && p.anAssertion === true);
    if (!allRed) fail("behalten", `${id}: "behalten" ohne durchgehend roten Beweis an der Assertion`);
    if (test.erwarteterWert?.herkunft === "nicht-feststellbar") {
      fail("behalten", `${id}: "behalten", obwohl die Herkunft des erwarteten Werts nicht feststellbar ist`);
    }
  }
};

// Jedes expect( einer fertig bewerteten Testdatei muss in "assertionen" eines Tests vorkommen
const checkAssertionsListed = (file, tests) => {
  const listed = tests.flatMap((test) => list(test?.assertionen)).map(squash).filter(Boolean);
  const source = baseContent(file) ?? "";
  for (const match of source.matchAll(/\bexpect\(/g)) {
    const rest = squash(source.slice(match.index));
    if (listed.some((assertion) => rest.startsWith(assertion))) continue;
    const line = source.slice(0, match.index).split("\n").length;
    fail("assertion", `${file}:${line}: Assertion fehlt in "assertionen"`);
  }
};

const seen = new Map();
const rated = [];
const resultFiles = existsSync(RESULTS)
  ? readdirSync(RESULTS, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => path.relative(RESULTS, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
      .sort()
  : [];
for (const file of resultFiles) {
  let result;
  try {
    result = JSON.parse(readFileSync(path.join(RESULTS, file), "utf8"));
  } catch (error) {
    fail("format", `results/${file}: kein gültiges JSON (${error.message})`);
    continue;
  }
  if (`${result?.datei}.json` !== file) fail("format", `results/${file}: "datei" passt nicht zum Dateinamen`);
  if (!Array.isArray(result?.tests)) {
    fail("format", `results/${file}: "tests" fehlt`);
    continue;
  }
  for (const test of result.tests) {
    const entry = known.get(test?.id);
    if (!entry) {
      fail("unbekannt", `results/${file}: ID nicht im Inventar: "${test?.id}"`);
      continue;
    }
    if (entry.datei !== result.datei) fail("format", `results/${file}: ${test.id} gehört zu ${entry.datei}`);
    seen.set(test.id, (seen.get(test.id) ?? 0) + 1);
    if (seen.get(test.id) === 1) rated.push(test);
    if (seen.get(test.id) === 2) fail("doppelt", `${test.id} ist mehrfach bewertet`);
    checkTest(test);
  }
  if (inventory.tests.filter((test) => test.datei === result.datei).every((test) => seen.has(test.id))) {
    checkAssertionsListed(result.datei, result.tests);
  }
}

// --- Vollständigkeit ---
const perFile = new Map();
for (const test of inventory.tests) {
  const entry = perFile.get(test.datei) ?? { total: 0, missing: [] };
  entry.total += 1;
  if (!seen.has(test.id)) entry.missing.push(test.id);
  perFile.set(test.datei, entry);
}
const openFiles = [...perFile].filter(([, entry]) => entry.missing.length > 0);
const missing = inventory.tests.length - seen.size;

console.log(`Basis-Commit: ${base}`);
console.log(`Bewertet: ${seen.size} von ${inventory.tests.length} Tests`);
console.log(`Vollständige Dateien: ${perFile.size - openFiles.length} von ${perFile.size}`);
const countBy = (values, tests, field) =>
  values.map((value) => `${value} ${tests.filter((test) => test[field] === value).length}`).join(" · ");
const improve = rated.filter((test) => test.urteil === "verbessern");
console.log(`Urteile: ${countBy(URTEIL, rated, "urteil")}`);
console.log(`Priorität bei "verbessern": ${countBy(PRIORITAET, improve, "prioritaet")}`);
console.log(`Tests mit Lücken: ${rated.filter((test) => list(test.luecken).length > 0).length}`);
if (openFiles.length > 0) {
  console.log(`\nFehlende Dateien (${openFiles.length}):`);
  for (const [file, { total, missing: ids }] of openFiles) {
    console.log(`  ${file} (${ids.length} von ${total} fehlen)`);
    // Bei angefangenen Dateien die einzelnen Tests nennen
    if (ids.length < total) for (const id of ids) console.log(`    - ${id}`);
  }
}
if (missing > 0) fail("fehlt", `${missing} Tests sind nicht bewertet`);

if (errors.length > 0) {
  console.log(`\nFehler (${errors.length}):`);
  for (const error of errors) console.log(`  ${error}`);
  console.log("\nFEHLGESCHLAGEN");
  process.exitCode = 1;
} else {
  console.log("\nOK");
}
