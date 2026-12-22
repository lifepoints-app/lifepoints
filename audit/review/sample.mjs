// Zieht die Stichprobe für die Gegenprüfung reproduzierbar (fester Startwert): node audit/review/sample.mjs
// Schreibt audit/review/sample.json. Enthält die bisherigen Urteile, darf den Subagents also nicht gezeigt werden.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RESULTS = path.join(HERE, "../results");
const SEED = 20261222;
const BATCH = 5;

// mulberry32
let state = SEED;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const shuffle = (items) => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const tests = readdirSync(RESULTS, { recursive: true })
  .filter((file) => file.endsWith(".json"))
  .sort()
  .flatMap((file) => JSON.parse(readFileSync(path.join(RESULTS, file), "utf8")).tests);

const isDesignDoc = (test) => test.id.includes("/designDocCoverage.test.js::");
const draw = (count, matches, maxDesignDoc = Infinity) => {
  const picked = [];
  for (const test of shuffle(tests.filter(matches))) {
    if (picked.length === count) break;
    if (isDesignDoc(test) && picked.filter(isDesignDoc).length >= maxDesignDoc) continue;
    picked.push(test);
  }
  return picked;
};

const sample = [
  ...draw(15, (test) => test.urteil === "behalten"),
  ...draw(10, (test) => test.urteil === "verbessern" && test.prioritaet === "hoch"),
  ...draw(5, (test) => test.urteil === "verbessern" && test.prioritaet === "mittel"),
  ...draw(10, (test) => test.urteil === "löschen", 2)
];
// Gemischt in Gruppen, damit die Reihenfolge das bisherige Urteil nicht verrät
const entries = shuffle(sample).map((test, index) => ({
  nr: index + 1,
  gruppe: Math.floor(index / BATCH) + 1,
  id: test.id,
  bisher: { urteil: test.urteil, prioritaet: test.prioritaet, loeschgrund: test.loeschgrund }
}));
writeFileSync(path.join(HERE, "sample.json"), `${JSON.stringify({ startwert: SEED, tests: entries }, null, 2)}\n`);
console.log(`${entries.length} Tests gezogen`);
