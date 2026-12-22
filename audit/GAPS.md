# Lücken: wichtiges Verhalten ohne Test

Stand: Basis-Commit `9ee0ba0`, 905 Tests (855 Jest, 21 Unit, 29 Integration), alle grün.

**So ist die Liste entstanden:** Felder `luecken` aus den 905 Bewertungen, Abdeckungsmessung des Frontends (77,6 % der Anweisungen) und eigene Proben. Jede Probe baut einen Fehler in eine isolierte Kopie ein.

- **Backend:** 29 Fehler waren *gleichzeitig* eingebaut, alle 50 Backend-Tests blieben grün. Dazu kommen zwei Einzelproben (Cursor der Profil-Posts, EXIF-Daten), ebenfalls grün.
- **Frontend:** 20 Fehler waren *gleichzeitig* eingebaut, alle 855 Jest-Tests blieben grün.
- **Gegenproben:** Fremden Post löschen, falsche LP-Gutschrift, fremdes Upload verwenden, Run-Liste aller Konten, Entfolgen und der Quest-Zeitraum wurden wie erwartet rot. Die Proben greifen also.

Belegt heißt: Der Fehler war eingebaut, und kein Test wurde rot. „Gelesen“ heißt: nur am Code geprüft. Die Reihenfolge nach Risiko ist meine Einschätzung (Schaden mal Wahrscheinlichkeit).

## Hohes Risiko

| Nr. | Ungesichertes Verhalten | Beleg | Vorschlag |
| --- | --- | --- | --- |
| 1 | **Fremde Durchläufe:** Nur der Besitzer darf einen Run abschließen oder abbrechen. | Besitzprüfung in `completeRun` und `abandonRun` (`backend/src/modules/runs/runs.ts`) entfernt: grün. Lesen und Auflisten sind gesichert. | Integrationstest: Konto B ruft `complete` und `abandon` für den Run von A auf, erwartet `run_not_found`, Run von A bleibt aktiv. |
| 2 | **Bilder werden vor der Veröffentlichung geprüft.** Ein auffälliges Bild wird abgelehnt; fällt die Moderations-API aus, wird nichts ungeprüft veröffentlicht. | Ablehnung in `processUpload` entfernt: grün. `createModerator` wertet API-Fehler als „unauffällig“: grün. Geprüft ist nur auffälliger *Text*. | Test-Moderator, der Bilder ablehnt (Post und Avatar). Unit-Test für `createModerator` mit eigenem `fetchFn`: auffällig, unauffällig, Status 500. |
| 3 | **E-Mails kommen wirklich an.** Ohne Bestätigungsmail kann sich kein neues Konto anmelden. | Job `email.send` ohne Wirkung, `createMailer` ohne Versand: beide grün. Tests lesen die Mail nur aus der Job-Tabelle. | Handler `email.send` mit Test-Mailer prüfen, dazu einen Versand über Mailpit oder einen kleinen SMTP-Testserver. |
| 4 | **Der Worker arbeitet die Jobs ab.** Sonst bleiben Posts und Avatare für immer in „processing“. | Schleife in `main/worker.ts` registriert keinen Job: grün. Dass `POST /posts` und `PATCH /me` den Job anlegen, prüft auch kein Test (4 bewertete Tests, siehe SUMMARY). | Registrierung in eine testbare Funktion ziehen und Job-Tabelle nach `POST /posts` und `PATCH /me` prüfen. |
| 5 | **Web-App bleibt angemeldet und findet das Backend.** | Web schickt kein Cookie (`authCredentials` = `omit`), `AUTH_BASE_URL` behält `/api/v1`, `EXPO_PUBLIC_API_URL` wird ignoriert: alle grün. | Verdrahtung in `config.js` und `authClient.js` testen: Umgebungsvariable gesetzt, Plattform `web`, `credentials` im `fetch`-Aufruf. |
| 6 | **Haupt-Loop in der App:** Katalog laden, Task öffnen, tracken, abschließen. | Alle grün: Katalog-Query immer leer, Ladefehler als leerer Katalog, Karte ohne Handler, falsche Task-Seite, falsche Adresse für `GET /tasks/:id`, „Track now“ und Abschluss auf der Detailseite ohne Wirkung. | Tests für `CatalogTab` mit echtem `TaskItem` und gemocktem `apiRequest`, dazu Track und Abschluss in `taskDetail.test.jsx`. |
| 7 | **Links in E-Mails führen in die App** (Bestätigung → Login, Reset → neues Passwort). | `callbackURL` (Registrierung und erneutes Senden) und `redirectTo` auf eine falsche Seite gesetzt: alle drei grün. | In den drei Auth-Tests das Ziel exakt prüfen. |
| 8 | **Alte Sessions enden nach einem Passwort-Reset.** | `revokeSessionsOnPasswordReset: false`: grün. | Im vorhandenen Reset-Test das alte Cookie gegen `GET /me` prüfen (401) und mit dem neuen Passwort anmelden. |
| 9 | **Kontolöschung und Avatarwechsel treffen nur eigene Dateien, und diese verschwinden wirklich.** | Alle grün: Löschung sammelt Dateien *aller* Konten, Avatarwechsel entfernt Avatare *aller* Konten, Job `media.delete` ohne Wirkung. | Zweites Konto mit Bildern anlegen. Danach sind die eigenen Dateien weg und die fremden noch da. |
| 10 | **Nur Veröffentlichtes ist für andere sichtbar.** | `GET` der Profil-Posts zeigt Fremden Posts in Prüfung oder gesperrte Posts; die Suche zeigt unbestätigte Konten: beide grün. | Profil-Posts mit zweitem Konto bei `processing` und `hidden` abrufen, Suche nach einem unbestätigten Konto. |

## Mittleres Risiko

| Nr. | Ungesichertes Verhalten | Beleg | Vorschlag |
| --- | --- | --- | --- |
| 11 | **Standortdaten im Foto werden entfernt** (EXIF mit GPS), so der Kommentar in `media.ts`. | Metadaten in beiden Bildgrößen behalten: 50 Tests grün. | Testbild mit GPS hochladen, `exif` in Anzeige- und Vorschaubild muss fehlen. |
| 12 | **Gleichzeitige Abschlüsse** umgehen Limits und Erstbonus nicht, Punkte und Folge-Job entstehen gemeinsam. | `lockAccount` in `completeRun` entfernt: grün. `task.completed` außerhalb der Transaktion gesendet: grün. | Mehrere Abschlüsse mit `Promise.all`; danach Zahl der Abschlüsse und LP prüfen. Abbruch in der Transaktion darf keinen Job hinterlassen. |
| 13 | **Tagesgrenzen:** Zeitzone des Users bei Abschluss und Quests, Streak reißt nach genau einem ausgelassenen Tag, die Woche beginnt auch sonntags am Montag davor. | Zeitzone durch UTC ersetzt (Abschluss, Quests): grün. Streak-Lücke von einem Tag laut `luecken`: grün, auch in den Integrationstests. Wochenstart sonntags auf den Folgetag gelegt: alle 50 Tests grün. | Abschlüsse um 23:30 und 00:30 Ortszeit; Streak mit genau einem fehlenden Tag; `periodStart` mit einem Sonntag. |
| 14 | **Fehlermeldungen beim Login und in den Einstellungen passen zum Fehler.** | `authErrorKey` liefert immer „Something went wrong“: 855 Tests grün, weil die Funktion überall gemockt ist. | Tabellentest für `authErrorKey` mit allen Codes und Status 429. |
| 15 | **Regeln gegen Missbrauch:** Post nur zu einem Task der letzten 24 h, archivierte Tasks nicht startbar und nicht im Katalog, höchstens 30 Abschlüsse pro Tag. | 24-h-Prüfung, Archiv-Prüfung und Katalogfilter entfernt: grün. Tageslimit 300 statt 30: alle 50 Tests grün. Das Limit von 3 pro Task ist gesichert. | Je ein Integrationstest mit altem Abschluss, archiviertem Task und 30 Abschlüssen. |
| 16 | **Blättern im Feed und in Profil-Posts** liefert die nächste Seite. | Cursor in beiden Abfragen ignoriert: grün. | Drei Posts, `limit=2`, zweite Seite ohne Wiederholung. |
| 17 | **Upload-Speicher:** Größenlimit in der signierten Adresse, Löschen in S3, Aufräumen verschont frische Uploads. | Limit entfernt, `remove` ohne Wirkung, Aufräumen löscht auch frische Uploads: alle grün. Tests nutzen den Speicher im Arbeitsspeicher. | `createS3Storage` gegen RustFS aus dem Compose-Stack testen; frischen Upload im Aufräum-Test ergänzen. |
| 18 | **Schutz in Produktion:** Rate Limits und erlaubte Origins. | Auth-Rate-Limit aus, API-Limit 300.000 statt 300, Dev-Origins auch in Produktion: alle grün. Tests laufen nur mit `NODE_ENV=test`. | App mit `NODE_ENV=production` aufbauen: 429 nach dem Limit, `exp://` wird abgelehnt. Passt zu den Trello-Karten 239 (Rate Limit) und 277 (Go-live). |

## Geringeres Risiko

| Nr. | Ungesichertes Verhalten | Beleg | Vorschlag |
| --- | --- | --- | --- |
| 19 | **App und Backend verwenden dieselben Felder.** Benennt das Backend ein Feld um, bleiben die App-Tests grün. | Gelesen: Frontend-Tests bauen ihre Antworten von Hand, nichts gleicht sie mit `backend/src/contracts/` ab. | Beispielantworten aus den Integrationstests als JSON ablegen und in den Mapper-Tests verwenden. |
| 20 | **Kleinere Bedienwege:** Like und Zurücknehmen, Sprachwechsel, Anzeige der Passwortregeln, „Neu laden“ auf der Fehlerseite, Unlike im Backend. | Alle grün: Zähler falsch, Sprachwechsel ohne Wirkung, Regeln verdreht angezeigt, Fehler nicht zurückgesetzt, Unlike entfernt die Likes aller Konten. | Je ein kurzer Komponententest; im Like-Test ein zweites Konto. |

## Nebenbefunde am Produktcode

Beim Suchen aufgefallen, keine Testlücken. Nichts davon wurde geändert.

- **Insta-Track ist im Katalog nicht erreichbar.** `CatalogTab.jsx` übergibt `onTrack` und `onInstaTrack`, `TaskItem.jsx` wertet beide nicht aus. `MVP-SCOPE.md` (Zeile 15) nennt „Track und Insta-Track“ im Katalog. Tracken und Abschließen gehen nur über die Detailseite; `InstaTrackingModal` öffnet sich nie.
- **Der Name wird bei der Registrierung nicht moderiert.** `PATCH /me` prüft Name und Bio, `auth.ts` ruft `moderate` nicht auf. Der Benutzername wird an keiner der beiden Stellen moderiert.
- **Die App meldet die Zeitzone nie ans Backend.** Alle Konten rechnen mit dem Standard `Europe/Berlin`. Für Nutzer in anderen Zeitzonen liegen Tagesgrenzen, Streaks und Quests falsch.
- **Ohne `OPENAI_API_KEY` wird nichts moderiert.** Der Worker meldet das nur als Warnung im Log.
