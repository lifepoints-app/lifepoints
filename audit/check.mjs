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

const errors = [];
const fail = (rule, text) => errors.push(`[${rule}] ${text}`);
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
const empty = (value) => typeof value !== "string" || value.trim() === "";
const list = (value) => (Array.isArray(value) ? value : []);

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

const checkProof = (id, proof, index) => {
  const at = `${id}: beweise[${index}]`;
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
  if (typeof test.nurMocks !== "boolean") fail("pflichtfeld", `${id}: nurMocks fehlt`);
  if (!Array.isArray(test.duplikate)) fail("pflichtfeld", `${id}: duplikate fehlt`);
  for (const other of list(test.duplikate)) {
    if (other === id || !known.has(other)) fail("duplikate", `${id}: ungültige Duplikat-ID "${other}"`);
  }
  const proofs = list(test.beweise);
  if (proofs.length === 0) fail("pflichtfeld", `${id}: beweise ist leer`);
  proofs.forEach((proof, index) => checkProof(id, proof, index));

  if (!URTEIL.includes(test.urteil)) fail("pflichtfeld", `${id}: urteil fehlt oder ist ungültig`);
  if (test.urteil === "behalten") {
    const allRed = proofs.length > 0 && proofs.every((p) => p?.ergebnis === "rot" && p.anAssertion === true);
    if (!allRed) fail("behalten", `${id}: "behalten" ohne durchgehend roten Beweis an der Assertion`);
    if (test.erwarteterWert?.herkunft === "nicht-feststellbar") {
      fail("behalten", `${id}: "behalten", obwohl die Herkunft des erwarteten Werts nicht feststellbar ist`);
    }
  }
};

const seen = new Map();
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
    if (seen.get(test.id) === 2) fail("doppelt", `${test.id} ist mehrfach bewertet`);
    checkTest(test);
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
