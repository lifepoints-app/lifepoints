# backend/CLAUDE.md

Fastify 5 · PostgreSQL (Drizzle ORM) · better-auth · pg-boss · zod 4 · TypeScript (ESM, `nodenext`) · Vitest. Node ≥ 22.

## Commands (all from `backend/`)
- Stack (Postgres, migrate, RustFS, api, worker, Mailpit): `docker compose up`; or the root dev stack (see root CLAUDE.md).
- Seed task catalog: `docker compose run --rm api npm run seed`
- Dev without container: `npm run dev:api` / `npm run dev:worker` (needs env from `src/config/env.ts`)
- Build: `npm run build`
- Lint: `npm run lint`
- Typecheck: `npm run typecheck`
- Unit tests (no DB): `npm run test:unit`
- All tests incl. integration (Postgres from the Docker stack running):
  `TEST_DATABASE_URL=postgres://lifepoints:lifepoints@localhost:5432/postgres npm test`
- Storage tests against RustFS from the Docker stack: add `TEST_S3_ENDPOINT=http://localhost:9000`; without it (also in CI) `src/test/storage.int.test.ts` is skipped.
- Single test: `npx vitest run src/modules/runs/rules.test.ts`
- New migration after schema change: `npm run db:generate`; apply: `npm run migrate`
- Minimal check after every code change: `npm run lint && npm run typecheck && npm run test:unit`; add the integration run when routes, DB or jobs changed.

## Architecture & reference patterns
- Entry points: `src/main/` (`api.ts`, `worker.ts`, `migrate.ts`, `seed.ts`); dependency wiring in `src/main/compose.ts` (`composeDeps`), no DI container.
- Module layout `src/modules/<name>/`: `schema.ts` (own tables) · logic files · `routes.ts` · `index.ts` (default-exported public API object). Reference module: `src/modules/runs/`.
  - Public API: `src/modules/runs/index.ts`
  - Route with zod schemas + `withResultTransaction` + `sendError`: `src/modules/runs/routes.ts`
  - Pure rules + unit test: `src/modules/runs/rules.ts`, `rules.test.ts`
  - DTO mapping: `src/modules/runs/dto.ts`
- Request/response schemas: `src/contracts/<domain>.ts` (depend only on zod); register routes in `src/http/app.ts`.
- Expected errors: `Result` from `src/lib/result.ts` (`ok()` / `err()`); transaction that rolls back on `{ ok: false }`: `withResultTransaction` in `src/db/client.ts`.
- Pagination: `toPage` in `src/lib/pagination.ts` (load `limit + 1`, cursor = UUIDv7 id).
- Jobs/outbox: `src/jobs/queue.ts` (send inside the same transaction), handlers in `src/jobs/handlers.ts`.
- Integration tests: `src/test/app.int.test.ts` with `createTestApp` from `src/test/helpers.ts` (`setNow`, in-memory storage, captured jobs `sent`).
- Pure core with unit tests: `points/formula.ts`, `progression/level.ts`, `progression/streak.ts`, `quests/catalog.ts`, `runs/rules.ts`.

## Hard constraints
- NEVER import another module's internals: cross-module calls only via its `index.ts` default object (`import Runs from "../runs/index.js"` → `Runs.startRun(...)`); types via `import type`. Foreign tables only for FK references.
- NEVER create import cycles between modules (`import type` included); `src/test/module-graph.test.ts` fails on any cycle. If a module needs a function from a module that already depends on it, pass the function in from `src/http/app.ts` (example: `UserRoutePorts` in `users/routes.ts`) instead of importing it.
- NEVER write points outside the `points` module; the ledger `point_transactions` is append-only with a unique `idempotency_key`.
- NEVER throw for expected failures; return `err("snake_case_code")` and map the code in `src/http/errors.ts`.
- NEVER read the clock in business rules (runs, points, streaks, quests); take `now` (and `db`/`tx`, `sql`, `storage`) as parameters so tests can pin time via `setNow`.
- NEVER edit generated files in `drizzle/` by hand; change `schema.ts` and run `npm run db:generate`.
- IMPORTANT: relative imports need the `.js` extension; there is no path alias.
- IMPORTANT: primary keys are UUIDv7, timestamps `timestamptz`, columns snake_case via Drizzle `casing` (write camelCase in TS).
## Pitfalls
- `*.int.test.ts` need a reachable Postgres (`TEST_DATABASE_URL`, default localhost:5432); `src/test/globalSetup.ts` force-drops and recreates DB `lifepoints_test`, tests run serially.
- Dev compose uses `postgres:16`, CI uses `postgres:17`: avoid version-specific SQL.
- Env vars are validated with zod at startup (`src/config/env.ts`); a new variable must be added there and to `.env.example`.
- `/api/auth/*` bypasses Fastify body parsing (`src/modules/auth/http.ts`); do not register app routes under that prefix.
- Seeding upserts by `slug` and archives tasks missing from `seed/tasks.json`.
