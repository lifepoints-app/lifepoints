# Entscheidungen zum Test-Audit

Entschieden vom User am 22.12.2026. Umgesetzt ist noch nichts. Die Fragen dazu stehen in [SUMMARY.md](SUMMARY.md), Abschnitt 5.

## Die 8 Tests mit Urteil „unklar“

| Nr. | Test | Entscheidung | Zu tun |
| --- | --- | --- | --- |
| 1 | `module-graph` „erkennt einen Zyklus“, `noNestedPressables` „erkennt eine Verschachtelung“ | Selbsttests der Detektoren bleiben. | Nichts |
| 2 | `edit-profile`: `username_taken` und `invalid_username` | Tests bleiben, die überflüssige Zeile `toHaveLength(1)` kommt weg. | Zeile in beiden Tests entfernen |
| 3 | `noHardcodedColors` „Allowlist enthält nur existierende Dateien“ | Es soll keine Ausnahmen geben. | Leere Liste `ALLOWED` und Test löschen |
| 4 | `noRemovedStyleSheetApis` „StyleSheet.absoluteFill ist ein spreadbares Objekt“ | Bleibt als Warnung bei Upgrades. | Nichts |
| 5 | `addOpacity`: „should return formated color for hex values“ und „should overwrite current opacity with new one for hex values“ | Hex wird nicht mehr unterstützt. | Hex-Zweig und beide Tests löschen |

Zu Nr. 5 gehört auch `addOpacity` „should return color on invalid color value“: Der Test wird ebenfalls gelöscht.

## Toter Code

**`Points.spend` bleibt samt Test.** Der Shop ist laut `MVP-SCOPE.md` für V1.1 geplant. Das Urteil in `audit/results/` lautet nach der Rubrik weiter „löschen / toter-code“, weil es heute keinen Aufrufer gibt. Diese Entscheidung geht vor: **nicht löschen.**

Zum übrigen toten Code in SUMMARY.md, Abschnitt 4, gibt es noch keine Entscheidung. Dort stehen nur Empfehlungen.

## Hinweis zu den Ergebnissen

In `audit/results/` stehen die 8 Tests weiter als „unklar“. Dort geändert wurden nur die vier Korrekturen aus [REVIEW.md](REVIEW.md). Bei der Reparatur gilt diese Datei.
