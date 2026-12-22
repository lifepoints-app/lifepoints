// Führt Probe-Änderungen in einer isolierten Repo-Kopie aus, Aufruf siehe audit/SETUP.md:
//   node audit/tools/probe.mjs <Kopie> <spec.json> <ausgabe.json>
// spec: { "testdatei": "frontend/… oder backend/…", "proben": [{ "name", "datei", "vorher", "nachher" }] }
// Frontend läuft mit Jest, Backend mit Vitest (*.int.test.ts als Projekt "integration", braucht Postgres).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(TOOLS, "../..");
const DEFAULT_DB = "postgres://lifepoints:lifepoints@localhost:5432/postgres";

const [copyArg, specArg, outArg] = process.argv.slice(2);
if (!copyArg || !specArg || !outArg) throw new Error("Aufruf: probe.mjs <Kopie> <spec.json> <ausgabe.json>");
const copy = realpathSync(copyArg);
const out = path.resolve(outArg);
if (copy === realpathSync(REPO)) throw new Error("Proben nur in einer isolierten Kopie, nicht im Repo selbst");

const spec = JSON.parse(readFileSync(specArg, "utf8"));
const project = spec.testdatei.split("/")[0];
if (!["frontend", "backend"].includes(project)) throw new Error("testdatei muss mit frontend/ oder backend/ beginnen");
const testFile = spec.testdatei.slice(project.length + 1);
const testPath = path.join(copy, spec.testdatei);
const integration = project === "backend" && testFile.endsWith(".int.test.ts");
const tmp = `${out}.tmp`;

// Integrationstests legen die Datenbank lifepoints_test neu an: nie zwei Läufe gleichzeitig auf demselben Server
const env = { ...process.env, PROBE_OUT: tmp };
if (integration) {
  env.TEST_DATABASE_URL ??= DEFAULT_DB;
  const { hostname, port } = new URL(env.TEST_DATABASE_URL);
  const lock = path.join(tmpdir(), `lifepoints-probe-${hostname}-${port || 5432}.lock`);
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  if (existsSync(lock) && !alive(Number(readFileSync(lock, "utf8")))) rmSync(lock); // Rest eines abgebrochenen Laufs
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    throw new Error(`Auf diesem Postgres laufen schon Integrations-Proben (${lock})`);
  }
  process.on("exit", () => rmSync(lock, { force: true }));
}

const clean = (message) => message.replace(/\x1b\[[\d;]*m/g, "");

// Vitest-Report in dieselbe Form bringen, die reporter.cjs für Jest schreibt
const fromVitest = (report, stderr) => {
  const source = readFileSync(testPath, "utf8").split("\n");
  const suite = report.testResults.find((result) => result.name === testPath);
  // z. B. Postgres nicht erreichbar: globalSetup scheitert, bevor eine Testdatei läuft
  if (!suite) return { suite: `Testdatei nicht gelaufen: ${clean(stderr).trim().slice(0, 800)}`, tests: [] };
  const tests = suite.assertionResults.map((test) => {
    const messages = (test.failureMessages ?? []).map(clean);
    const frame = messages[0]?.split("\n").find((line) => line.includes(testPath));
    const line = frame?.match(/:(\d+):\d+\)?$/)?.[1];
    return {
      titel: [...test.ancestorTitles, test.title].join(" "),
      status: test.status,
      fehler: messages.map((message) => message.split("\n    at ")[0].slice(0, 600)),
      zeile: line ? `${line}: ${source[line - 1].trim()}` : null
    };
  });
  return { suite: tests.length > 0 ? null : clean(suite.message || "keine Tests").slice(0, 800), tests };
};

const run = () => {
  rmSync(tmp, { force: true });
  const args =
    project === "frontend"
      ? ["jest", "--ci", `--reporters=${path.join(TOOLS, "reporter.cjs")}`, "--runTestsByPath", testFile]
      : [
          ...["vitest", "run", "--project", integration ? "integration" : "unit"],
          ...["--reporter=json", `--outputFile=${tmp}`, testFile]
        ];
  const result = spawnSync("npx", args, { cwd: path.join(copy, project), encoding: "utf8", env });
  if (!existsSync(tmp)) return { suite: `kein Report: ${clean(result.stderr).slice(-800)}`, tests: [] };
  const report = JSON.parse(readFileSync(tmp, "utf8"));
  rmSync(tmp);
  return project === "frontend" ? report : fromVitest(report, result.stderr);
};

const results = [];
const failed = ({ tests }) => tests.filter((test) => test.status === "failed");
// Weder grün noch rot, z. B. weil beforeAll scheitert: kein Beweis
const notRun = ({ tests }) => tests.filter((test) => !["passed", "failed"].includes(test.status));
// Nur ein Hinweis: Ob der Test an der richtigen Assertion scheitert, zeigt die Zeile
const looksLikeCrash = (test) => !/^(AssertionError|Error: expect\(|Error: Unable to find|Error: Found multiple)/.test(test.fehler[0]);
const allGreen = (result) => !result.suite && failed(result).length === 0 && notRun(result).length === 0;
const add = (result) => {
  results.push(result);
  const state = result.suite ?? (allGreen(result) ? "alle grün" : `${failed(result).length} rot`);
  console.log(`## ${result.name}: ${state}`);
  for (const test of failed(result)) {
    console.log(`  ROT${looksLikeCrash(test) ? " (ABSTURZ, kein Beweis?)" : ""} ${test.titel}\n      Zeile ${test.zeile}`);
    console.log(`      ${test.fehler.join(" | ").replace(/\n+/g, " / ").slice(0, 300)}`);
  }
  if (notRun(result).length > 0) console.log(`  NICHT GELAUFEN: ${notRun(result).length} Tests`);
  return result;
};

if (!allGreen(add({ name: "BASIS", ...run() }))) {
  console.log("Abbruch: Schon ohne Probe ist nicht alles grün.");
  process.exitCode = 1;
} else {
  for (const probe of spec.proben) {
    const file = path.join(copy, probe.datei);
    const original = readFileSync(file, "utf8");
    const count = original.split(probe.vorher).length - 1;
    if (count !== 1) {
      add({ ...probe, suite: `"vorher" kommt ${count}x vor, nicht ausgeführt`, tests: [] });
      process.exitCode = 1;
      continue;
    }
    try {
      writeFileSync(file, original.replace(probe.vorher, () => probe.nachher));
      add({ ...probe, ...run() });
    } finally {
      writeFileSync(file, original); // Probe sofort zurücknehmen
    }
  }
  if (!allGreen(add({ name: "BASIS danach", ...run() }))) process.exitCode = 1;
}
writeFileSync(out, JSON.stringify(results, null, 2));
