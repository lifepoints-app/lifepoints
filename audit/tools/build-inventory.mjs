// Erzeugt audit/inventory.json aus den JSON-Reports von Jest und Vitest (Aufruf: audit/SETUP.md):
//   node audit/tools/build-inventory.mjs <jest.json> <vitest-unit.json> <vitest-integration.json> <Basis-Commit>
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const [jest, unit, integration, basisCommit] = process.argv.slice(2);
if (!basisCommit) throw new Error("Aufruf: build-inventory.mjs <jest> <unit> <integration> <Basis-Commit>");

const reports = [
  [jest, "frontend"],
  [unit, "backend-unit"],
  [integration, "backend-integration"]
];
const tests = [];
const count = new Map();
for (const [file, projekt] of reports) {
  const report = JSON.parse(readFileSync(file, "utf8"));
  for (const suite of [...report.testResults].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const datei = path.relative(ROOT, suite.name).split(path.sep).join("/");
    for (const test of suite.assertionResults) {
      const id = `${datei}::${[...test.ancestorTitles, test.title].join(" > ")}`;
      const n = (count.get(id) ?? 0) + 1;
      count.set(id, n);
      tests.push({
        id: n === 1 ? id : `${id} #${n}`,
        projekt,
        datei,
        gruppen: test.ancestorTitles,
        titel: test.title,
        statusBasis: test.status
      });
    }
  }
}
const inventory = { basisCommit, basisBranch: "origin/develop", anzahl: tests.length, tests };
writeFileSync(path.join(ROOT, "audit/inventory.json"), JSON.stringify(inventory, null, 2) + "\n");
console.log(`${tests.length} Tests`);
