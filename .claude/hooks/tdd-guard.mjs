#!/usr/bin/env node
// TDD-Wächter für den Ablauf in .claude/skills/tdd/SKILL.md.
//
// Zustand steht in der Git-History als Commit-Trailer (überlebt neue Sessions und Container):
//   TDD-Freeze: <feature>    Tests sind eingefroren (Schritt 4)
//   TDD-Unfreeze: <grund>    Vom User angewiesene Teständerung beginnt (danach neuer TDD-Freeze)
//   TDD-Done: <feature>      User hat Schritt 7 abgenommen, Freeze endet
//
// Ein Verstoß ist eine eingefrorene Datei, die während eines Freezes geändert wurde und am Ende des
// Freezes (bzw. jetzt im Arbeitsverzeichnis) anders aussieht als im Freeze-Commit. Wer eine Änderung
// mit `git checkout <freeze-sha> -- <datei>` zurücknimmt, behebt den Verstoß damit.
// Marker-Commits und Merge-Commits werden genauso geprüft wie alle anderen: Ein Marker beendet den
// Freeze erst nach seinem eigenen Commit. Bei einem Merge der Basis (develop) zählen nur Dateien, die
// sich von jedem Parent unterscheiden. Zurücknehmen behebt einen Verstoß nur, solange der Freeze offen
// ist: Nach TDD-Done oder TDD-Unfreeze bleibt er in der History stehen. Nur ein TDD-Freeze direkt nach TDD-Unfreeze (oder ohne
// aktiven Freeze) darf eingefrorene Dateien ändern.
//
// Modi:
//   pre-edit      PreToolUse-Hook (Edit/Write/...): blockiert Änderungen an eingefrorenen Dateien
//   stop          Stop-Hook: blockiert das Beenden, wenn eingefrorene Dateien geändert wurden (auch per Bash)
//   subagent-stop SubagentStop-Hook: warnt nur (der Stop-Hook der Haupt-Session blockiert)
//   report        Für Schritt 6/7 und CI: zeigt Freeze-Stand, Verstöße und Produktions-Diff (Exit 1 bei Verstoß)
//                 Optionen: --base <ref> (Standard: merge-base mit origin/develop bzw. develop)
//                           --require-done (CI): Exit 1 auch, wenn ein Freeze ohne TDD-Done offen ist
//
// Ohne TDD-Freeze auf dem Branch tut der Wächter nichts: TDD ist optional (nur über /tdd).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// Eingefroren: Tests und alles, womit sich ein Test grün machen ließe, ohne ihn selbst zu ändern.
// Einzige vollständige Liste: SKILL.md und .claude/rules/tdd-workflow.md verweisen hierher.
// Zu jedem Muster die Pathspecs, die es im Produktions-Diff des Reports ausblenden.
const PROTECTED_RULES = [
  [/\.test\.[cm]?[jt]sx?$/, [":(exclude,glob)**/*.test.*"]], // *.test.js(x), *.test.ts, *.int.test.ts
  [/(^|\/)__tests__\//, [":(exclude,glob)**/__tests__/**"]],
  [/(^|\/)__mocks__\//, [":(exclude,glob)**/__mocks__/**"]],
  [/(^|\/)__snapshots__\//, [":(exclude,glob)**/__snapshots__/**"]],
  [/\.snap$/, [":(exclude,glob)**/*.snap"]],
  [/^backend\/src\/test\//, [":(exclude)backend/src/test"]], // Test-Helfer, globalSetup
  [/^frontend\/src\/test\//, [":(exclude)frontend/src/test"]], // Test-Helfer
  [
    /^frontend\/jest\.(config|setup|globalSetup)\.js$/,
    [":(exclude)frontend/jest.config.js", ":(exclude)frontend/jest.setup.js", ":(exclude)frontend/jest.globalSetup.js"]
  ],
  [/^backend\/vitest\.config\.ts$/, [":(exclude)backend/vitest.config.ts"]],
  // Der Wächter selbst (settings.local.json würde ihn per Override abschalten, ist aber git-ignoriert)
  [/^\.claude\/hooks\//, [":(exclude).claude/hooks"]],
  [/^\.claude\/settings(\.local)?\.json$/, [":(exclude).claude/settings.json"]],
  [/^\.claude\/skills\/tdd\//, [":(exclude).claude/skills/tdd"]],
  [/^\.claude\/rules\/tdd-workflow\.md$/, [":(exclude).claude/rules/tdd-workflow.md"]],
  [/^\.github\/workflows\/tdd-guard\.yml$/, [":(exclude).github/workflows/tdd-guard.yml"]]
];
const PROTECTED = PROTECTED_RULES.map(([re]) => re);
// Für den Diff des Produktionscodes: geschützte Dateien und übrige Konfiguration ausblenden
const PROTECTED_PATHSPECS = [...PROTECTED_RULES.flatMap(([, specs]) => specs), ":(exclude).claude", ":(exclude).github"];

// Nicht eingefroren, aber in Schritt 6/7 genau ansehen (können Testläufe beeinflussen)
const WATCHED = [/(^|\/)package\.json$/, /(^|\/)(babel|metro)\.config\.js$/, /(^|\/)[jt]sconfig(\.[\w-]+)?\.json$/];

const MARKER = /^TDD-(Freeze|Unfreeze|Done):[ \t]*(.*)$/gm;

const isProtected = (file) => PROTECTED.some((re) => re.test(file));
const isWatched = (file) => WATCHED.some((re) => re.test(file));

// Fehler, die der Wächter selbst meldet (z. B. Basis nicht auflösbar)
const guardError = (message) => Object.assign(new Error(message), { guard: true });

const findRoot = () => {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: process.env.CLAUDE_PROJECT_DIR || process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    return realpathSync(top);
  } catch {
    return null;
  }
};

const root = findRoot();
// core.quotePath=false: Pfade mit Umlauten kommen roh statt als Oktal-Escapes
const git = (...args) =>
  execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024
  });
// Ohne trim: Porcelain-Ausgaben beginnen mit einer Leerspalte, die zum Format gehört
const tryGitRaw = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};
const tryGit = (...args) => tryGitRaw(...args)?.trim() ?? null;
const lines = (out) => (out ?? "").split("\n").filter(Boolean);

const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
};

// Nur Commits dieses Branches betrachten, damit alte Freezes aus develop nicht weiterwirken.
// strict (report/CI): ohne auflösbare Basis abbrechen statt still zu bestehen.
const resolveBase = (strict) => {
  const explicit = argValue("--base") || process.env.TDD_BASE;
  if (explicit) {
    const base = tryGit("merge-base", "HEAD", explicit);
    if (!base) throw guardError(`Basis „${explicit}“ nicht gefunden (fehlt ein git fetch?).`);
    return base;
  }
  for (const ref of ["origin/develop", "develop"]) {
    const base = tryGit("merge-base", "HEAD", ref);
    if (base) return base;
  }
  if (strict) throw guardError("Weder origin/develop noch develop gefunden. Basis mit --base <ref> angeben.");
  return null; // Hooks: lieber zu viel als zu wenig schützen (letzte 500 Commits)
};

// Merge der Basis (z. B. develop oder „Update branch“ auf GitHub): Alle weiteren Parents sind in der
// Basis enthalten, ihre Änderungen sind also schon dort geprüft. Dann zählen nur Dateien, die sich von
// jedem Parent unterscheiden (Konfliktlösungen, eigene Änderungen im Merge).
const isBaseMerge = (parents, base) =>
  Boolean(base) &&
  parents.length > 1 &&
  parents.slice(1).every((parent) => tryGit("merge-base", "--is-ancestor", parent, base) !== null);

const baseMergeFiles = (sha) =>
  lines(git("diff-tree", "-r", "-c", "--name-only", "--no-commit-id", "--no-renames", sha)).map((f) => f.trim());

// Nur die erste Elternlinie, Merges als Diff gegen den ersten Parent: So zählen auch Konfliktlösungen
// und hineingemergte Seitenbranches als Änderung dieses Branches. Ausnahme: Merges der Basis (isBaseMerge).
const readCommits = (base) => {
  const range = base ? [`${base}..HEAD`] : ["--max-count=500", "HEAD"];
  // --no-renames: ein in Produktionscode umbenannter Test zählt als gelöschter Test
  const out = git(
    "log",
    "--reverse",
    "--first-parent",
    "--diff-merges=first-parent",
    "--no-renames",
    "--format=%x1e%H%x1f%P%x1f%s%x1f%B%x1f",
    "--name-only",
    ...range
  );
  return out
    .split("\x1e")
    .filter((chunk) => chunk.trim())
    .map((chunk) => {
      const [sha, parentList, subject, body, names = ""] = chunk.split("\x1f");
      const parents = parentList.split(" ").filter(Boolean);
      const markers = [...body.matchAll(MARKER)].map((m) => ({ type: m[1], text: m[2].trim() }));
      const files = isBaseMerge(parents, base) ? baseMergeFiles(sha) : lines(names).map((f) => f.trim());
      return { sha, subject, markers, files };
    });
};

// Geänderte und neue Dateien im Arbeitsverzeichnis (-z: Pfade roh, ohne Anführungszeichen)
const workingTreeChanges = () => {
  const entries = (tryGitRaw("status", "--porcelain=v1", "-z", "-uall", "--no-renames") ?? "").split("\0");
  return entries.filter(Boolean).map((entry) => ({ file: entry.slice(3), untracked: entry.startsWith("??") }));
};

const short = (sha) => sha.slice(0, 8);
const describeCommit = (commit) => `Commit ${short(commit.sha)} „${commit.subject}“`;

// Welche Kandidaten unterscheiden sich zwischen Freeze-Commit und Ende (Commit oder Arbeitsverzeichnis)?
const changedSince = (freezeSha, endSha, candidates) => {
  if (candidates.length === 0) return new Set();
  const range = endSha ? [freezeSha, endSha] : [freezeSha];
  return new Set(lines(git("--literal-pathspecs", "diff", "--name-only", "--no-renames", ...range, "--", ...candidates)));
};

// Commits der Reihe nach in Freeze-Abschnitte teilen und je Abschnitt den Netto-Stand prüfen
const analyze = (strict = false) => {
  const base = resolveBase(strict);
  const commits = readCommits(base);
  const closed = [];
  let freeze = null;
  const touch = (segment, file, where) => {
    if (!segment.touched.has(file)) segment.touched.set(file, []);
    segment.touched.get(file).push(where);
  };
  for (const commit of commits) {
    // Zuerst die Dateien: Auch Marker-Commits ändern im laufenden Freeze nichts ungeprüft
    if (freeze) for (const file of commit.files.filter(isProtected)) touch(freeze, file, describeCommit(commit));
    for (const marker of commit.markers) {
      if (freeze) closed.push({ ...freeze, end: commit });
      freeze = marker.type === "Freeze" ? { sha: commit.sha, feature: marker.text, touched: new Map() } : null;
    }
  }

  const violations = [];
  const collect = (segment, changed, extra = "") => {
    for (const [file, where] of segment.touched) {
      if (changed.has(file)) violations.push({ file, where: [...new Set(where)].join(", ") + extra });
    }
  };
  for (const segment of closed) {
    const changed = changedSince(segment.sha, segment.end.sha, [...segment.touched.keys()]);
    collect(segment, changed, `; Freeze ${short(segment.sha)} beendet durch ${short(segment.end.sha)}`);
  }
  if (freeze) {
    const untracked = new Set();
    for (const { file, untracked: isNew } of workingTreeChanges().filter(({ file }) => isProtected(file))) {
      touch(freeze, file, "nicht committet");
      if (isNew) untracked.add(file);
    }
    const changed = changedSince(freeze.sha, null, [...freeze.touched.keys()]);
    for (const file of untracked) changed.add(file);
    collect(freeze, changed);
  }
  return { base, commits, freeze, violations };
};

const readStdin = () => {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
};

const formatViolations = (violations) => violations.map((v) => `  - ${v.file} (${v.where})`).join("\n");

const HOW_TO_FIX =
  "Eingefrorene Dateien dürfen nur auf ausdrückliche Anweisung des Users geändert werden " +
  "(Skill tdd: „Eingefrorener Test ist falsch“). Änderung zurücknehmen, z. B. " +
  "`git checkout <freeze-sha> -- <datei>` und committen, und nur Produktionscode anpassen. " +
  "Kein TDD-Done und kein TDD-Unfreeze committen, solange ein Verstoß offen ist: Danach lässt er sich nicht mehr beheben. " +
  "Ist ein Test wirklich falsch: stoppen, begründen und auf die Anweisung des Users warten.";

// Pfad ohne Symlinks; bei neuen Dateien über den nächsten existierenden Ordner
const realPath = (p) => {
  const rest = [];
  let dir = p;
  while (!existsSync(dir)) {
    rest.unshift(path.basename(dir));
    const parent = path.dirname(dir);
    if (parent === dir) return p;
    dir = parent;
  }
  return path.join(realpathSync(dir), ...rest);
};

// Benutzerweite Einstellungen können Hooks ebenfalls abschalten
const USER_SETTINGS = ["settings.json", "settings.local.json"].map((name) =>
  realPath(path.join(os.homedir(), ".claude", name))
);

const preEdit = () => {
  const input = readStdin();
  const target = input.tool_input?.file_path || input.tool_input?.notebook_path;
  if (!target) return 0;
  const absolute = realPath(path.resolve(input.cwd || root, target));
  const relative = path.relative(root, absolute).split(path.sep).join("/");
  const inRepo = !relative.startsWith("..") && !path.isAbsolute(relative);
  const file = inRepo ? relative : absolute;
  if (inRepo ? !isProtected(relative) : !USER_SETTINGS.includes(absolute)) return 0;
  const { freeze } = analyze();
  if (!freeze) return 0;
  process.stderr.write(
    `TDD-Freeze aktiv seit ${short(freeze.sha)} (${freeze.feature}): ${file} ist eingefroren.\n${HOW_TO_FIX}\n`
  );
  return 2;
};

const violationMessage = (violations) =>
  `TDD-Freeze verletzt, eingefrorene Dateien geändert:\n${formatViolations(violations)}\n${HOW_TO_FIX}`;

const stop = () => {
  const input = readStdin();
  const { violations } = analyze();
  if (violations.length === 0) return 0;
  const message = violationMessage(violations);
  if (input.stop_hook_active) {
    // Nicht endlos blockieren: dem User sichtbar warnen
    process.stdout.write(JSON.stringify({ systemMessage: `⚠️ ${message}` }));
    return 0;
  }
  process.stderr.write(`${message}\n`);
  return 2;
};

// Subagents nicht für Verstöße blockieren, die sie nicht verursacht haben; die Haupt-Session blockiert
const subagentStop = () => {
  readStdin();
  const { violations } = analyze();
  if (violations.length > 0) process.stdout.write(JSON.stringify({ systemMessage: `⚠️ ${violationMessage(violations)}` }));
  return 0;
};

const report = () => {
  const { base, commits, freeze, violations } = analyze(true);
  const requireDone = process.argv.includes("--require-done");
  const out = [];
  out.push(`Basis: ${short(base)}`);
  const markerCommits = commits.filter((c) => c.markers.length > 0);
  out.push("", "TDD-Marker auf diesem Branch:");
  if (markerCommits.length === 0) out.push("  (keine)");
  for (const c of markerCommits) {
    for (const m of c.markers) out.push(`  ${short(c.sha)}  TDD-${m.type}: ${m.text}`);
  }
  out.push("", `Status: ${freeze ? `eingefroren seit ${short(freeze.sha)} (${freeze.feature})` : "kein aktiver Freeze"}`);

  out.push(
    "",
    violations.length
      ? `❌ Verstöße (${violations.length}):\n${formatViolations(violations)}`
      : "✅ Keine eingefrorene Datei während eines Freezes geändert."
  );

  const lastFreeze = [...markerCommits].reverse().find((c) => c.markers.some((m) => m.type === "Freeze"));
  if (lastFreeze) {
    const watched = lines(tryGit("diff", "--name-only", lastFreeze.sha)).filter(isWatched);
    if (watched.length)
      out.push("", `⚠️ Seit dem letzten Freeze geändert, bitte ansehen:\n${watched.map((f) => `  - ${f}`).join("\n")}`);
    const stat = tryGitRaw("diff", "--stat", lastFreeze.sha, "--", ".", ...PROTECTED_PATHSPECS);
    out.push(
      "",
      `Produktionscode seit ${short(lastFreeze.sha)} (git diff ${short(lastFreeze.sha)}):`,
      stat?.trimEnd() || "  (keine Änderungen)"
    );
  }
  // Ein mit /tdd begonnenes Feature wird auch damit beendet (TDD-Done, auch bei Abbruch)
  const openFreeze = requireDone && freeze;
  if (openFreeze)
    out.push(
      "",
      `❌ TDD-Ablauf nicht abgeschlossen: Freeze ${short(freeze.sha)} (${freeze.feature}) hat kein TDD-Done. ` +
        "Ablauf mit Schritt 7 abschließen (bei Abbruch: TDD-Done mit Vermerk „abgebrochen“)."
    );
  process.stdout.write(`${out.join("\n")}\n`);
  return violations.length || openFreeze ? 1 : 0;
};

const MODES = { "pre-edit": preEdit, stop, "subagent-stop": subagentStop, report };

const main = () => {
  if (!root) return 0; // Kein Git-Repo: nichts zu bewachen
  const mode = process.argv[2] || "report";
  const run = MODES[mode];
  if (!run) {
    process.stderr.write(`Unbekannter Modus: ${mode}\n`);
    return 1;
  }
  try {
    return run();
  } catch (error) {
    const message = `TDD-Wächter: ${error.guard ? error.message : `Git-Fehler (${error.message.split("\n")[0]})`}`;
    if (mode === "report") {
      process.stderr.write(`${message}\n`);
      return 1;
    }
    process.stdout.write(JSON.stringify({ systemMessage: `⚠️ ${message}` }));
    return 0;
  }
};

process.exitCode = main();
