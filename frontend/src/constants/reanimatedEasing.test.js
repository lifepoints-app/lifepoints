import { isWorkletFunction } from "react-native-reanimated";

import { Curve } from "./Motion";
import { listSourceFiles, readSource } from "./sourceFiles.testUtils";

// Reanimated (withTiming) akzeptiert nur sein eigenes Easing. Curve.standard und Curve.anticipate stammen aus
// react-native und lassen die App beim Rendern abstürzen ("The easing function is not a worklet").
// Die Jest-Mocks von Reanimated prüfen das nicht, deshalb schaut dieser Test in den Quelltext.

const IGNORED = [/^constants\/Motion\.js$/];

const reanimatedFiles = listSourceFiles({ ignore: IGNORED }).filter((file) =>
  /from "react-native-reanimated"/.test(readSource(file))
);

// Gleiche Bedingung wie in Reanimated: Easing.bezier liefert { factory }, die übrigen Kurven sind Worklets
const isReanimatedEasing = (easing) => typeof easing?.factory === "function" || isWorkletFunction(easing);

// Alle Verwendungen von Curve, die nicht nachweislich ein Reanimated-Easing sind. Erlaubt ist nur der direkte Zugriff
// Curve.<name>: über Umwege (Destrukturierung, Alias, Curve[name]) ließe sich die Kurve nicht zuordnen.
const findForbiddenCurves = (source) => {
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1")
    .replace(/import\s*\{[^}]*\}\s*from "@\/constants\/Motion";/g, (statement) =>
      /\bCurve\s+as\b/.test(statement) ? statement : ""
    );
  return [...code.matchAll(/\bCurve\b(?:\.(\w+))?/g)]
    .filter(([, name]) => !name || !isReanimatedEasing(Curve[name]))
    .map(([usage]) => usage);
};

describe("Reanimated-Animationen nutzen ein Reanimated-Easing", () => {
  it("findet Dateien mit Reanimated", () => {
    expect(reanimatedFiles.length).toBeGreaterThan(0);
  });

  it.each(reanimatedFiles)("%s nutzt kein react-native-Easing aus Curve", (file) => {
    expect(findForbiddenCurves(readSource(file))).toEqual([]);
  });
});
