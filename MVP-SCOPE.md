# LifePoints – MVP-Scope

Stand: 2026-12-23 · Branch `mvp/social-backend` (Fortschritt, Journal, laufende Tasks, Quests, Posts, Likes, Folgen und Profile vom Server)

Ziel des MVP: der erste echte Testlauf mit dem Kern-Loop **Anmelden → Task tracken → abhaken → LP/XP/Level → teilen & Freunden folgen**.

Dieser Branch enthält nur den MVP-Umfang. Es gibt keine Feature-Flags: Features außerhalb des MVP sind hier aus dem Code entfernt (Screens, Komponenten, Hooks, Store-Teile, Übersetzungen, Tests). Der Branch `develop` enthält inzwischen denselben MVP-Stand; der volle Funktionsumfang steht nur noch in der Git-Historie vor dem MVP-Umbau.

## DRIN (Core Loop)

| Bereich | Umfang im MVP |
|---|---|
| Einstieg | Login/Registrierung (better-auth im eigenen Backend) → E-Mail-Verifikation, Passwort vergessen → Onboarding-Slides einmal nach dem ersten Login eines neuen Kontos (gemerkt am Konto: `users.onboarding_completed_at`, `POST /me/onboarding`). |
| Tasks › Today | Laufende Tasks aus `GET /runs?status=active` (bleiben über Logout und Geräte erhalten), „Erledigt“ → Erfolgsscreen mit den gutgeschriebenen LP |
| Tasks › Catalog | Kategorien-Rails aus `GET /tasks`, Track und Insta-Track; laufende Tasks mit Badge „Läuft“ |
| Task-Detail | Beschreibung, eigene Historie, „Track now“, Erledigt-Haken; läuft der Task schon, stattdessen „Fertig“ |
| Belohnung | LP, XP, Level, LevelUp-Modal, LP-Anzeige im Toolbar |
| Quests | Daily/Weekly-Quests im QuestModal aus `GET /quests` (Fortschritt und Reset vom Server), Einlösen über `POST /quests/:id/claim`. Nur Quests mit automatischem Trigger (`TASK_COMPLETED`) |
| Home-Feed | Bild-Posts aus `GET /feed` (eigene und gefolgte), am Listenende lädt die nächste Seite; Aktionsleiste „Herz + Like-Zahl“ links und „Teilen“ rechts |
| Post erstellen | Zwei Screens: Bild aus der Galerie (Web: System-Dateidialog) und ein in den letzten 24 h erledigter Task (`post/create`), dann Beschreibung und ein Button „Teilen“ (`post/details`); immer öffentlich (kein Schalter), gespeichert über `POST /posts` |
| Social | „Freunde“: einseitig folgen, Live-Suche (Teil von Name oder Benutzername), Vorschläge, alles vom Server; Einladen-Karte (nur hier, nicht im Profil) |
| Fremdes Profil | `user/[username]`: Header mit Folgen-Button und die Posts des Nutzers |
| Profil | Header (Avatar, Name, Level/XP), Journal, Profil bearbeiten |
| Settings | Profil, Sicherheit, Sprache, Hilfe, Datenschutz, AGB, Logout |

## Nicht in diesem Branch

Entfernt, weil sie nicht zum Core Loop gehören (in der Git-Historie vor dem MVP-Umbau vorhanden):

- **Später (V1.1):** Shop und Rewards, Routinen, Trophäen, Customizables (Frames-Screen, Loot), Profil-Statistiken, Onboarding-Checkliste, Push-Benachrichtigungen, Communities, Kommentare, Event-Banner und „For You“, Farbthemes/App-Icon, Task-Vorschläge, „Done Tasks“ im Today-Tab
- **Raus (Over-Engineering für den MVP):** Chats, Video-Posts und Reels, Loot-Truhen, Melden/Löschen-Sheet, Lesezeichen, globale Suche, Catalog-Suchfeld, Substeps, Abo, verknüpfte Dienste, Cache-Eintrag, Onboarding-Fragebogen, Dev-Menü

## Core-Loop-Fixes in diesem Branch

- Eine ID-Welt: Tasks kommen nur aus `GET /tasks` (UUID); der lokale Mock-Katalog ist entfernt. `normalizeTask` (`utils/taskHelpers.js`) macht daraus den Eintrag im Today-Tab; `trackTask` nimmt ein Task-Objekt an, `completeTask` ein Task-Objekt oder die ID eines laufenden Tasks.
- LP, XP und Level vergibt nur der Server (`POST /runs`); die App zeigt sie aus `GET /me` und übernimmt `reward.progress` sofort in den Cache, das LevelUp-Modal kommt über `reward.leveledUp`. Solange `GET /me` lädt, zeigen Toolbar und Profil einen Ladezustand statt „Level 1 / 0 LP“.
- Today zeigt die aktiven Durchläufe aus dem Backend; Tracken und Abschließen ändern den Cache sofort, die Run-ID kommt mit der Antwort auf den Start. Ein Abschluss, während der Start noch läuft, wartet auf dessen Run-ID. Schlägt der Start fehl, zeigt der Tasks-Screen einen Hinweis; kann `GET /runs` nicht laden, zeigen Today und Journal einen Fehler mit „Erneut versuchen“ statt des Leerzustands. Der Empty-State-Bug (`length === 1`) ist behoben.
- QuestModal lädt die Quests bei jedem Öffnen aus `GET /quests` und erneut, wenn die App bei offenem Modal aus dem Hintergrund zurückkommt (Ladezustand, Fehler mit „Erneut versuchen“); Fortschritt sowie Daily- und Weekly-Reset (Kalender des Users) bestimmt der Server. Einlösen über `POST /quests/:id/claim` schreibt den neuen Fortschritt sofort in den `GET /me`-Cache; schlägt es fehl (z. B. schon auf einem anderen Gerät eingelöst), lädt die App Quests und `GET /me` neu. Ein Task-Abschluss markiert die Quests als veraltet. Den lokalen Quest-Slice gibt es nicht mehr.
- Registrierung leitet auf die existierende Route `/auth/email-verification`, nicht mehr auf `/auth/verify-email`.
- Feed: kein Platzhalter-Link `task/dasIstNurEinPlatzhalter` mehr. Task-Zeile und LP kommen aus dem Post.
- Eigene Posts liegen auf dem Server: Bild per signiertem Direkt-Upload (`POST /media/uploads`), dann `POST /posts` mit dem erledigten Durchlauf (`taskRunId`). Bis der worker das Bild geprüft hat, sieht nur der Autor den Post mit Hinweis; der Feed lädt so lange alle 5 s nach, solange der Home-Tab sichtbar ist und höchstens 2 Minuten nach dem Posten. Lehnt die Prüfung Bild oder Text ab, bleibt der Post versteckt und der Autor sieht einen Hinweis mit zwei Knöpfen: „Neu posten“ (nur innerhalb der 24 h; löscht den Post über `DELETE /posts/:id` und öffnet „Post erstellen“ mit Task und Text) und „Post löschen“ (mit Rückfrage). Veröffentlichte Posts haben weiterhin keinen Löschen-Knopf. `myPosts` im Store gibt es nicht mehr.
- Likes und Folgen liegen auf dem Server. Die App ändert die Anzeige sofort in allen geladenen Listen und springt bei einem Fehler mit Hinweis auf den zuletzt bestätigten Stand zurück. Nach dem Folgen und Entfolgen lädt der Feed neu; Posts eines entfolgten Nutzers verschwinden sofort. Freunde, fremde Profile und Feed haben Lade-, Leer- und Fehlerzustände. Mock-Posts, Mock-Profile und die lokale Liste `friends` gibt es nicht mehr (alte Stände verlieren sie beim Update).
- Profil nutzt `useProfileView` (Stammdaten und Fortschritt aus `GET /me`); Journal-Vorschau, Journal-Seite (Cursor-Paginierung) und die Historie auf der Task-Detailseite kommen aus `GET /runs?status=done`. „Profil bearbeiten“ speichert über `PATCH /me` (Name, Benutzername, Bio) und zeigt Fehler wie einen vergebenen Benutzernamen an. Ein neues Profilbild wird beim Speichern hochgeladen (`POST /media/uploads` mit `purpose: "avatar"`, dann `PATCH /me` mit `avatarMediaId`); bis der worker es verarbeitet hat, zeigt die App das gewählte Bild als Vorschau und lädt `GET /me` alle 3 s nach, höchstens 2 Minuten. Das Profilbild kommt nur vom Backend (URL oder `null`, dann die Initiale); lokal gewählte Bilder älterer App-Versionen werden beim Update verworfen.

## Backend für den MVP (Branch `mvp-backend`)

Das Backend ist nach den Architekturentscheidungen neu aufgebaut (Fastify, PostgreSQL, Drizzle, better-auth, pg-boss); Details in `backend/README.md`.
Die früher hier gelisteten Lücken sind abgedeckt:

| Bedarf | Umsetzung |
|---|---|
| Activities: Abschluss inkl. LP/XP, Journal | `POST /runs`, `POST /runs/:id/complete` (Server berechnet LP, Level, Streak), `GET /runs?status=done`, `GET /me/points` |
| Profil bearbeiten, Avatar-Upload | `PATCH /me`, `POST /media/uploads` (signierter Direkt-Upload) |
| Posts mit Bild, Feed, Likes | `POST /posts`, `GET /feed` (eigene + gefolgte, chronologisch, Cursor), `POST/DELETE /posts/:id/like` |
| Folgen, Suche, Vorschläge | `POST/DELETE /users/:id/follow`, `GET /users/:id/following`, `GET /users/by-username/:name`, `GET /users/search`, `GET /users/suggestions` |
| Quests serverseitig | `GET /quests`, `POST /quests/:id/claim` (Fortschritt aus erledigten Tasks, Daily/Weekly nach Kalender des Users) |
| Konto löschen | better-auth `deleteUser` (Kaskade über alle Daten, Dateien räumt der worker auf) |
| Offline-Fähigkeit | WatermelonDB-Sync: `GET /sync/pull`, `POST /sync/push` |

Die App meldet sich über den better-auth-Expo-Client an (Appwrite ist entfernt) und ruft nur Endpunkte auf, die das Backend hat:

| App | Endpunkt |
|---|---|
| Catalog, Task-Detail | `GET /tasks`, `GET /tasks/:id` |
| Tracken, Abschließen, Insta-Track (`hooks/useTaskActions.js`) | `POST /runs`, `POST /runs/:id/complete`, `POST /runs` mit `complete: true` |
| Today, Journal, Task-Historie | `GET /runs?status=active`, `GET /runs?status=done` (mit `taskId`) |
| Quests (QuestModal) | `GET /quests`, `POST /quests/:id/claim` |
| Profil, Profil bearbeiten | `GET /me`, `PATCH /me` |
| Home-Feed, Post erstellen | `GET /feed`, `POST /media/uploads` (+ Direkt-Upload), `POST /posts` |
| Like | `POST /posts/:id/like`, `DELETE /posts/:id/like` |
| Freunde | `GET /users/:id/following`, `GET /users/suggestions`, `GET /users/search`, `POST /users/:id/follow`, `DELETE /users/:id/follow` |
| Fremdes Profil | `GET /users/by-username/:name`, `GET /users/:id/posts` |

Noch nicht angebunden: Offline-Sync (`GET /sync/pull`, `POST /sync/push`).

## Bekannte Restpunkte

- Quest- und Task-Titel kommen in der Sprache, die der Server für den User gespeichert hat; die App meldet einen Sprachwechsel noch nicht ans Backend.
- Auf dem Gerät gespeichert (`partialize` in `store/useStore.js`) werden Login-Status, offenes Onboarding des Kontos (`needsOnboarding`, Quelle ist das Backend), Insta-Track-Einstellung und das ganze `profile`. Das Profil hält eine Kopie der Stammdaten aus `GET /me` (Offline-Rückfall). Ein Logout leert das ganze Profil; nur die Insta-Track-Einstellung bleibt.
