import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { expect } from "vitest";

import { parseEnv } from "../config/env.js";
import { users } from "../db/schema.js";
import { buildApp } from "../http/app.js";
import type { App, Deps } from "../http/deps.js";
import { createHandlers, type Handlers } from "../jobs/handlers.js";
import { type JobName, type JobPayloads, type Jobs, type SendJob, startJobs } from "../jobs/queue.js";
import { composeDeps } from "../main/compose.js";
import type { SendMail } from "../modules/email/index.js";
import Media from "../modules/media/index.js";
import type { Moderate } from "../modules/moderation/index.js";

export type SentJob = { readonly name: JobName; readonly data: JobPayloads[JobName] };

export type TestApp = {
  readonly app: App;
  readonly deps: Deps;
  readonly sent: SentJob[];
  readonly boss: Jobs["boss"];
  readonly storage: ReturnType<typeof Media.createMemoryStorage>;
  readonly handlers: Handlers;
  readonly setNow: (d: Date | null) => void;
  // Ersetzt die Test-Moderation für API und worker; null stellt den Standard wieder her
  readonly setModerate: (m: Moderate | null) => void;
  readonly close: () => Promise<void>;
};

export const createTestApp = async (opts: { readonly sendMail?: SendMail } = {}): Promise<TestApp> => {
  const env = parseEnv({
    ...process.env,
    NODE_ENV: "test",
    BETTER_AUTH_URL: "http://localhost:6767",
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    MEDIA_PUBLIC_URL: "http://media.test"
  });
  const jobs = await startJobs(env.DATABASE_URL, { supervise: false });
  const sent: SentJob[] = [];
  // Echte pg-boss-Jobs (Outbox in der Transaktion) und zusätzlich mitschreiben, um sie im Test zu prüfen
  const send: SendJob = async (name, data, via) => {
    await jobs.send(name, data, via);
    sent.push({ name, data });
  };
  const storage = Media.createMemoryStorage();
  let fixedNow: Date | null = null;
  const base = composeDeps(env, { send, storage });
  // Test-Moderation: sperrt Texte mit „verboten“
  const defaultModerate: Moderate = async ({ text }) =>
    text?.includes("verboten") ? { flagged: true, categories: ["harassment"] } : { flagged: false, categories: [] };
  let currentModerate = defaultModerate;
  const moderate: Moderate = (input) => currentModerate(input);
  const deps: Deps = { ...base, moderate, now: () => fixedNow ?? new Date() };
  const app = await buildApp(deps);
  const handlers = createHandlers({
    env,
    database: deps.database,
    send,
    storage,
    sendMail: opts.sendMail ?? (async () => undefined),
    moderate,
    fetch
  });
  return {
    app,
    deps,
    sent,
    boss: jobs.boss,
    storage,
    handlers,
    setNow: (d) => {
      fixedNow = d;
    },
    setModerate: (m) => {
      currentModerate = m ?? defaultModerate;
    },
    close: async () => {
      await app.close();
      await jobs.stop();
      await deps.database.pool.end();
    }
  };
};

// Liest die angelegten Jobs aus der Tabelle von pg-boss, so wie der worker sie vorfindet. `refs` grenzt sie über
// Werte in den Nutzdaten ein (Medien-ID, Adresse, …), denn alle Tests teilen sich die Tabelle.
export const jobsFor = async <N extends JobName>(
  t: TestApp,
  name: N,
  ...refs: readonly string[]
): Promise<readonly JobPayloads[N][]> => {
  const { rows } = await t.deps.database.db.execute<{ data: JobPayloads[N] }>(
    sql`select data from pgboss.job where name = ${name} order by created_on`
  );
  return rows.map((row) => row.data).filter((data) => refs.every((ref) => JSON.stringify(data).includes(ref)));
};

// Startet den Handler mit dem angelegten Job statt mit selbst gebauten Daten: Ohne Job schlägt der Test fehl.
export const runJob = async (t: TestApp, name: JobName, ...refs: readonly string[]): Promise<void> => {
  const jobs = await jobsFor(t, name, ...refs);
  expect(jobs, `Jobs ${name} für ${refs.join(", ")}`).toHaveLength(1);
  await (t.handlers[name] as (data: JobPayloads[JobName]) => Promise<void>)(jobs[0]!);
};

// Arbeitet alle Lösch-Jobs zu einem Medium ab: Verarbeitung und Löschen legen je einen eigenen an.
export const runDeleteJobs = async (t: TestApp, mediaId: string): Promise<void> => {
  for (const data of await jobsFor(t, "media.delete", mediaId)) await t.handlers["media.delete"](data);
};

let counter = 0;

export type TestUser = {
  readonly id: string;
  readonly email: string;
  readonly cookie: string;
  readonly name: string;
  // Eigene Adresse je Konto: Rate Limits zählen pro IP, sonst teilen sich alle Tests ein Limit
  readonly ip: string;
};

export const cookieFrom = (setCookie: string | string[] | undefined): string =>
  (Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : []).map((c) => c.split(";")[0]).join("; ");

// Registriert einen User über better-auth, bestätigt die E-Mail direkt in der Datenbank und meldet ihn an.
export const signUp = async (
  t: TestApp,
  opts: { name?: string; username?: string; timezone?: string } = {}
): Promise<TestUser> => {
  counter += 1;
  const email = `user${counter}-${Date.now()}@example.com`;
  const name = opts.name ?? `Test User ${counter}`;
  const password = "sehr-geheim-123";
  const ip = `10.0.${counter >> 8}.${counter & 255}`;
  const res = await t.app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: { "content-type": "application/json", origin: "http://localhost:6767" },
    payload: { name, email, password, ...(opts.username ? { username: opts.username } : {}) }
  });
  if (res.statusCode !== 200) throw new Error(`sign-up ${res.statusCode}: ${res.body}`);
  await t.deps.database.db
    .update(users)
    .set({ emailVerified: true, ...(opts.timezone ? { timezone: opts.timezone } : {}) })
    .where(eq(users.email, email));
  const login = await t.app.inject({
    method: "POST",
    url: "/api/auth/sign-in/email",
    headers: { "content-type": "application/json", origin: "http://localhost:6767" },
    payload: { email, password }
  });
  if (login.statusCode !== 200) throw new Error(`sign-in ${login.statusCode}: ${login.body}`);
  const [row] = await t.deps.database.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  return { id: row!.id, email, cookie: cookieFrom(login.headers["set-cookie"]), name, ip };
};

export const api = (t: TestApp, user: TestUser | null) => {
  const call = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) => {
    const res = await t.app.inject({
      method,
      url: `/api/v1${url}`,
      ...(user ? { remoteAddress: user.ip } : {}),
      headers: {
        ...(user ? { cookie: user.cookie } : {}),
        ...(payload !== undefined ? { "content-type": "application/json" } : {})
      },
      ...(payload !== undefined ? { payload: JSON.stringify(payload) } : {})
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Testantworten werden per expect geprüft
    return { status: res.statusCode, body: res.body ? (JSON.parse(res.body) as any) : null };
  };
  return {
    get: (url: string) => call("GET", url),
    post: (url: string, payload: unknown = {}) => call("POST", url, payload),
    patch: (url: string, payload: unknown) => call("PATCH", url, payload),
    del: (url: string) => call("DELETE", url)
  };
};

export const testJpeg = (): Promise<Buffer> =>
  sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 85, g: 224, b: 172 } } })
    .jpeg()
    .withMetadata({ exif: { IFD0: { Copyright: "geheim" } } })
    .toBuffer();
