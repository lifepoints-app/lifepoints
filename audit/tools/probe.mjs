// Führt Probe-Änderungen in einer isolierten Repo-Kopie aus (nur Frontend/Jest), Aufruf siehe audit/SETUP.md:
//   node audit/tools/probe.mjs <Kopie> <spec.json> <ausgabe.json>
// spec: { "testdatei": "frontend/…", "proben": [{ "name", "datei", "vorher", "nachher" }] }
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(TOOLS, "../..");
const [copyArg, specArg, outArg] = process.argv.slice(2);
if (!copyArg || !specArg || !outArg) throw new Error("Aufruf: probe.mjs <Kopie> <spec.json> <ausgabe.json>");
const copy = realpathSync(copyArg);
const out = path.resolve(outArg);
if (copy === realpathSync(REPO)) throw new Error("Proben nur in einer isolierten Kopie, nicht im Repo selbst");

const spec = JSON.parse(readFileSync(specArg, "utf8"));
if (!spec.testdatei.startsWith("frontend/")) throw new Error("probe.mjs kann nur Frontend-Tests (Jest)");
const tmp = `${out}.tmp`;

const run = () => {
  rmSync(tmp, { force: true });
  const testFile = spec.testdatei.replace(/^frontend\//, "");
  const jest = spawnSync(
    "npx",
    ["jest", "--ci", `--reporters=${path.join(TOOLS, "reporter.cjs")}`, "--runTestsByPath", testFile],
    { cwd: path.join(copy, "frontend"), encoding: "utf8", env: { ...process.env, PROBE_OUT: tmp } }
  );
  if (!existsSync(tmp)) return { suite: `kein Report: ${jest.stderr.slice(-800)}`, tests: [] };
  const report = JSON.parse(readFileSync(tmp, "utf8"));
  rmSync(tmp);
  return report;
};

const results = [{ name: "BASIS", ...run() }];
for (const probe of spec.proben) {
  const file = path.join(copy, probe.datei);
  const original = readFileSync(file, "utf8");
  const count = original.split(probe.vorher).length - 1;
  if (count !== 1) {
    results.push({ ...probe, suite: `"vorher" kommt ${count}x vor, nicht ausgeführt`, tests: [] });
    continue;
  }
  try {
    writeFileSync(file, original.replace(probe.vorher, () => probe.nachher));
    results.push({ ...probe, ...run() });
  } finally {
    writeFileSync(file, original); // Probe sofort zurücknehmen
  }
}
results.push({ name: "BASIS danach", ...run() });
writeFileSync(out, JSON.stringify(results, null, 2));

for (const { name, suite, tests } of results) {
  const failed = tests.filter((test) => test.status !== "passed");
  console.log(`## ${name}: ${suite ?? (failed.length > 0 ? "ROT" : "alle grün")}`);
  for (const test of failed) {
    console.log(`  ROT ${test.titel}\n      Zeile ${test.zeile}\n      ${test.fehler.join(" | ").replace(/\n+/g, " / ").slice(0, 300)}`);
  }
}
