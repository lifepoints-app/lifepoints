# Rubrik für das Test-Audit

Bewertet wird jeder Eintrag aus `audit/inventory.json` genau einmal. Pro Testdatei gibt es eine Ergebnisdatei
`audit/results/<Pfad der Testdatei>.json`, z. B. `audit/results/frontend/src/utils/taskHelpers.test.js.json`.
`node audit/check.mjs` prüft Vollständigkeit und Regeln. Einrichtung und Proben-Werkzeug: `audit/SETUP.md`.

**IDs:** `<Datei>::<Gruppe> > <Titel>`. Kommt derselbe Name mehrfach vor (z. B. `it.each` ohne Platzhalter), bekommt
der zweite Fall ` #2`, der dritte ` #3`, in der Reihenfolge des Reports. IDs immer aus dem Inventar kopieren.

## Format

```json
{
  "datei": "frontend/src/utils/beispiel.test.js",
  "tests": [
    {
      "id": "<ID aus inventory.json>",
      "verhalten": "Ein Satz: welches Verhalten sichert der Test ab?",
      "erwarteterWert": { "herkunft": "anforderung", "quelle": "MVP-SCOPE.md, Tabelle DRIN, Zeile Tasks › Today" },
      "assertionen": ["expect(berechne(mockSteps)).toBe(50)"],
      "loestEventAus": false,
      "beweise": [
        {
          "art": "assertion",
          "ziel": "expect(berechne(mockSteps)).toBe(50)",
          "datei": "frontend/src/utils/beispiel.js",
          "vorher": "exakter Text aus dem Basis-Commit",
          "nachher": "exakter Text der Probe",
          "ergebnis": "rot",
          "anAssertion": true,
          "fehlermeldung": "Zeile 14: … Expected: 50 / Received: 51"
        },
        {
          "art": "naheliegender-fehler",
          "ziel": "Zählt offene statt erledigte Schritte",
          "datei": "frontend/src/utils/beispiel.js",
          "vorher": "…",
          "nachher": "…",
          "ergebnis": "gruen"
        }
      ],
      "nurMocks": false,
      "duplikate": [],
      "urteil": "verbessern",
      "begruendung": "Warum dieses Urteil?"
    }
  ]
}
```

## Pflichtfelder

| Feld | Bedeutung |
|---|---|
| `verhalten` | Abgesichertes Verhalten in einem Satz, aus den Assertions abgeleitet, nicht nur aus dem Titel. |
| `erwarteterWert.herkunft` | `anforderung` (dann ist `quelle` Pflicht: Dokument und Stelle) · `offensichtlich` (fachlich offensichtlich) · `code` (nur vom Code übernommen) · `nicht-feststellbar` |
| `erwarteterWert.geprueft` | Pflicht bei `code`: Vor diesem Urteil diese Dateien nach einer Anforderung durchsuchen und alle auflisten: `frontend/DESIGN.md`, `MVP-SCOPE.md`, `CLAUDE.md`, `frontend/CLAUDE.md`, `backend/CLAUDE.md`. |
| `assertionen` | Jede Assertion des Tests, wörtlich aus der Testdatei (Leerraum egal, Anfang genügt bei langen Assertions). Auch Assertions aus Hilfsfunktionen. |
| `loestEventAus` | `true`, wenn der Test `fireEvent` oder `userEvent` auslöst, auch über Hilfsfunktionen. Pflicht, sobald die Testdatei eines davon enthält. |
| `beweise` | Proben, siehe unten. |
| `nurMocks` | `true`, wenn die Assertions nur Verhalten von Mocks prüfen und kein Produktivcode das Ergebnis beeinflusst. |
| `duplikate` | IDs möglicher Duplikate in derselben Datei oder in anderen Tests desselben Moduls; leeres Array, wenn gesucht und nichts gefunden. |
| `urteil` | `behalten` · `verbessern` · `löschen` · `unklar` |
| `loeschgrund` | Pflicht bei `löschen`, sonst weglassen: `toter-code` · `duplikat` (dann ID in `duplikate`) · `kein-sinnvolles-verhalten` |
| `begruendung` | Begründung des Urteils, immer Pflicht. |

## Beweis

1. Nur Produktivcode ändern, nie den Test. Proben laufen nur in isolierten Kopien, nie im Repo selbst
   (`audit/SETUP.md`). Jede Probe sofort zurücknehmen, vor der nächsten.
2. Die Änderung verletzt genau das abgesicherte Verhalten und sonst möglichst nichts.
3. `ergebnis` ist `rot`, `gruen` oder `nicht-moeglich`. Es zählt nur der bewertete Test, nicht die übrigen der Datei.
4. `rot` braucht die echte `fehlermeldung` und `anAssertion`. `true` nur, wenn der Test an seiner Assertion scheitert.
   Absturz, Syntax- und Importfehler sind `false` und kein Beweis. Ein `getBy…`, das das geprüfte Element nicht findet,
   zählt als Assertion, wenn genau dessen Vorhandensein das abgesicherte Verhalten ist.
5. Jede Probe hat eine `art` und ein `ziel`:
   - `assertion`: mindestens eine pro Eintrag in `assertionen`, `ziel` ist dieser Eintrag. Die Probe muss genau dort
     scheitern; die gescheiterte Zeile steht am Anfang der `fehlermeldung`.
   - `naheliegender-fehler`: mindestens eine pro Test. Ein realistischer Fehler, den der Test laut Name finden müsste,
     aber übersehen könnte. `ziel` beschreibt ihn. Gezielt nach einer Lücke suchen, nicht nach einer Probe, die sicher rot wird.
   - `handler-weitergabe`: Pflicht bei `loestEventAus: true`. Die Weitergabe des Handlers an das native Element
     unterbrechen (z. B. `onPress={undefined}` am `Pressable`; ein leerer Handler `() => {}` genügt nicht).
     `ziel` nennt Handler und Element. Bleibt der Test grün: `verbessern`. Hintergrund: `fireEvent` findet den Handler
     sonst ersatzweise in den Props der umgebenden Komponente.
6. Guard-Tests, die Quellcode scannen: einen passenden Regelverstoß in eine gescannte Datei einbauen.
7. `nicht-moeglich` braucht `begruendung` im Beweis; `datei`, `vorher` und `nachher` dürfen dann fehlen, `art` und `ziel` nicht.
8. `vorher` steht wörtlich im Basis-Commit der Datei.

## Urteil

| Urteil | Wann |
|---|---|
| `behalten` | Sinnvolles Verhalten, Beweis rot. Alle Proben sind rot an der Assertion. |
| `verbessern` | Sinnvolles Verhalten, aber der Test bleibt bei mindestens einer Probe grün oder prüft zu ungenau. |
| `löschen` | Toter Code (kein Aufrufer im Produktivcode), vollständiges Duplikat (ID in `duplikate`) oder kein sinnvolles Verhalten. Grund in `loeschgrund`. Geht grünen Proben vor. |
| `unklar` | Erwartetes Verhalten nicht belegbar oder Beweis nicht möglich. |

„Sinnvoll“ heißt: Es betrifft Verhalten, das die App oder das Backend heute nutzt. Vor dem Urteil nach Aufrufern im
Produktivcode suchen.
