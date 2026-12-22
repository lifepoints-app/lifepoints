# Gegenprüfung von 40 Tests

## Ergebnis

**36 von 40 Urteilen stimmen überein.** Zählt man Priorität und Löschgrund mit, sind es 30 von 40.
Bei den zehn Abweichungen hat nach meiner Prüfung siebenmal das Audit recht und dreimal die Gegenprüfung. Zwei Urteile im Audit sollten sich ändern (Nr. 7 und 39), bei zwei weiteren Tests nur die Priorität (Nr. 36 und 40).

| Bisheriges Urteil | Tests | Gleiches Urteil | Auch Priorität / Löschgrund gleich |
| --- | --- | --- | --- |
| behalten | 15 | 12 (80 %) | – |
| verbessern / hoch | 10 | 10 (100 %) | 5 |
| verbessern / mittel | 5 | 4 (80 %) | 3 |
| löschen | 10 | 10 (100 %) | 10 |
| **Summe** | **40** | **36 (90 %)** | **30 (75 %)** |

**Was das für das Audit heißt:**

- **„löschen“ ist verlässlich:** alle zehn mit gleichem Grund bestätigt.
- **„verbessern“ ist verlässlich, die Priorität weniger.** Die Gegenprüfer stuften in allen sechs Fällen niedriger ein. Meist lag das an ihrer Auslegung, nicht an anderen Funden.
- **„behalten“ ist der unsicherste Teil.** Drei von 15 Urteilen wichen ab. In zwei der drei Fälle stand der Fehler schon als Lücke im Audit, es ging nur um die Grenze zwischen Lücke und Mangel. Wer in GAPS.md und den `luecken` nachsieht, übersieht also wenig.
- Die Stichprobe ist klein. Die Prozentwerte lassen sich nicht genau auf alle 905 Tests übertragen.

## Abweichende Urteile (4)

Alle Proben, auf die ich mich stütze, habe ich selbst noch einmal in isolierten Kopien gegen die komplette Testsuite laufen lassen.

### Nr. 7: `addOpacity > should return color on invalid color value`

Audit: behalten. Gegenprüfung: löschen (kein sinnvolles Verhalten). **Recht hat die Gegenprüfung.**

- Alle Aufrufer in `frontend/src` übergeben gültige Farben aus `Colors.js`, auch `iconColor` in `EmptyView.jsx`. Ungültige Farben kommen nicht vor.
- Die Rubrik verlangt Verhalten, das die App heute nutzt.
- Das Audit widerspricht sich hier selbst: Die beiden Hex-Tests derselben Funktion führt es mit genau dieser Begründung als „unklar“.
- Es bleibt ein Grenzfall. Deshalb steht der Test jetzt mit in der Frage zu `addOpacity` in SUMMARY.md.

### Nr. 22: `checkCompletion > prüft die Tageslimits`

Audit: behalten. Gegenprüfung: verbessern / mittel. **Recht hat das Audit, der Fund ist trotzdem wichtig.**

- Unstrittig: Der Test nimmt Eingabe und Erwartung aus derselben Konstante. Falsche Zahlen fallen ihm nicht auf.
- Der Name nennt keine Zahlen. Laut Rubrik ist das eine Lücke, und das Audit behandelt importierte Konstanten ohne Zahl im Namen auch in den anderen Tests von `rules.test.ts` und `formula.test.ts` so.
- Nachgeprüft: 300 statt 30 Abschlüsse pro Tag lässt alle 50 Backend-Tests grün. 30 statt 3 pro Task wird in `app.int.test.ts` rot. Das Tageslimit von 30 ist also nirgends gesichert, siehe GAPS Nr. 15.

### Nr. 36: `ResetPasswordScreen > should keep the session if the reset fails`

Audit: verbessern / mittel. Gegenprüfung: behalten. **Recht hat das Audit, aber mit Priorität niedrig.**

- Der Name sagt zu, dass die Session bleibt. Meldet der Screen in genau dieser Situation über `useStore.getState().logout()` ab, bleiben alle 855 Tests grün.
- Die Gegenprüfung fand dieselbe Probe und trug sie als Lücke ein.
- Niedrig, weil `frontend/CLAUDE.md` diesen direkten Aufruf verbietet und der Fehler deshalb unwahrscheinlich ist.

### Nr. 39: `quests > beginnt Wochen am Montag`

Audit: behalten. Gegenprüfung: verbessern / mittel. **Recht hat die Gegenprüfung.**

- Der Test prüft Samstag und Montag, nicht den Sonntag. Genau dort liegt der typische Fehler (`getUTCDay()` ist sonntags 0).
- Nachgeprüft: Mit diesem Fehler beginnt die Woche sonntags erst am nächsten Tag, und alle 50 Backend-Tests bleiben grün. Sonntags würde kein Abschluss für Wochenquests zählen.
- Der Name formuliert eine allgemeine Regel, der Fehler verletzt sie direkt. Das Audit kannte ihn, wertete ihn aber als Lücke.

## Gleiche Urteile, andere Priorität (6)

| Nr. | Test | Audit | Gegenprüfung | Recht hat | Beleg |
| --- | --- | --- | --- | --- | --- |
| 18 | `reanimatedEasing > StartupLoader.jsx` | hoch | mittel | Audit | Wird `standardWorklet` mit dem falschen Easing gebaut, bleiben alle 855 Tests grün. Laut Quellcode wirft Reanimated dann auf nativen Geräten einen Fehler, sobald der Start-Loader erscheint. Ein kaputter App-Start ist eine Kernfunktion. Auf einem Gerät habe ich das nicht geprüft. |
| 19 | `ResetPasswordScreen > should show other errors inline` | hoch | mittel | Audit | „Save password“ und die Felder können tot sein, ohne dass ein Test es merkt. |
| 26 | `SecurityScreen > shows backend and network errors inline` | hoch | mittel | Audit | Gleicher Grund: Button und Passwortfelder können tot sein. |
| 27 | `EmailVerification > should show a generic error if the request fails` | hoch | mittel | Audit | Gleicher Grund: „Resend email“ kann tot sein. |
| 28 | `ToolbarLp > shows nothing when GET /me failed` | mittel | niedrig | Audit | Die Gegenprüfung nahm an, ein endloser Platzhalter werde erkannt. Das stimmt nur, wenn die `testID` dabei bleibt. Mit einem `AppSkeleton` ohne `testID` blieben alle 855 Tests grün. |
| 40 | `SettingsScreen > Logout verwirft die Session ohne eigene Navigation` | hoch | niedrig | Gegenprüfung | Der Test prüft auch, dass etwas *nicht* passiert, und ist laut Rubrik ein Negativtest. Die Handler-Probe zählt dann nicht. Übrig bleibt eine zusätzliche Navigation per `dismissAll()` (alle 855 Tests grün), deren Folgen der Guard im Root-Layout abfängt. |

Zu Nr. 19, 26 und 27: Bei gleicher Ursache vergaben andere Gegenprüfer „hoch“ (Nr. 9, 20, 25, 34, 35). Die Rubrik legt nicht fest, ob ein toter Button in einem Fehlerfall-Test als kaputte Kernfunktion zählt. Für die Reparatur ist das egal: Ein Paket löst alle Fälle.

Zu Nr. 40: Die Einstufung als Negativtest ist im Audit nicht einheitlich, siehe unten.

## Auffälligkeiten an der Rubrik

1. **Lücke oder Mangel:** Drei der vier abweichenden Urteile (Nr. 22, 36, 39) hängen nur daran, wie wörtlich man den Testnamen nimmt.
2. **Negativtest:** Fünf Tests mit einer Prüfung `.not.toHaveBeenCalled` führt das Audit nicht als Negativtest, Nr. 40 ist einer davon. Bei solchen gemischten Tests passt die Ausnahme für die Handler-Weitergabe nicht gut, denn sie prüfen auch, dass etwas passiert.

## Vorgehen

- **Stichprobe:** `audit/review/sample.mjs` zieht mit festem Startwert 20261222 je 15, 10, 5 und 10 Tests, davon höchstens zwei zu löschende aus `designDocCoverage`. Ergebnis: `audit/review/sample.json`. Nochmaliges Ausführen ergibt dieselbe Datei.
- **Bewertung:** Acht frische Opus-Subagents nacheinander, je fünf gemischte Tests. Ergebnisse: `audit/review/gruppe-1.json` bis `gruppe-8.json`.
- **Blind:** Sie arbeiteten in einem eigenen Ordner mit der Rubrik, den Werkzeugen, drei Kopien des Codes ohne Audit-Ergebnisse und Git-Historie sowie den fünf Test-IDs. In den Protokollen aller acht fand ich keinen Zugriff auf `audit/results/`, `audit/review/` oder git.
- **Vergleich:** Erst nach der achten Gruppe.

### Einschränkungen

- Subagents erhalten automatisch die `CLAUDE.md` und Teile des Auftrags. Sie konnten also die Verteilung 15/10/5/10 kennen, aber kein Urteil zu einem einzelnen Test.
- Die Agents der Gruppen 1, 3 und 4 ließen Proben teilweise gebündelt laufen, die Gruppen 1 und 4 speicherten erst am Ende. Bewertet wurde trotzdem jeder Test für sich.
- In Gruppe 3 nennt ein Eintrag (Nr. 15) sich selbst als Gegenprobe. Das ist ein Formfehler nach `check.mjs`, das Urteil ist nicht betroffen. Ich habe ihn nicht nachträglich korrigiert.
- Wer bei Abweichungen recht hat, habe ich entschieden. Nr. 7, 22 und 36 bleiben Ermessensfälle.
