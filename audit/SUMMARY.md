# Test-Audit: Zusammenfassung

Stand: Basis-Commit `9ee0ba0`, 905 Tests in 103 Dateien, alle grün. `node audit/check.mjs` meldet `OK`.
Repariert oder gelöscht wurde noch nichts. Dazu gehören [REVIEW.md](REVIEW.md) (Gegenprüfung), [GAPS.md](GAPS.md) (Lücken) und [DECISIONS.md](DECISIONS.md) (Entscheidungen).

## 1. Zahlen

| Urteil | Tests | Anteil |
| --- | --- | --- |
| behalten | 544 | 60 % |
| verbessern | 243 | 27 % |
| löschen | 110 | 12 % |
| unklar | 8 | 1 % |

| Priorität bei „verbessern“ | Tests |
| --- | --- |
| hoch | 58 |
| mittel | 107 |
| niedrig | 78 |

502 der 905 Tests haben mindestens eine eingetragene Lücke. Lücken zählen nicht für das Urteil.

**Wie verlässlich ist das?** In der Gegenprüfung stimmten 36 von 40 Urteilen überein, bei „löschen“ alle zehn. Die vier Korrekturen aus [REVIEW.md](REVIEW.md) sind in `results/` und in allen Zahlen hier übernommen:

- `addOpacity` „invalid color value“: löschen statt behalten
- `quests` „beginnt Wochen am Montag“: verbessern / mittel statt behalten
- `ResetPasswordScreen` „should keep the session if the reset fails“: niedrig statt mittel
- `SettingsScreen` „Logout verwirft die Session ohne eigene Navigation“: niedrig statt hoch

## 2. „verbessern“ nach Ursache

Die Ursachen habe ich den 243 Tests von Hand zugeordnet, anhand ihrer grünen Proben. Welcher Test zu welcher Ursache gehört, steht in [`ursachen.json`](ursachen.json).
53 Tests haben zwei Ursachen: die Handler-Weitergabe und eine weitere. Die Spalte „Tests“ zählt sie deshalb doppelt. „Allein“ heißt: Es ist die einzige Ursache.

| Ursache | Tests | Allein | hoch / mittel / niedrig | Eine Lösung |
| --- | --- | --- | --- | --- |
| **A. Handler kommt nicht am nativen Element an.** `fireEvent` findet ihn trotzdem in den Props der umgebenden Komponente. | 105 | 52 | 45 / 43 / 17 | Gezielte Tests an den Bausteinen mit `userEvent` (Abschnitt 3). |
| **B. Testdaten unterscheiden richtig und falsch nicht.** Beispiel: 100 LP im Cache + 50 Belohnung = 150 vom Server. | 46 | 36 | 4 / 26 / 16 | Werte wählen, bei denen der Fehler ein anderes Ergebnis liefert. Grenzwerte als feste Zahl, nicht als importierte Konstante. |
| **C. Sichtbarkeit ungeprüft.** Geprüft werden nur Label, Wrapper oder Vorhandensein, die Fläche darf leer sein. | 29 | 24 | 2 / 18 / 9 | Sichtbaren Inhalt oder Stil prüfen (Text, Skeleton im Wrapper, Farbe) statt nur `testID` oder `accessibilityLabel`. |
| **D. Quelltext-Scan umgehbar.** Ein Regex übersieht andere Schreibweisen (Ternär, Destrukturierung, andere Bibliothek). | 23 | 23 | 2 / 6 / 15 | Scans auf den Syntaxbaum umstellen, `@babel/parser` ist als Abhängigkeit schon installiert (nicht direkt in `package.json`). Eine gemeinsame Hilfsfunktion statt vieler Regex. |
| **E. Zeitpunkt ungeprüft.** „Sofort“, „erst danach“ oder „währenddessen“ steht im Namen, geprüft wird nur das Ende. | 21 | 19 | 4 / 7 / 10 | Antwort zurückhalten (`deferred`) und davor und danach prüfen; Timer in Schritten vorspulen. |
| **F. Negativtest ohne Wirkung.** Er bleibt grün, obwohl die Sperre fehlt. | 19 | 12 | 1 / 7 / 11 | Situation so aufbauen, dass die Aktion ohne Sperre wirklich passiert. |
| **G. Wirkung nur teilweise geprüft.** Nur der erste Aufruf oder nur ein Teil der Felder. | 13 | 8 | 3 / 5 / 5 | Anzahl der Aufrufe und alle zugesagten Felder prüfen. |
| **H. Mock verschluckt den Fehler.** Der Mock verwirft Props oder Argumente. | 11 | 10 | 3 / 5 / 3 | Mock gibt die Props aus (Titel, `isLoading`), der Test prüft sie. |
| **I. Position der Meldung ungeprüft.** Fehler darf an der falschen Stelle stehen. | 10 | 0 | 2 / 3 / 5 | Mit `within()` im richtigen Feld oder Bereich suchen. |
| **J. `authErrorKey` gemockt, Argument ungeprüft.** | 7 | 0 | 3 / 4 / 0 | Echte Funktion verwenden (nur `authClient` mocken). Schließt auch GAPS Nr. 14. |
| **K. Nur einzelne Router-Methode geprüft.** `replace` verboten, `push` und `back` bleiben unbemerkt. | 6 | 0 | 0 / 3 / 3 | Gemeinsamer Helfer `expectNoNavigation(router)`, der alle Methoden prüft. |
| **L. Backend-Job ungeprüft.** Der Test ruft den Handler selbst auf, statt zu prüfen, ob der Job angelegt wurde. | 6 | 6 | 1 / 4 / 1 | Helfer, der die angelegten Jobs aus der Tabelle liest und damit den Handler startet. |

## 3. Handler-Weitergabe: gezielte Bausteintests

**Finden gezielte Tests die Fehler? Ja.** In einer isolierten Kopie habe ich sechs kurze Tests mit `userEvent` geschrieben. `userEvent` löst nur an nativen Elementen aus.

| Baustein | Eingebauter Fehler | Heutige Tests | Gezielter Test |
| --- | --- | --- | --- |
| `AppButton` | `onPress` fehlt / hängt an `onLongPress` | grün | rot |
| `AppPressable` | `onPress` fehlt / hängt an `onLongPress` | grün | rot |
| `AppInput` | `onChangeText`, `onFocus` oder `onRightIconPress` fehlt | grün | rot |
| `AppIconButton`, `AppText` | `onPress` fehlt | grün | rot |

Alle neun Proben wurden an der Assertion rot, ohne eingebauten Fehler sind alle sechs Tests grün.

**Welche Tests wären damit erledigt? 49 von 243** (30 hoch, 19 mittel). Zwei Bedingungen mussten erfüllt sein:

1. Die einzigen grünen Proben des Tests betreffen die Weitergabe im Baustein.
2. Der Test wird rot, wenn der Handler an der *Aufrufstelle* im Screen fehlt. Dafür habe ich 118 Aufrufstellen einzeln unterbrochen.

| Datei | Erledigt |
| --- | --- |
| `auth/`: login 4, email-verification 3, reset-password 3, register 2, forgot-password 1 | 13 |
| `settings/`: edit-profile 5, settings 2, security 1 | 8 |
| `navigation/protectedRoutes` | 5 |
| `post/`: create 2, details 1; `screens/journal` 1 | 4 |
| `TaskPickerSheet` 4, `PostActionBar` 2 | 6 |
| `JournalPreview` 3, `TodayTab` 3, `QuestModal` 1 | 7 |
| `FeedItem` 2, `FriendsTab` 2, `AvatarRejectedNotice` 2 | 6 |

Die genauen IDs stehen in `ursachen.json` (`erledigtDurchBausteintests: true`). Nicht erledigt sind:

- **2 Tests in `AppButton.test.jsx` und `AppPressable.test.jsx`:** Das sind die Bausteintests selbst. Sie auf `userEvent` umzustellen *ist* die Lösung.
- **1 Test in `accessibility.test.jsx` (NavbarItem):** Er übersieht auch einen fehlenden Handler an der Aufrufstelle und braucht selbst `userEvent`.
- **53 Tests mit zweiter Ursache:** Der Handler-Teil ist gelöst, die andere Ursache bleibt.

Übrig bleiben nach diesem Paket 194 Tests, mit den drei umgestellten Tests noch 191 (25 hoch, 88 mittel, 78 niedrig).

Trello-Karte [229](https://trello.com/c/bWerEFDI) fordert bereits Tests für `AppInput` und `AppIconButton` und passt dazu.

## 4. „löschen“ nach Grund

| Grund | Tests | Was |
| --- | --- | --- |
| Duplikat | 84 | 70 davon in `designDocCoverage`: „nennt jeden Token“ ist im strengeren Wertetest enthalten. Dazu 7 in `protectedRoutes`, 2 in `createPostDraftSlice` und je 1 in `level`, `onboarding`, `postsMappers`, `accessibility` und `Shadows`. |
| Toter Code | 24 | Siehe nächste Tabelle. |
| Kein sinnvolles Verhalten | 2 | `authClient` „läuft als native Plattform“ prüft nur die Testkonfiguration. `addOpacity` „invalid color value“ prüft Eingaben, die in der App nicht vorkommen. |

Bei `designDocCoverage` darf die Namensprüfung nicht ganz weg: Für Werte, die Funktionen sind (z. B. `Curve`, `Shadows.glow`), gibt es keinen Wertetest. Die Schleife auf diese Einträge beschränken.

### Toter Code: Was könnte im Produktivcode mit weg?

| Code | Tests | Noch geplant? | Empfehlung |
| --- | --- | --- | --- |
| `ensureContrast` (`colorHelpers.js`) | 6 | Nur indirekt: Farbthemes stehen in `MVP-SCOPE.md` unter „Später (V1.1)“, eine Trello-Karte gibt es nicht. | Löschen, `DESIGN.md` Zeile 28 anpassen. `getContrastRatio` bleibt, das nutzt `Colors.test.js`. |
| `calculateTaskProgress`, `calculateStepPoints` (`taskHelpers.js`) | 6 | Nein, Substeps stehen unter „Raus“. Trello 166 und 242 erwähnen sie noch. | Löschen, die beiden Karten prüfen. |
| `getDateLabel` (`dateHelpers.js`) | 5 | Nein, kein Aufrufer und keine Karte. | Löschen. |
| `Colors.gold` | 2 | Nicht auffindbar. | Löschen, `DESIGN.md` anpassen. |
| `Points.spend` (Backend) | 1 | **Ja**, der Shop ist „Später (V1.1)“, laut `backend/README.md` folgt er nach dem MVP. | **Entschieden: Code und Test bleiben.** Sonst muss die Absicherung gegen doppeltes Ausgeben neu entstehen. |
| `requiresInput` (`tasksMappers.js`, Prop in `CatalogTab.jsx`) | 1 | Trello 166 (Eingabe je Schritt) berührt das Thema. | Erst Karte 166 klären, dann löschen. |
| Style-Funktion in `AppPressable` | 1 | Nein. | Zweig löschen. |
| Standardwert von `login()` ohne Argument | 1 | Nein, der einzige Aufrufer übergibt den Wert immer. | Standardwert löschen. |
| Marken-Ausnahmen in `getName` (`iconHelpers.js`) | 1 | Offen: Das Backend unterstützt Google- und Apple-Login optional, eine Karte für die App gibt es nicht. | Löschen, außer Social Login kommt bald. |

Ohne Aufrufer und ohne Test sind außerdem `LpChart.jsx`, `LayeredIcons.jsx`, `AppPopupMenu.jsx` und `CategoryButtons.jsx`. Von den App-Routen aus sind sie nicht erreichbar. Die letzten beiden nennt `DESIGN.md` noch (Zeilen 187 und 192).

`InstaTrackingModal` ist ebenfalls nicht erreichbar, gehört aber laut `MVP-SCOPE.md` zum MVP. Das ist eher ein Fehler als toter Code, siehe Nebenbefunde in GAPS.md.

## 5. Die 8 „unklar“ als Fragen an dich

**Beantwortet:** Alle fünf Empfehlungen gelten, siehe [DECISIONS.md](DECISIONS.md).

1. **Selbsttests der Prüfwerkzeuge** (`module-graph` „erkennt einen Zyklus“, `noNestedPressables` „erkennt eine Verschachtelung“; 2 Tests): Sollen Tests bleiben, die nur beweisen, dass der Detektor in der Testdatei funktioniert? *Empfehlung: ja, sonst merkt niemand einen kaputten Detektor.*
2. **`edit-profile`: `username_taken` und `invalid_username`** (2 Tests): Darf die überflüssige Zeile `toHaveLength(1)` weg? Danach wären beide „behalten“. *Empfehlung: ja.*
3. **`noHardcodedColors` „Allowlist enthält nur existierende Dateien“** (1 Test): Die Liste ist leer, der Test kann nicht rot werden. Soll es künftig Ausnahmen geben? *Empfehlung: nein, Liste und Test löschen.*
4. **`noRemovedStyleSheetApis` „absoluteFill ist ein spreadbares Objekt“** (1 Test): Soll ein Test bleiben, der nur React Native prüft und bei einem Upgrade warnt? *Empfehlung: ja, `absoluteFillObject` ist genau so schon weggefallen.*
5. **`addOpacity` mit Hex-Farben** (2 Tests): Die App übergibt nur `rgb()` und `rgba()`. Soll Hex weiter unterstützt werden? *Empfehlung: nein, Zweig und beide Tests löschen.* Dasselbe gilt für ungültige Farben (`should return color on invalid color value`, siehe REVIEW Nr. 7).

## 6. Vorschlag für die Reihenfolge

Jedes Paket ist ein eigener kleiner PR. Danach laufen jeweils die vollen Checks.

| Paket | Inhalt | Wirkung |
| --- | --- | --- |
| 1 | Bausteintests mit `userEvent` für `AppButton`, `AppPressable`, `AppInput`, `AppIconButton`, `AppText`; NavbarItem-Test umstellen | 52 „verbessern“ erledigt, davon 33 hoch |
| 2 | Backend-Sicherheit: GAPS 1, 2, 8, 9, 10 | Zugriff, Moderation und Sessions gesichert |
| 3 | Backend-Jobs: Ursache L und GAPS 3, 4 | 6 Tests, E-Mail und Worker gesichert |
| 4 | Auth im Frontend: Ursachen J, K und I (Auth-Screens), GAPS 5, 7, 14 | Login, Links und Fehlermeldungen gesichert |
| 5 | Haupt-Loop: GAPS 6, Insta-Track klären, `useTaskActions` und `questsMappers` (hoch), Sonntag in `catalog.test.ts` | Tracken und Abschließen gesichert |
| 6 | Start der App: `StartupLoader`, `LpLoadingAnimation`, Session-Check (Ursache E, hoch) | Hängender Start fällt auf |
| 7 | Restliche Tests mit Priorität hoch | 25 minus die aus Paket 3 bis 6 |
| 8 | Löschen: 84 Duplikate, `authClient` „läuft als native Plattform“ und die leere Allowlist samt Test; `toHaveLength(1)` in `edit-profile` entfernen | Nur Testdateien, kein Produktivcode |
| 9 | Toten Code samt Tests entfernen (ohne `Points.spend`), dazu Hex-Zweig von `addOpacity` und dessen drei Tests | Weniger Code, `DESIGN.md` angepasst |
| 10 | Priorität mittel, eine Ursache je PR (B, C, F, G, H), dazu GAPS 11 bis 18 | 88 Tests |
| 11 | Quelltext-Scans (D) und Priorität niedrig, GAPS 19 und 20 | Optional |

Paket 1 zuerst, weil es mit wenig Aufwand am meisten erledigt.
