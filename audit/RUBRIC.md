# Rubrik für das Test-Audit

Bewertet wird jeder Eintrag aus `audit/inventory.json` genau einmal. Pro Testdatei gibt es eine Ergebnisdatei
`audit/results/<Pfad der Testdatei>.json`, z. B. `audit/results/frontend/src/utils/taskHelpers.test.js.json`.
`node audit/check.mjs` prüft Vollständigkeit und Regeln.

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
      "beweise": [
        {
          "datei": "frontend/src/utils/beispiel.js",
          "vorher": "exakter Text aus dem Basis-Commit",
          "nachher": "exakter Text der Probe",
          "ergebnis": "rot",
          "anAssertion": true,
          "fehlermeldung": "Expected: 50, Received: 51"
        }
      ],
      "nurMocks": false,
      "duplikate": [],
      "urteil": "behalten",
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
| `beweise` | Mindestens eine Probe, siehe unten. |
| `nurMocks` | `true`, wenn die Assertions nur Verhalten von Mocks prüfen und kein Produktivcode das Ergebnis beeinflusst. |
| `duplikate` | IDs möglicher Duplikate in derselben Datei oder in anderen Tests desselben Moduls; leeres Array, wenn gesucht und nichts gefunden. |
| `urteil` | `behalten` · `verbessern` · `löschen` · `unklar` |
| `begruendung` | Begründung des Urteils, immer Pflicht. |

## Beweis

1. Nur Produktivcode ändern, nie den Test. Jede Probe sofort zurücknehmen, vor der nächsten.
2. Die Änderung verletzt genau das abgesicherte Verhalten und sonst möglichst nichts.
3. `ergebnis` ist `rot`, `gruen` oder `nicht-moeglich`. Es zählt nur der bewertete Test, nicht die übrigen der Datei.
4. `rot` braucht die echte `fehlermeldung` und `anAssertion`. `true` nur, wenn der Test an seiner Assertion scheitert.
   Absturz, Syntax- und Importfehler sind `false` und kein Beweis. Ein `getBy…`, das das geprüfte Element nicht findet,
   zählt als Assertion, wenn genau dessen Vorhandensein das abgesicherte Verhalten ist.
5. Prüft ein Test mehrere Aussagen (Assertions oder Behauptungen im Titel), bekommt jede wesentliche eine eigene Probe.
6. Guard-Tests, die Quellcode scannen: einen passenden Regelverstoß in eine gescannte Datei einbauen.
7. `nicht-moeglich` braucht `begruendung` im Beweis; `datei`, `vorher` und `nachher` dürfen dann fehlen.
8. `vorher` steht wörtlich im Basis-Commit der Datei.

## Urteil

| Urteil | Wann |
|---|---|
| `behalten` | Sinnvolles Verhalten, Beweis rot. Alle Proben sind rot an der Assertion. |
| `verbessern` | Sinnvolles Verhalten, aber der Test bleibt bei mindestens einer Probe grün oder prüft zu ungenau. |
| `löschen` | Kein sinnvolles Verhalten (z. B. Produktivcode nutzt es nicht mehr) oder vollständiges Duplikat (ID in `duplikate` und `begruendung`). |
| `unklar` | Erwartetes Verhalten nicht belegbar oder Beweis nicht möglich. |

„Sinnvoll“ heißt: Es betrifft Verhalten, das die App oder das Backend heute nutzt. Vor dem Urteil nach Aufrufern im
Produktivcode suchen.
