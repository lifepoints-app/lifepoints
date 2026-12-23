# LifePoints Backend (MVP)

Modularer Monolith in TypeScript: **Fastify 5 · PostgreSQL 16 · Drizzle ORM · better-auth · pg-boss · zod**.
Grundlage sind die „LifePoints – Architekturentscheidungen“; der Umfang folgt `MVP-SCOPE.md` (Core Loop:
Anmelden → Task tracken → abhaken → LP/XP/Level → teilen & Freunden folgen).

## Schnellstart

Hinter einer Firmen-Firewall mit SSL-Inspektion (unsicher): `NPM_CONFIG_STRICT_SSL=false` in `.env` setzen, dann `docker compose up --build`.

```bash
cd backend
docker compose up            # postgres, migrate, storage (RustFS), storage-init, api, worker, mailpit
docker compose run --rm api npm run seed   # Task-Katalog aus seed/tasks.json einspielen
```

| Dienst               | Adresse                                          |
| -------------------- | ------------------------------------------------ |
| API                  | http://localhost:6767/api/v1                     |
| Auth (better-auth)   | http://localhost:6767/api/auth/*                 |
| OpenAPI / Swagger UI | http://localhost:6767/docs (nicht in Produktion) |
| E-Mails (Mailpit)    | http://localhost:8025                            |
| S3-Speicher (RustFS) | http://localhost:9000, Konsole :9001             |

Für ein echtes Gerät im WLAN die LAN-IP in `.env` eintragen (siehe `.env.example`).

### Ohne Docker

```bash
npm install
export DATABASE_URL=postgres://lifepoints:lifepoints@localhost:5432/lifepoints  # plus Variablen aus src/config/env.ts
npm run migrate && npm run seed
npm run dev:api      # zweites Terminal: npm run dev:worker
```

### Befehle

| Befehl                           | Zweck                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run dev:api` / `dev:worker` | Prozesse mit Hot Reload (tsx)                                                                     |
| `npm run migrate` / `seed`       | Migrationen ausführen / Katalog importieren (Upsert per `slug`, fehlende Tasks werden archiviert) |
| `npm run db:generate`            | Neue Migration aus den Schemas erzeugen (`drizzle-kit generate`)                                  |
| `npm run typecheck` · `lint`     | TypeScript · ESLint                                                                               |
| `npm test`                       | Unit- und Integrationstests (Vitest)                                                              |
| `npm run test:unit`              | Nur reine Funktionen, ohne Datenbank                                                              |
| `npm run build`                  | Kompiliert nach `dist/` (Produktion: `start:api`, `start:worker`, `migrate:prod`, `seed:prod`)    |

Integrationstests brauchen einen Postgres-Server mit Rechten zum Anlegen von Datenbanken; sie legen
`lifepoints_test` frisch an: `TEST_DATABASE_URL=postgres://lifepoints:lifepoints@localhost:5432/postgres npm test`.

## Architektur

Ein Codebestand, ein Image, drei Startbefehle: **api** (HTTP), **worker** (Jobs) und **migrate** (einmalig).
Alle teilen sich PostgreSQL als einzige Datenbank; Jobs liegen über pg-boss ebenfalls in Postgres.

```
src/
  config/env.ts       Umgebungsvariablen (zod, beim Start geprüft)
  contracts/          zod-Verträge App ↔ Backend (nur von zod abhängig, später als Paket teilbar)
  db/                 Drizzle-Client, Transaktionen, Sammel-Schema
  http/               Fastify-App, Fehlerabbildung, Deps-Typ
  jobs/               pg-boss (Outbox) und Job-Handler des workers
  lib/                reine Hilfsfunktionen (Result, Datum, IDs, Pagination)
  main/               Einstiegspunkte: api, worker, migrate, seed, storage-init
  modules/<modul>/    schema.ts (eigene Tabellen) · Logik · routes.ts · index.ts (öffentliche Schnittstelle)
  test/               Integrationstests
drizzle/              versionierte Migrationen
seed/tasks.json       Task-Katalog
```

### Module (MVP)

| Modul         | Verantwortung                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| `auth`        | better-auth: Registrierung, Login, E-Mail-Bestätigung, Passwort-Reset, Google/Apple (optional), Kontolöschung |
| `users`       | Profil, einseitiges Folgen, Live-Suche (pg_trgm), Vorschläge                                                  |
| `tasks`       | Statischer Katalog (nur lesbar, Import per Skript), Übersetzungen de/en                                       |
| `runs`        | Tasks starten/abschließen/abbrechen, Prüfregeln, Tageslimits                                                  |
| `points`      | Punkte-Ledger, Kontostände, Ausgaben. **Einziges Modul, das Punkte schreibt**                                 |
| `progression` | Level (aus verdienten LP berechnet), Streaks                                                                  |
| `quests`      | Daily/Weekly-Quests (Trigger `TASK_COMPLETED`), Fortschritt aus den Runs berechnet                            |
| `social`      | Posts (Bild + Text + erledigter Task), Feed, Likes                                                            |
| `media`       | Signierte Uploads, Neukodierung/Thumbnails (sharp), Aufräumen                                                 |
| `moderation`  | Automatische Prüfung von Bildern und Texten (OpenAI Moderation, optional)                                     |
| `sync`        | WatermelonDB-Sync (`task_runs` in beide Richtungen, Katalog zum Gerät)                                        |
| `email`       | Vorlagen (de/en) und SMTP-Versand                                                                             |

### Regeln im Code

- **Funktional, ohne Klassen** (ESLint verbietet `class`). Module sind Dateien mit Funktionen.
- **Reiner Kern, Effekte am Rand.** Punkte (`points/formula.ts`), Level, Streaks, Quest-Auswertung und Prüfregeln
  (`runs/rules.ts`) sind reine Funktionen mit Unit-Tests. Funktionen mit Seiteneffekten bekommen `db`/`tx`,
  Outbox (`sql`), Uhrzeit und Speicher als Parameter. Kein DI-Container; `composeDeps` setzt alles zusammen.
- **Erwartbare Fehler als Rückgabewert** (`Result<T, E>` aus `lib/result.ts`). `withResultTransaction` rollt bei
  `{ ok: false }` zurück; `http/errors.ts` bildet Fehlercodes auf HTTP-Status ab (404/409/422/429).
- **Modulgrenzen:** Andere Module werden nur über deren `index.ts` (Default-Export-Objekt) aufgerufen, z. B.
  `import Points from "../points/index.js"` → `Points.credit(tx, …)`. Tabellen werden nur für Fremdschlüssel
  importiert. Abhängigkeiten sind azyklisch: `runs → points, progression, tasks`; `quests → runs, points`;
  `social → runs, media, users, tasks`.
- **Die Datenbank sichert die Regeln ab:** `check (lifepoints >= 0)`, ein aktiver Run pro Task und User
  (partieller Unique-Index), eindeutiger `idempotency_key` im Ledger, Trigger gegen `UPDATE` auf `point_transactions`,
  ein Post pro Run, Fremdschlüssel mit `on delete cascade` für die Kontolöschung.
- **Konventionen:** UUIDv7 als Primärschlüssel (auf dem Gerät erzeugbar), `timestamptz`, `created_at`/`updated_at`,
  Spalten in snake_case (Drizzle `casing`), Cursor-Pagination über die zeitlich sortierte ID (`limit + 1`).

### Punkte, Level, Streaks

- Abschluss: `Basispunkte der Stufe × Event-Multiplikator (MVP: 1) × New-Task-Bonus (1,2 beim ersten Abschluss)`,
  mindestens 10 LP. Die Aufschlüsselung steht im Feld `breakdown` des Ledgers.
- Gutschrift, Kontostände (`lifepoints`, `total_earned_lifepoints`, `season_lifepoints`), Streak und das
  Ereignis `task.completed` (Outbox) entstehen in **einer** Transaktion. `idempotency_key = run:<id>` verhindert doppelte Punkte.
- Level: 1.000 LP für Level 2, danach je +350 LP (`progression/level.ts`). Nicht gespeichert, XP = verdiente LP.
- Prüfregeln (`runs/rules.ts`): kein Abschluss in der Zukunft (5 Min. Toleranz), höchstens 24 h alt,
  nicht vor dem Start, max. 3 Abschlüsse pro Task und 30 insgesamt pro Tag (Zeitzone des Users).
- Streak: `streak_count` + `last_streak_day` am User; gilt beim Anzeigen als gerissen, wenn der letzte Tag vor gestern liegt.

## API (Präfix `/api/v1`, alle Routen brauchen eine bestätigte Session)

| Methode & Pfad                                         | Zweck                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `GET /tasks` · `GET /tasks/:id`                        | Katalog (`?category=`, Cursor), lokalisiert nach Profilsprache                                                |
| `POST /runs`                                           | Task starten; `complete: true` = Insta-Track; optional eigene `id` (idempotent)                               |
| `POST /runs/:id/complete` · `/abandon`                 | Abschließen (Antwort enthält `reward` mit LP, Aufschlüsselung, Level-Up, Fortschritt) / Abbrechen             |
| `GET /runs` · `GET /runs/:id`                          | Eigene Durchläufe (`?status=active` für Today, `done` für Journal, `?taskId=` für Task-Historie)              |
| `GET /quests` · `POST /quests/:id/claim`               | Quests mit Fortschritt / Belohnung einlösen (einmal pro Zeitraum)                                             |
| `GET /me` · `PATCH /me`                                | Profil inkl. Level, XP, LP, Streak, Zählern / bearbeiten (Name, Benutzername, Bio, Zeitzone, Sprache, Avatar) |
| `POST /me/onboarding`                                  | Onboarding als erledigt markieren (idempotent; `onboardingCompletedAt` in `GET /me` und in der Auth-Session)  |
| `GET /me/points`                                       | Punkte-History aus dem Ledger                                                                                 |
| `GET /users/search?q=` · `GET /users/suggestions`      | Live-Suche (Teil von Name oder Benutzername) / Vorschläge (Freunde von Freunden)                              |
| `GET /users/:id` · `GET /users/by-username/:name`      | Öffentliches Profil                                                                                           |
| `POST`/`DELETE /users/:id/follow`                      | Folgen / Entfolgen                                                                                            |
| `GET /users/:id/following` · `/followers` · `/posts`   | Listen (Cursor)                                                                                               |
| `POST /media/uploads`                                  | Signierte Upload-URL (Avatar oder Post)                                                                       |
| `POST /posts` · `GET /posts/:id` · `DELETE /posts/:id` | Post erstellen / lesen / eigenen löschen                                                                      |
| `GET /feed`                                            | Eigene und gefolgte Posts, chronologisch (Cursor)                                                             |
| `POST`/`DELETE /posts/:id/like`                        | Like setzen / entfernen                                                                                       |
| `GET /sync/pull` · `POST /sync/push`                   | WatermelonDB-Sync                                                                                             |

Die vollständige Beschreibung mit Schemas liefert `/docs` (OpenAPI aus den zod-Verträgen).

### Auth in der App (Expo)

```js
import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import { usernameClient } from "better-auth/client/plugins";
import * as SecureStore from "expo-secure-store";

export const authClient = createAuthClient({
  baseURL: "http://localhost:6767", // bzw. LAN-IP / Produktions-URL
  plugins: [expoClient({ scheme: "lifepoints", storagePrefix: "lifepoints", storage: SecureStore }), usernameClient()]
});
// Requests ans Backend: Cookie mitsenden
const headers = { Cookie: authClient.getCookie() };
```

- Registrierung `authClient.signUp.email({ name, email, password, username? })`; Bestätigungslink per E-Mail
  (`callbackURL: "lifepoints://auth/verified"`), Login erst danach. Passwort-Reset über `requestPasswordReset`.
- Kontolöschung (Pflicht für die Stores): `authClient.deleteUser()`; Daten werden per Kaskade gelöscht, Dateien räumt der worker auf.
- Profiländerungen nur über `PATCH /api/v1/me` (better-auths `/update-user` ist abgeschaltet, damit keine ungeprüften Bild-URLs gesetzt werden).

### Bild-Upload

1. `POST /media/uploads { purpose: "post" | "avatar", contentType: "image/jpeg" | "image/png" | "image/webp" }`
2. `multipart/form-data`-POST direkt an `upload.url` mit allen `upload.fields` und zuletzt `file` (max. 10 MB, vom Speicher erzwungen).
3. `POST /posts { mediaId, taskRunId, caption }` bzw. `PATCH /me { avatarMediaId }`.
4. Der worker kodiert neu (entfernt EXIF inkl. GPS), erzeugt `display.webp` und `thumb.webp`, prüft automatisch und
   veröffentlicht. Bis dahin hat der Post `status: "processing"` und ist nur für den Autor sichtbar.
   Beim Avatar meldet `GET /me` den Stand in `avatarStatus` (`processing` | `rejected` | `null`); bei `rejected` bleibt das alte Bild stehen.

### Offline-Sync (WatermelonDB)

- `GET /sync/pull?lastPulledAt=<ms>` liefert `tasks` (Listen als JSON-Strings) und eigene `task_runs`; archivierte Tasks als `deleted`.
  Auf dem Gerät `synchronize({ sendCreatedAsUpdated: true, … })` verwenden.
- `POST /sync/push` nimmt neue und geänderte `task_runs` an. Punkte (`lifepoints_awarded`) bestimmt nur der Server.
  Abschlüsse zählen nach `completed_at`. Ungültige Runs werden als `status: "rejected"` mit `reject_reason`
  gespeichert und in der Antwort (`rejected`) sowie beim nächsten Pull gemeldet. Wiederholte Pushes sind idempotent.

## Jobs (worker)

| Job              | Auslöser                                                                                  | Aufgabe                                                      |
| ---------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `email.send`     | Registrierung, Passwort-Reset                                                             | SMTP-Versand (lokal Mailpit, Produktion EU-Anbieter)         |
| `media.process`  | Post erstellt, Avatar gesetzt                                                             | Neukodieren, Thumbnail, Moderation, Veröffentlichen          |
| `media.delete`   | Post/Konto gelöscht, Avatar ersetzt/entfernt, Bild verarbeitet/abgelehnt, `media.cleanup` | Dateien entfernen                                            |
| `media.cleanup`  | täglich 03:17 (Europe/Berlin)                                                             | Nie benutzte Uploads entfernen (Dateien über `media.delete`) |
| `task.completed` | Abschluss (Outbox)                                                                        | Analytics an PostHog EU (nur mit `POSTHOG_KEY`)              |

## Abweichungen von den Architekturentscheidungen (geprüft)

| Thema               | Entscheidung im Dokument            | Umgesetzt                                                     | Grund                                                                                                                                                                                                                      |
| ------------------- | ----------------------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lokaler S3-Speicher | MinIO                               | **RustFS** (`rustfs/rustfs:1.0.7`)                            | MinIO veröffentlicht keine Docker-Images mehr (Docker Hub ohne Tags). RustFS ist S3-kompatibel, Apache-2.0, aktiv gepflegt und ein direkter Ersatz. Produktion bleibt ein beliebiger S3-kompatibler EU-Speicher.           |
| Monorepo            | pnpm + Turborepo, Paket `contracts` | npm-Paket `backend/` mit `src/contracts/`                     | Die App ist JavaScript und ein eigenes npm-Projekt; für ein einziges TS-Paket bringt Turborepo nichts. Die Verträge hängen nur von zod ab und lassen sich ohne Umbau als Paket herauslösen, sobald die App sie importiert. |
| Quests              | Teil von progression                | eigenes Modul `quests`, Fortschritt aus `task_runs` berechnet | Hält die Modulabhängigkeiten azyklisch. Kein gespeicherter Fortschritt, kein Reset-Job; Daily/Weekly folgen dem Kalender in der Zeitzone des Users.                                                                        |
| Props               | Props                               | „Likes“ (`post_likes`)                                        | Benennung wie im MVP-Scope und in der App („Herz + Like-Zahl“).                                                                                                                                                            |
| Moderation          | optional                            | eingebaut, aktiv mit `OPENAI_API_KEY`                         | Zielgruppe ab 16: Bilder, Captions, Name und Bio werden vor der Veröffentlichung geprüft. Ohne Key wird nichts gesperrt (Warnung im worker-Log).                                                                           |

Bestätigt und beibehalten: Fastify (Schema-Validierung + OpenAPI), PostgreSQL, Drizzle, better-auth (Drizzle-Adapter,
Expo-Plugin), pg-boss (Outbox), zod, sharp, signierte Direkt-Uploads, Docker Compose, Node 22.

## Bewusst nicht im MVP (Flags in der App aus)

Ligen/Saisons und `season_results`, Trophäen, Shop/Inventar/Truhen (die Ausgabe-Funktion `Points.spend` ist vorbereitet),
Communities, Events/limitierte Tasks/Jackpot, Kommentare, Chat/Realtime, Push-Benachrichtigungen, Routinen, Favoriten,
Meldungen, KI-Bewertung neuer Tasks (Spalte `factors` ist vorbereitet), Wrapped.

## Offene Punkte

- **App-Anbindung:** Die App nutzt noch Appwrite und die alten Endpunkte. Nächster Schritt: better-auth-Client (siehe oben),
  `apiRequest` auf Cookie-Header umstellen und die Hooks auf die neuen Routen mappen.
- **Level-Formel:** Die App rechnet noch mit +300 LP pro Level (`xpHelpers.js`), das Backend mit +350 laut Dokument. Die App sollte die Werte aus `GET /me` anzeigen.
- **Katalogpunkte** in `seed/tasks.json` (50/75/100 pro Stufe) sind Platzhalter, bis die Gewichtungsformel des Algorithmus feststeht.
- **Image-Größe** (~600 MB): better-auth zieht optionale Peers (drizzle-kit, vitest) in den Produktionsbaum.
- HEIC wird nicht angenommen; die App liefert JPEG (Galerie-Fotos wandelt `resolvePostImage` mit `expo-image-manipulator` um, der System-Dateidialog liefert auf iOS schon JPEG).
