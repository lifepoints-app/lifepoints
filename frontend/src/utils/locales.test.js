import fs from "fs";
import { createInstance } from "i18next";
import path from "path";

import { settingsSections } from "../constants/SettingsConfig";
import { findViolations, listSourceFiles } from "../constants/sourceFiles.testUtils";

const LOCALES = path.join(__dirname, "../../public/locales");
const LANGUAGES = ["de", "en"];
const DEFAULT_NAMESPACE = "common"; // wie defaultNS in i18n.js
const read = (language, file) => JSON.parse(fs.readFileSync(path.join(LOCALES, language, file), "utf8"));
const localeFiles = fs.readdirSync(path.join(LOCALES, "en"));
const namespaces = localeFiles.map((file) => path.basename(file, ".json"));

// Jeder Text muss in beiden Sprachen vorhanden sein, sonst zeigt die App in Deutsch den englischen Key
describe("Übersetzungen", () => {
  it.each(localeFiles)("%s hat in de und en dieselben Keys", (file) => {
    expect(Object.keys(read("de", file)).sort()).toEqual(Object.keys(read("en", file)).sort());
  });

  // SettingsRow übersetzt t(setting.label): Keys aus Variablen sieht die Suche im Code unten nicht
  it.each(LANGUAGES)("alle Texte aus SettingsConfig existieren in settings.json (%s)", (language) => {
    const keys = settingsSections.flatMap(({ title, data }) => [title, ...data.map(({ label }) => label)]);
    const texts = read(language, "settings.json");
    expect(keys.filter((key) => !(key in texts))).toEqual([]);
  });
});

// Jeder im Code verwendete Key muss existieren, sonst zeigt die App den Key selbst.
// Ob ein Key existiert, entscheidet das echte i18next (Präfix "auth:…", Plural-Endungen, Trennzeichen).
//
// Grenzen: Keys aus Variablen (t(title)) und zusammengesetzte Keys (t(`tab_${name}`)) prüft der Test nicht.
// Bekommt eine Hilfsfunktion t als Parameter, ist der Namespace unbekannt: Es genügt ein Treffer in irgendeinem.

const STRING = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/;
const HOOK = /const\s*\{([^}]*)\}\s*=\s*useTranslation\(([^)]*)\)/g;

const createI18n = (resources) => {
  const i18n = createInstance();
  i18n.init({ resources, lng: "de", fallbackLng: false, defaultNS: DEFAULT_NAMESPACE, initAsync: false });
  return i18n;
};

// Strings werden mit erkannt und bleiben stehen, damit "image/*" oder "a // b" keinen Kommentar beginnt
const STRING_OR_COMMENT =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm;
const stripComments = (source) =>
  source.replace(STRING_OR_COMMENT, (_, string, lineStart) => string ?? lineStart ?? "");

// Zerlegt die Argumente eines Aufrufs ab der öffnenden Klammer: erstes Argument und der Rest
const readArguments = (source, start) => {
  let depth = 0;
  let firstEnd = null;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (`"'\``.includes(char)) {
      const literal = source.slice(i).match(STRING);
      if (literal?.index === 0) i += literal[0].length - 1;
    } else if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) {
      if (depth === 0) return { first: source.slice(start, firstEnd ?? i), rest: source.slice(firstEnd ?? i, i) };
      depth--;
    } else if (char === "," && depth === 0) firstEnd ??= i;
  }
  return { first: "", rest: "" };
};

// Feste Texte im ersten Argument, auch in t(isNew ? "A" : "B"), t(ERRORS[code] || "Fallback") und t(hasError && "A")
const literalKeys = (argument) =>
  [...argument.matchAll(new RegExp(`(?:^|[?:]|\\|\\||&&)\\s*(${STRING.source})`, "g"))]
    .map((match) => match[1])
    .filter((literal) => !(literal.startsWith("`") && literal.includes("${")))
    .map((literal) => literal.slice(1, -1).replace(/\\(.)/g, "$1"));

// Übersetzungsfunktionen der Datei mit Position, Name und Namespace.
// Bei useTranslation(["tasks", "common"]) sucht t ohne Präfix nur im ersten Namespace (nsMode "default").
const findHooks = (source) =>
  [...source.matchAll(HOOK)].flatMap(({ index, 1: names, 2: argument }) => {
    const name = names.match(/(?:^|,)\s*t\s*(?::\s*(\w+))?\s*(?=,|$)/);
    if (!name) return [];
    const namespace = argument.trim() ? argument.match(STRING)?.[0].slice(1, -1) : DEFAULT_NAMESPACE;
    return [{ index, name: name[1] ?? "t", namespace }];
  });

const findMissingKeys = (i18n, rawSource) => {
  const source = stripComments(rawSource);
  const hooks = findHooks(source);
  const hookCalls = source.match(/\buseTranslation\(/g) ?? [];
  // Unbekannte Schreibweise melden, statt ihre Keys still zu übergehen
  if (hookCalls.length !== hooks.length || hooks.some((hook) => !namespaces.includes(hook.namespace))) {
    return ["useTranslation-Aufruf nicht erkannt"];
  }

  return [...new Set(["t", ...hooks.map((hook) => hook.name)])].flatMap((name) =>
    [...source.matchAll(new RegExp(`(?<![\\w$.])${name}(?:\\?\\.)?\\(`, "g"))].flatMap((call) => {
      // Es gilt der letzte Hook davor: Eine Datei kann mehrere Komponenten mit eigenem Namespace enthalten
      const hook = hooks.findLast((candidate) => candidate.name === name && candidate.index < call.index);
      const { first, rest } = readArguments(source, call.index + call[0].length);
      const counts = /\bcount\b/.test(rest) ? [1, 2] : [undefined];

      return literalKeys(first).flatMap((key) => {
        const missing = LANGUAGES.filter(
          (lng) =>
            !(hook ? [hook.namespace] : namespaces).some((ns) =>
              counts.every((count) => i18n.exists(key, { lng, ns, count }))
            )
        );
        return missing.length ? [`${hook?.namespace ?? "?"} → "${key}" (${missing.join(", ")})`] : [];
      });
    })
  );
};

describe("verwendete Übersetzungs-Keys", () => {
  it("jeder feste Key im Code existiert in de und en", () => {
    const resources = Object.fromEntries(
      LANGUAGES.map((language) => [
        language,
        Object.fromEntries(namespaces.map((namespace) => [namespace, read(language, `${namespace}.json`)]))
      ])
    );
    const i18n = createI18n(resources);

    expect(findViolations(listSourceFiles(), (source) => findMissingKeys(i18n, source))).toEqual([]);
  });

  describe("Erkennung", () => {
    const texts = {
      common: { Save: "x" },
      post: { Share: "x" },
      auth: { Login: "x", "Wrong password.": "x" },
      home: { "{{count}} days_one": "x", "{{count}} days_other": "x", "{{count}} hours_one": "x" }
    };
    const i18n = createI18n({ de: texts, en: { ...texts, post: {} } });

    it.each([
      ["Namespace des Hooks", `const { t } = useTranslation("common"); t("Save"); t("Share");`, ["Share"]],
      ["umbenannte Funktion", `const { t: tc } = useTranslation("common"); tc("Save"); tc("Share");`, ["Share"]],
      ["t neben i18n", `const { t, i18n } = useTranslation("common"); t("Share");`, ["Share"]],
      ["Standard-Namespace", `const { t } = useTranslation(); t("Save"); t("Login");`, ["Login"]],
      [
        "Array: nur der erste zählt",
        `const { t } = useTranslation(["auth", "common"]); t("Login"); t("Save");`,
        ["Save"]
      ],
      ["Präfix", `const { t } = useTranslation("common"); t("auth:Login"); t("auth:Save");`, ["auth:Save"]],
      // i18next hält "auth:" vor einem Satz für normalen Text, nicht für einen Namespace, und zeigt es mit an
      [
        "Präfix vor einem Satz",
        `const { t } = useTranslation("common"); t("auth:Wrong password.");`,
        ["auth:Wrong password."]
      ],
      [
        "mehrere Komponenten",
        `const { t } = useTranslation("auth"); t("Login"); const { t } = useTranslation("common"); t("Login");`,
        ["Login"]
      ],
      ["mehrzeilig", `const { t } = useTranslation("common"); t(\n  "Missing",\n  { a: 1 }\n);`, ["Missing"]],
      ["Anführungszeichen", `const { t } = useTranslation("common"); t('Say "hi"');`, ['Say "hi"']],
      ["Bedingung", `const { t } = useTranslation("common"); t(a === "x" ? "Save" : "Nope");`, ["Nope"]],
      ["Fallback", `const { t } = useTranslation("common"); t(E[code] || "Nope");`, ["Nope"]],
      ["Und-Verknüpfung", `const { t } = useTranslation("common"); t(hasError && "Nope");`, ["Nope"]],
      ["optionaler Aufruf", `const { t } = useTranslation("common"); t?.("Nope");`, ["Nope"]],
      ["// in einem String", `const { t } = useTranslation("common"); x("a // b"); t("Nope");`, ["Nope"]],
      ["/* in einem String", `const { t } = useTranslation("common"); x("image/*"); t("Nope"); /* y */`, ["Nope"]],
      ["Apostroph im Kommentar", `const { t } = useTranslation(); // don't\n/* t("Nope") isn't */`, []],
      ["Apostroph im JSX-Text", `const { t } = useTranslation(); <A>Don't</A>;\n// t('Nope')`, []],
      [
        "Plural",
        `const { t } = useTranslation("home"); t("{{count}} days", { count: n }); t("{{count}} hours", { count: n });`,
        ["{{count}} hours"]
      ],
      ["t als Parameter", `const label = (t) => t("Login") + t("Nope");`, ["Nope"]],
      ["dynamische Keys", "const { t } = useTranslation(); t(title); t(`tab_${name}`); t(MAP.a);", []],
      ["Kommentare", `const { t } = useTranslation(); // t("Nope")\n/* t("Nope") */`, []],
      ["andere Funktionen", `const { t } = useTranslation(); set("Nope"); store.t("Nope");`, []]
    ])("%s", (_, source, keys) => {
      expect(findMissingKeys(i18n, source)).toEqual(keys.map((key) => expect.stringContaining(`"${key}" (de, en)`)));
    });

    it("nennt nur die Sprache, in der der Key fehlt", () => {
      expect(findMissingKeys(i18n, `const { t } = useTranslation("post"); t("Share");`)).toEqual([
        'post → "Share" (en)'
      ]);
    });

    it.each(["const x = useTranslation();", "const { t } = useTranslation(ns);"])("meldet %s", (source) => {
      expect(findMissingKeys(i18n, source)).toEqual(["useTranslation-Aufruf nicht erkannt"]);
    });
  });
});
