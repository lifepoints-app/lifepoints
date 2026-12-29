import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { media, pointTransactions, sessions, taskRuns, tasks, users } from "../db/schema.js";
import { buildApp } from "../http/app.js";
import type { JobPayloads } from "../jobs/queue.js";
import { scheduleJobs } from "../jobs/register.js";
import { newId } from "../lib/ids.js";
import Moderation, { type Moderate } from "../modules/moderation/index.js";
import { NEW_TASK_BONUS } from "../modules/points/formula.js";
import {
  api,
  cookieFrom,
  createTestApp,
  jobsFor,
  runDeleteJobs,
  runJob,
  signUp,
  type TestApp,
  testJpeg,
  type TestUser
} from "./helpers.js";

let t: TestApp;
let taskIds: { slug: string; id: string; lifepoints: number; points: { easy: number; middle: number; hard: number } }[];

beforeAll(async () => {
  t = await createTestApp();
  const u = await signUp(t);
  const res = await api(t, u).get("/tasks?limit=200");
  taskIds = res.body.data;
});
afterAll(async () => t?.close());

const task = (i: number) => taskIds[i]!;

const upload = async (user: TestUser, purpose: "post" | "avatar") => {
  const res = await api(t, user).post("/media/uploads", { purpose, contentType: "image/jpeg" });
  expect(res.status).toBe(201);
  // Upload direkt in den Speicher simulieren
  t.storage.objects.set(res.body.upload.fields.key, await testJpeg());
  return res.body.mediaId as string;
};

const createPost = async (author: TestUser, taskIndex: number, caption = "") => {
  const { run } = (await api(t, author).post("/runs", { taskId: task(taskIndex).id, complete: true })).body;
  const mediaId = await upload(author, "post");
  const res = await api(t, author).post("/posts", { mediaId, taskRunId: run.id, caption });
  expect(res.status).toBe(201);
  return { id: res.body.id as string, mediaId };
};

// Lässt den nächsten Löschaufruf an den Speicher einmal scheitern
const failStorageRemove = () => {
  const storage = t.storage as { remove: TestApp["storage"]["remove"] };
  const original = storage.remove;
  storage.remove = async () => {
    storage.remove = original;
    throw new Error("speicher nicht erreichbar");
  };
};

// Führt die Lösch-Jobs aus, die während der Aktion angelegt wurden (sonst macht das der worker)
const withDeleteJobs = async (action: () => Promise<unknown>) => {
  const start = t.sent.length;
  await action();
  for (const job of t.sent.slice(start)) {
    if (job.name === "media.delete") await t.handlers["media.delete"](job.data as JobPayloads["media.delete"]);
  }
};

// Öffentlich abrufbar ist nur, was unter media/ liegt
const publicFilesOf = (user: TestUser) =>
  [...t.storage.objects.keys()].filter((key) => key.startsWith(`media/${user.id}/`));

describe("auth", () => {
  // Fordert einen Passwort-Reset an und liest den Token aus der verschickten Mail
  const requestResetToken = async (email: string) => {
    const request = await t.app.inject({
      method: "POST",
      url: "/api/auth/request-password-reset",
      headers: { "content-type": "application/json", origin: "http://localhost:6767" },
      payload: { email, redirectTo: "http://localhost:8081/auth/reset-password" }
    });
    expect(request.statusCode).toBe(200);
    // Die Bestätigungsmail der Registrierung geht an dieselbe Adresse, daher nach dem Reset-Link suchen
    return t.sent
      .filter((j) => j.name === "email.send" && (j.data as { to: string }).to === email)
      .map((j) => (j.data as { text: string }).text.match(/reset-password\/([^?\s]+)/)?.[1])
      .find(Boolean)!;
  };

  it("verlangt eine Session", async () => {
    expect((await api(t, null).get("/me")).status).toBe(401);
  });

  // Der Login lässt unbestätigte Konten nicht herein. Eine schon bestehende Session muss aber ebenfalls gesperrt sein.
  it("sperrt eine bestehende Session, solange die E-Mail nicht bestätigt ist", async () => {
    const u = await signUp(t);
    const setVerified = (emailVerified: boolean) =>
      t.deps.database.db.update(users).set({ emailVerified }).where(eq(users.id, u.id));
    const denied = { status: 403, body: { error: "email_not_verified" } };

    await setVerified(false);
    expect(await api(t, u).get("/me")).toMatchObject(denied);
    expect(await api(t, u).post("/runs", { taskId: task(0).id })).toMatchObject(denied);

    // Gegenprobe: dieselbe Session gilt nach der Bestätigung, und der abgelehnte Start hat nichts angelegt
    await setVerified(true);
    expect((await api(t, u).get("/me")).status).toBe(200);
    expect((await api(t, u).get("/runs")).body.data).toEqual([]);
  });

  // Das Rate Limit von better-auth zählt pro Adresse. In Tests ist es aus; die Session speichert dieselbe Adresse.
  it("ermittelt die Adresse des Clients selbst, statt einem mitgeschickten Header zu glauben", async () => {
    const u = await signUp(t);
    const login = await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      remoteAddress: "10.9.9.9",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:6767",
        "x-lifepoints-client-ip": "6.6.6.6",
        "x-forwarded-for": "7.7.7.7"
      },
      payload: { email: u.email, password: "sehr-geheim-123" }
    });
    expect(login.statusCode).toBe(200);
    const [session] = await t.deps.database.db
      .select({ ip: sessions.ipAddress })
      .from(sessions)
      .where(eq(sessions.token, login.json<{ token: string }>().token));
    expect(session).toEqual({ ip: "10.9.9.9" });
  });

  it("verschickt eine Bestätigungsmail und lässt unbestätigte Konten nicht herein", async () => {
    const email = `neu-${Date.now()}@example.com`;
    const headers = { "content-type": "application/json", origin: "http://localhost:6767" };
    const signUpRes = await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-up/email",
      headers,
      payload: { name: "Neu", email, password: "sehr-geheim-123" }
    });
    expect(signUpRes.statusCode).toBe(200);
    const mail = t.sent.find((j) => j.name === "email.send" && (j.data as { to: string }).to === email);
    expect(mail).toBeDefined();
    const login = await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers,
      payload: { email, password: "sehr-geheim-123" }
    });
    expect(login.statusCode).toBe(403);

    // Link aus der Mail öffnen → bestätigt und meldet an
    const link = new URL((mail!.data as { text: string }).text.match(/https?:\/\/\S+/)![0]);
    const verify = await t.app.inject({ method: "GET", url: `${link.pathname}${link.search}` });
    expect([200, 302]).toContain(verify.statusCode);
    const [row] = await t.deps.database.db
      .select({ v: users.emailVerified, username: users.username })
      .from(users)
      .where(eq(users.email, email));
    expect(row!.v).toBe(true);
    // Ohne Angabe wird ein Benutzername vergeben
    expect(row!.username).toMatch(/^neu\d+$/);
  });

  it("lehnt beim Passwort-Reset das bisherige Passwort ab", async () => {
    const u = await signUp(t);
    const headers = { "content-type": "application/json", origin: "http://localhost:6767" };
    const token = await requestResetToken(u.email);
    const reset = (newPassword: string) =>
      t.app.inject({ method: "POST", url: "/api/auth/reset-password", headers, payload: { newPassword, token } });

    const same = await reset("sehr-geheim-123");
    expect(same.statusCode).toBe(400);
    expect(same.json()).toMatchObject({ code: "PASSWORD_REUSED" });

    // Der Link bleibt gültig, ein anderes Passwort klappt
    expect((await reset("ganz-neues-passwort-456")).statusCode).toBe(200);
  });

  // Wer das Passwort zurücksetzt, will fremde Zugriffe loswerden: Alle Geräte müssen sich neu anmelden
  it("beendet beim Passwort-Reset alle bestehenden Sessions", async () => {
    const u = await signUp(t);
    const bystander = await signUp(t);
    const signIn = (password: string) =>
      t.app.inject({
        method: "POST",
        url: "/api/auth/sign-in/email",
        headers: { "content-type": "application/json", origin: "http://localhost:6767" },
        payload: { email: u.email, password }
      });
    const secondDevice = { ...u, cookie: cookieFrom((await signIn("sehr-geheim-123")).headers["set-cookie"]) };
    expect((await api(t, u).get("/me")).status).toBe(200);
    expect((await api(t, secondDevice).get("/me")).status).toBe(200);

    const reset = await t.app.inject({
      method: "POST",
      url: "/api/auth/reset-password",
      headers: { "content-type": "application/json", origin: "http://localhost:6767" },
      payload: { newPassword: "ganz-neues-passwort-456", token: await requestResetToken(u.email) }
    });
    expect(reset.statusCode).toBe(200);

    expect((await api(t, u).get("/me")).status).toBe(401);
    expect((await api(t, secondDevice).get("/me")).status).toBe(401);
    expect((await api(t, bystander).get("/me")).status).toBe(200);

    expect((await signIn("sehr-geheim-123")).statusCode).toBe(401);
    const fresh = await signIn("ganz-neues-passwort-456");
    expect(fresh.statusCode).toBe(200);
    const newSession = { ...u, cookie: cookieFrom(fresh.headers["set-cookie"]) };
    expect((await api(t, newSession).get("/me")).status).toBe(200);
  });

  it("lehnt beim Passwort-Ändern das aktuelle Passwort als neues ab", async () => {
    const u = await signUp(t);
    const headers = { "content-type": "application/json", origin: "http://localhost:6767", cookie: u.cookie };
    const change = (newPassword: string) =>
      t.app.inject({
        method: "POST",
        url: "/api/auth/change-password",
        headers,
        payload: { currentPassword: "sehr-geheim-123", newPassword }
      });

    const same = await change("sehr-geheim-123");
    expect(same.statusCode).toBe(400);
    expect(same.json()).toMatchObject({ code: "PASSWORD_REUSED" });

    expect((await change("ganz-neues-passwort-456")).statusCode).toBe(200);
  });

  it("meldet eine bereits registrierte E-Mail und verschickt keine zweite Mail", async () => {
    const email = `doppelt-${Date.now()}@example.com`;
    const headers = { "content-type": "application/json", origin: "http://localhost:6767" };
    const signUp = (address: string) =>
      t.app.inject({
        method: "POST",
        url: "/api/auth/sign-up/email",
        headers,
        payload: { name: "Doppelt", email: address, password: "sehr-geheim-123" }
      });
    expect((await signUp(email)).statusCode).toBe(200);

    // Auch mit anderer Groß-/Kleinschreibung
    const second = await signUp(email.toUpperCase());
    expect(second.statusCode).toBe(422);
    expect(second.json()).toMatchObject({ code: "USER_ALREADY_EXISTS" });
    const mails = t.sent.filter((j) => j.name === "email.send" && (j.data as { to: string }).to === email);
    expect(mails).toHaveLength(1);
  });
});

describe("runs, punkte und level", () => {
  it("startet, verhindert Doppelstart und vergibt beim Abschluss serverseitig Punkte", async () => {
    const u = await signUp(t);
    const a = api(t, u);
    const tk = task(0);
    const started = await a.post("/runs", { taskId: tk.id });
    expect(started.status).toBe(201);
    expect(started.body.run.status).toBe("active");
    expect((await a.post("/runs", { taskId: tk.id })).status).toBe(409);
    expect((await a.get("/runs?status=active")).body.data).toHaveLength(1);

    const done = await a.post(`/runs/${started.body.run.id}/complete`, {});
    expect(done.status).toBe(200);
    const expected = Math.round(tk.lifepoints * NEW_TASK_BONUS);
    expect(done.body.reward).toMatchObject({
      lifepoints: expected,
      breakdown: { newTaskBonus: NEW_TASK_BONUS },
      progress: { lifepoints: expected, streak: 1, level: 1 }
    });
    expect(done.body.run).toMatchObject({ status: "done", lifepointsAwarded: expected });

    // Wiederholter Abschluss: keine doppelten Punkte
    const again = await a.post(`/runs/${started.body.run.id}/complete`, {});
    expect(again.status).toBe(200);
    expect(again.body.reward).toBeNull();
    const me = await a.get("/me");
    expect(me.body.progress.lifepoints).toBe(expected);
    expect(me.body.counts.completedTasks).toBe(1);

    // Zweiter Abschluss desselben Tasks: ohne New-Task-Bonus
    const insta = await a.post("/runs", { taskId: tk.id, complete: true });
    expect(insta.body.reward.lifepoints).toBe(tk.lifepoints);

    const history = await a.get("/me/points");
    expect(history.body.data.map((e: { amount: number }) => e.amount)).toEqual([tk.lifepoints, expected]);

    // Outbox: Ereignis wurde als Job gespeichert
    const jobs = await t.deps.database.db.execute(
      sql`select count(*)::int as n from pgboss.job where name = 'task.completed' and data->>'userId' = ${u.id}`
    );
    expect((jobs.rows[0] as { n: number }).n).toBe(2);
  });

  it("Insta-Track auf einen bereits aktiven Task schließt diesen Durchlauf ab statt 409", async () => {
    const u = await signUp(t);
    const a = api(t, u);
    const tk = task(1);
    const started = await a.post("/runs", { taskId: tk.id });
    expect(started.status).toBe(201);

    const insta = await a.post("/runs", { taskId: tk.id, complete: true });
    expect(insta.status).toBe(201);
    expect(insta.body.run).toMatchObject({ id: started.body.run.id, status: "done" });
    expect(insta.body.reward.lifepoints).toBeGreaterThan(0);
    expect((await a.get("/runs?status=active")).body.data).toHaveLength(0);
  });

  it("prüft Tageslimits und Zeitstempel", async () => {
    const u = await signUp(t);
    const a = api(t, u);
    const tk = task(1);
    for (let i = 0; i < 3; i += 1) expect((await a.post("/runs", { taskId: tk.id, complete: true })).status).toBe(201);
    const limited = await a.post("/runs", { taskId: tk.id, complete: true });
    expect(limited).toMatchObject({ status: 429, body: { error: "daily_task_limit_reached" } });
    // Abgelehnter Insta-Track hinterlässt keinen aktiven Durchlauf
    expect((await a.get("/runs?status=active")).body.data).toHaveLength(0);

    const started = await a.post("/runs", { taskId: task(2).id });
    const future = await a.post(`/runs/${started.body.run.id}/complete`, {
      completedAt: new Date(Date.now() + 3_600_000).toISOString()
    });
    expect(future).toMatchObject({ status: 422, body: { error: "completed_in_future" } });
    expect((await a.post(`/runs/${started.body.run.id}/abandon`)).body.status).toBe("abandoned");
    expect((await a.post(`/runs/${started.body.run.id}/complete`, {})).body.error).toBe("run_not_active");

    // Gesamtlimit: mit den 3 Abschlüssen von oben 30 am Tag, der 31. scheitert auch mit einem noch nicht erledigten Task
    for (let i = 3; i < 12; i += 1) {
      for (let n = 0; n < 3; n += 1) {
        expect((await a.post("/runs", { taskId: task(i).id, complete: true })).status).toBe(201);
      }
    }
    expect(await a.post("/runs", { taskId: task(12).id, complete: true })).toMatchObject({
      status: 429,
      body: { error: "daily_limit_reached" }
    });
  });

  // Ein zweites Konto kennt die Run-ID, darf den Durchlauf aber weder verändern noch von seiner Existenz erfahren
  it.each([
    ["abschließen", "complete"],
    ["abbrechen", "abandon"]
  ])("lässt fremde Durchläufe nicht %s", async (_label, action) => {
    const owner = api(t, await signUp(t));
    const stranger = api(t, await signUp(t));
    const { run } = (await owner.post("/runs", { taskId: task(0).id })).body;

    expect(await stranger.post(`/runs/${run.id}/${action}`)).toMatchObject({
      status: 404,
      body: { error: "run_not_found" }
    });
    expect((await owner.get("/runs")).body.data).toEqual([expect.objectContaining({ id: run.id, status: "active" })]);
    for (const account of [owner, stranger]) {
      expect((await account.get("/me")).body).toMatchObject({
        progress: { lifepoints: 0 },
        counts: { completedTasks: 0 }
      });
    }

    // Gegenprobe: derselbe Aufruf klappt für den Besitzer
    expect((await owner.post(`/runs/${run.id}/${action}`)).status).toBe(200);
  });

  // Eine App mit altem Katalog bietet den Task noch an
  it("nimmt für archivierte Tasks weder Start noch Insta-Track an", async () => {
    const a = api(t, await signUp(t));
    const archived = { id: newId(), slug: `archiviert-${Date.now()}`, archivedAt: new Date() };
    await t.deps.database.db.insert(tasks).values({
      ...archived,
      title: "Archiviert",
      description: "Nicht mehr im Katalog",
      categories: ["test"],
      pointsEasy: 10,
      pointsMiddle: 20,
      pointsHard: 30
    });

    for (const complete of [false, true]) {
      expect(await a.post("/runs", { taskId: archived.id, complete })).toMatchObject({
        status: 422,
        body: { error: "task_archived" }
      });
    }
    expect((await a.get("/runs")).body.data).toEqual([]);
    expect((await a.get("/me")).body.progress.lifepoints).toBe(0);
  });

  it("gibt den New-Task-Bonus, solange man den Task selbst noch nie erledigt hat", async () => {
    const tk = task(9);
    const bonusFor = async (user: ReturnType<typeof api>) =>
      (await user.post("/runs", { taskId: tk.id, complete: true })).body.reward.breakdown.newTaskBonus;
    const first = api(t, await signUp(t));
    expect(await bonusFor(first)).toBe(NEW_TASK_BONUS);

    // Weder der Abschluss eines anderen Kontos noch ein eigener abgebrochener Durchlauf zählt
    const second = api(t, await signUp(t));
    const { run } = (await second.post("/runs", { taskId: tk.id })).body;
    expect((await second.post(`/runs/${run.id}/abandon`)).status).toBe(200);
    expect(await bonusFor(second)).toBe(NEW_TASK_BONUS);
    expect(await bonusFor(second)).toBe(1);
  });

  // Tageslimits und Streaks hängen an diesem Tag
  it.each([
    ["kurz nach Mitternacht in Berlin", "Europe/Berlin", "2026-12-10T23:30:00Z", "2026-12-11"],
    ["am Vorabend in Los Angeles", "America/Los_Angeles", "2026-12-11T05:00:00Z", "2026-12-10"]
  ])("bucht einen Abschluss auf den Kalendertag des Users: %s", async (_label, timezone, completedAt, day) => {
    const a = api(t, await signUp(t, { timezone }));
    try {
      t.setNow(new Date(completedAt));
      const { run } = (await a.post("/runs", { taskId: task(10).id })).body;
      // Der Abschluss kommt erst zwölf Stunden später an (offline erledigt): Es zählt trotzdem der Tag des Abschlusses
      t.setNow(new Date(Date.parse(completedAt) + 12 * 3_600_000));
      const res = await a.post(`/runs/${run.id}/complete`, { completedAt });
      expect(res.status).toBe(200);
      expect(res.body.run.completedOn).toBe(day);
    } finally {
      t.setNow(null);
    }
  });

  it("zählt Streaks über Tage und berechnet Level aus den verdienten LP", async () => {
    const u = await signUp(t, { timezone: "Europe/Berlin" });
    const a = api(t, u);
    t.setNow(new Date("2026-11-26T10:00:00Z"));
    await a.post("/runs", { taskId: task(3).id, complete: true });
    t.setNow(new Date("2026-11-27T10:00:00Z"));
    const day2 = await a.post("/runs", { taskId: task(4).id, complete: true });
    expect(day2.body.reward.progress.streak).toBe(2);
    t.setNow(new Date("2026-11-30T10:00:00Z"));
    expect((await a.get("/me")).body.progress.streak).toBe(0);
    t.setNow(null);

    await t.deps.database.db.update(users).set({ totalEarnedLifepoints: 990 }).where(eq(users.id, u.id));
    const up = await a.post("/runs", { taskId: task(5).id, complete: true });
    expect(up.body.reward.leveledUp).toBe(true);
    expect(up.body.reward.progress.level).toBe(2);
  });

  // Journal und Task-Historie: neueste Abschlüsse zuerst. Ein lange gelaufener, gerade abgeschlossener Durchlauf
  // (älteste ID) steht auf Seite 1, nicht hinter später gestarteten.
  it("sortiert erledigte Durchläufe nach dem Abschluss und blättert per Cursor weiter", async () => {
    const u = await signUp(t);
    const a = api(t, u);
    t.setNow(new Date("2026-12-01T08:00:00Z"));
    const longRun = await a.post("/runs", { taskId: task(6).id });
    t.setNow(new Date("2026-12-01T09:00:00Z"));
    const first = await a.post("/runs", { taskId: task(7).id, complete: true });
    t.setNow(new Date("2026-12-01T10:00:00Z"));
    const second = await a.post("/runs", { taskId: task(8).id, complete: true });
    t.setNow(new Date("2026-12-01T11:00:00Z"));
    await a.post(`/runs/${longRun.body.run.id}/complete`, {});
    t.setNow(null);

    const page1 = await a.get("/runs?status=done&limit=2");
    expect(page1.body.data.map((r: { id: string }) => r.id)).toEqual([longRun.body.run.id, second.body.run.id]);
    expect(page1.body.pagination).toMatchObject({ hasNextPage: true, nextCursor: second.body.run.id });

    const page2 = await a.get(`/runs?status=done&limit=2&cursor=${page1.body.pagination.nextCursor}`);
    expect(page2.body.data.map((r: { id: string }) => r.id)).toEqual([first.body.run.id]);
    expect(page2.body.pagination).toEqual({ hasNextPage: false, nextCursor: null });

    // Cursor eines fremden Durchlaufs liefert nichts aus dessen Konto
    const other = api(t, await signUp(t));
    expect((await other.get(`/runs?status=done&cursor=${second.body.run.id}`)).body.data).toEqual([]);
  });

  it("hält das Ledger unveränderlich und Kontostände nie negativ", async () => {
    const u = await signUp(t);
    await api(t, u).post("/runs", { taskId: task(6).id, complete: true });
    await expect(
      t.deps.database.db.update(pointTransactions).set({ amount: 1 }).where(eq(pointTransactions.userId, u.id))
    ).rejects.toThrow();
    await expect(t.deps.database.db.update(users).set({ lifepoints: -1 }).where(eq(users.id, u.id))).rejects.toThrow();
  });
});

describe("quests", () => {
  it("zeigt den Fortschritt und lässt erfüllte Quests genau einmal einlösen", async () => {
    const u = await signUp(t);
    const a = api(t, u);
    const daily = () => a.get("/quests").then((r) => r.body.data.find((q: { id: string }) => q.id === "q_daily_01"));
    expect(await daily()).toMatchObject({ progress: 0, completed: false, claimed: false });
    expect((await a.post("/quests/q_daily_01/claim")).body.error).toBe("quest_not_completed");
    await a.post("/runs", { taskId: task(0).id, complete: true });
    await a.post("/runs", { taskId: task(1).id, complete: true });
    expect(await daily()).toMatchObject({ progress: 2, completed: true, claimed: false });
    const before = (await a.get("/me")).body.progress.lifepoints;
    const claim = await a.post("/quests/q_daily_01/claim");
    expect(claim.status).toBe(200);
    expect(claim.body.progress.lifepoints).toBe(before + 50);
    expect((await a.post("/quests/q_daily_01/claim")).status).toBe(409);
    expect(await daily()).toMatchObject({ claimed: true });
  });
});

describe("offline-sync (WatermelonDB)", () => {
  it("liefert Katalog und Durchläufe und übernimmt Offline-Abschlüsse genau einmal", async () => {
    const u = await signUp(t);
    const a = api(t, u);
    // Katalog liegt länger zurück als das Überlappungsfenster des Pulls
    await t.deps.database.db.execute(sql`update tasks set updated_at = now() - interval '1 hour'`);
    const first = await a.get("/sync/pull");
    expect(first.body.changes.tasks.created.length).toBe(taskIds.length);
    expect(typeof first.body.changes.tasks.created[0].categories).toBe("string");

    const now = Date.now();
    const runId = "019ad2c4-0000-7000-8000-000000000001".replace("0001", String(now).slice(-4));
    const record = {
      id: runId,
      task_id: task(7).id,
      status: "done",
      started_at: now - 600_000,
      completed_at: now - 300_000
    };
    const pushBody = {
      changes: { task_runs: { created: [record], updated: [], deleted: [] } },
      lastPulledAt: first.body.timestamp
    };
    expect((await a.post("/sync/push", pushBody)).body.rejected).toEqual([]);
    expect((await a.post("/sync/push", pushBody)).body.rejected).toEqual([]);
    const me = await a.get("/me");
    expect(me.body.counts.completedTasks).toBe(1);
    const ledger = await t.deps.database.db.select().from(pointTransactions).where(eq(pointTransactions.userId, u.id));
    expect(ledger).toHaveLength(1);

    // Zu alter Abschluss: abgelehnt, Server-Stand kommt beim nächsten Pull
    const oldId = runId.slice(0, -4) + "9999";
    const old = {
      id: oldId,
      task_id: task(8).id,
      status: "done",
      started_at: now - 3 * 86_400_000,
      completed_at: now - 2 * 86_400_000
    };
    const pushed = await a.post("/sync/push", {
      changes: { task_runs: { created: [old, { id: "kaputt" }], updated: [], deleted: [] } },
      lastPulledAt: first.body.timestamp
    });
    expect(pushed.body.rejected).toEqual(
      expect.arrayContaining([
        { id: oldId, reason: "completed_too_long_ago" },
        { id: "kaputt", reason: "invalid_record" }
      ])
    );
    const next = await a.get(`/sync/pull?lastPulledAt=${first.body.timestamp}`);
    const runs = next.body.changes.task_runs.updated;
    expect(runs.find((r: { id: string }) => r.id === runId)).toMatchObject({
      status: "done",
      lifepoints_awarded: expect.any(Number)
    });
    expect(runs.find((r: { id: string }) => r.id === oldId)).toMatchObject({
      status: "rejected",
      reject_reason: "completed_too_long_ago"
    });
    expect(next.body.changes.tasks.updated).toEqual([]);

    // Fremde Run-IDs können nicht übernommen werden
    const other = await signUp(t);
    const stolen = await api(t, other).post("/sync/push", pushBody);
    expect(stolen.body.rejected).toEqual([{ id: runId, reason: "run_id_taken" }]);
  });
});

describe("onboarding", () => {
  it("startet neue Konten ohne Onboarding und merkt den ersten Abschluss am Konto", async () => {
    const u = await signUp(t);
    const a = api(t, u);
    expect((await a.get("/me")).body.onboardingCompletedAt).toBeNull();

    // Die Auth-Session liefert das Feld mit, damit die App nach dem Login ohne GET /me entscheiden kann
    const session = await t.app.inject({ method: "GET", url: "/api/auth/get-session", headers: { cookie: u.cookie } });
    expect(session.json().user.onboardingCompletedAt).toBeNull();

    // Auch die Login-Antwort liefert das Feld: der Login-Screen entscheidet damit über das Onboarding
    const signIn = (await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: { "content-type": "application/json", origin: "http://localhost:6767" },
      payload: { email: u.email, password: "sehr-geheim-123" }
    })).json();
    expect(signIn.user).toHaveProperty("onboardingCompletedAt", null);

    t.setNow(new Date("2026-12-01T10:00:00Z"));
    const first = await a.post("/me/onboarding");
    expect(first.status).toBe(200);
    expect(first.body.onboardingCompletedAt).toBe("2026-12-01T10:00:00.000Z");

    // Idempotent: ein zweiter Aufruf (z. B. anderes Gerät) ändert den Zeitpunkt nicht
    t.setNow(new Date("2026-12-05T10:00:00Z"));
    expect((await a.post("/me/onboarding")).body.onboardingCompletedAt).toBe("2026-12-01T10:00:00.000Z");
    t.setNow(null);

    expect((await a.get("/me")).body.onboardingCompletedAt).toBe("2026-12-01T10:00:00.000Z");
    const after = await t.app.inject({ method: "GET", url: "/api/auth/get-session", headers: { cookie: u.cookie } });
    expect(after.json().user.onboardingCompletedAt).toBe("2026-12-01T10:00:00.000Z");
  });

  it("verlangt eine Session", async () => {
    expect((await api(t, null).post("/me/onboarding")).status).toBe(401);
  });
});

describe("profil, folgen und suche", () => {
  it("bearbeitet das Profil und prüft Benutzernamen", async () => {
    const stamp = Date.now().toString(36);
    const u = await signUp(t, { name: "Mira Sonnenschein" });
    const other = await signUp(t);
    const a = api(t, u);
    const res = await a.patch("/me", {
      username: `Mira.${stamp}`,
      bio: "Hallo",
      language: "en",
      timezone: "America/New_York"
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      username: `Mira.${stamp}`,
      bio: "Hallo",
      language: "en",
      timezone: "America/New_York"
    });
    expect((await api(t, other).patch("/me", { username: `mira.${stamp}` })).status).toBe(409);
    expect((await a.patch("/me", { username: "äöü!" })).body.error).toBe("invalid_username");
    expect((await a.patch("/me", { timezone: "Mars/Olympus" })).body.error).toBe("invalid_timezone");
    expect((await api(t, other).get(`/users/by-username/MIRA.${stamp}`)).body.id).toBe(u.id);
    // Sprache gilt für Katalogtexte
    const de = await api(t, other).get(`/tasks/${task(0).id}`);
    const en = await a.get(`/tasks/${task(0).id}`);
    expect(de.body.title).toBe("Bett-Boost");
    expect(en.body.title).toBe("Bed Boost");
  });

  it("folgt einseitig, findet Teilnamen und schlägt Freunde von Freunden vor", async () => {
    const stamp = Date.now().toString(36);
    const a = await signUp(t, { name: `Anna ${stamp}` });
    const b = await signUp(t, { name: `Bernd ${stamp}` });
    const c = await signUp(t, { name: `Carla ${stamp}`, username: `quokka_${stamp}` });
    expect((await api(t, a).post(`/users/${b.id}/follow`)).status).toBe(204);
    expect((await api(t, a).post(`/users/${b.id}/follow`)).status).toBe(204);
    expect((await api(t, a).post(`/users/${a.id}/follow`)).body.error).toBe("cannot_follow_self");
    await api(t, b).post(`/users/${c.id}/follow`);

    const profile = await api(t, a).get(`/users/${b.id}`);
    expect(profile.body).toMatchObject({ isFollowing: true, counts: { followers: 1, following: 1 } });
    expect((await api(t, b).get(`/users/${b.id}/followers`)).body.data.map((x: { id: string }) => x.id)).toEqual([
      a.id
    ]);

    const found = await api(t, a).get(`/users/search?q=${encodeURIComponent(`rnd ${stamp}`)}`);
    expect(found.body.data.map((x: { id: string }) => x.id)).toEqual([b.id]);
    // Teil, der nur im Benutzernamen steht, in anderer Schreibweise
    const byUsername = await api(t, a).get(`/users/search?q=${encodeURIComponent(`@OKKA_${stamp}`)}`);
    expect(byUsername.body.data.map((x: { id: string }) => x.id)).toEqual([c.id]);

    // Dora folgt Bernd und Carla: So ist auch Bernd ein Freund eines Freundes und stünde ohne den Ausschluss bereits
    // Gefolgter in der Liste. Carla hat zwei gemeinsame Kontakte und steht damit immer vorn
    const d = await signUp(t, { name: `Dora ${stamp}` });
    for (const [follower, followee] of [
      [a, d],
      [d, b],
      [d, c]
    ] as const) {
      expect((await api(t, follower).post(`/users/${followee.id}/follow`)).status).toBe(204);
    }
    const suggestedIds = async () =>
      (await api(t, a).get("/users/suggestions?limit=5")).body.data.map((x: { id: string }) => x.id);
    const suggested = await suggestedIds();
    expect(suggested[0]).toBe(c.id);
    expect(suggested).not.toContain(b.id);

    await api(t, a).del(`/users/${b.id}/follow`);
    expect((await api(t, a).get(`/users/${b.id}`)).body.isFollowing).toBe(false);
    // Gegenprobe: Nicht mehr gefolgt, wird Bernd vorgeschlagen
    expect(await suggestedIds()).toContain(b.id);
  });
});

describe("posts, feed und likes", () => {
  it("veröffentlicht einen Post erst nach der Bildverarbeitung und zeigt ihn Followern", async () => {
    const author = await signUp(t);
    const fan = await signUp(t);
    const stranger = await signUp(t);
    await api(t, fan).post(`/users/${author.id}/follow`);
    const run = (await api(t, author).post("/runs", { taskId: task(9).id, complete: true })).body.run;

    const missing = await api(t, author).post("/media/uploads", { purpose: "post", contentType: "image/jpeg" });
    expect((await api(t, author).post("/posts", { mediaId: missing.body.mediaId, taskRunId: run.id })).body.error).toBe(
      "media_not_uploaded"
    );

    const mediaId = await upload(author, "post");
    const created = await api(t, author).post("/posts", { mediaId, taskRunId: run.id, caption: "Bett gemacht!" });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      status: "processing",
      image: null,
      task: { runId: run.id, lifepoints: run.lifepointsAwarded }
    });
    expect((await api(t, author).post("/posts", { mediaId, taskRunId: run.id })).body.error).toBe("run_already_posted");

    // Vor der Verarbeitung sieht nur der Autor den Post
    expect((await api(t, fan).get("/feed")).body.data).toHaveLength(0);
    expect((await api(t, author).get("/feed")).body.data).toHaveLength(1);
    // Beitragszahl im Profil: eigener, noch nicht veröffentlichter Post zählt nur für den Autor
    expect((await api(t, author).get("/me")).body.counts.posts).toBe(1);
    expect((await api(t, fan).get(`/users/${author.id}`)).body.counts.posts).toBe(0);

    await runJob(t, "media.process", mediaId);
    const [row] = await t.deps.database.db.select().from(media).where(eq(media.id, mediaId));
    expect(row!.status).toBe("ready");
    await runDeleteJobs(t, mediaId);
    expect(t.storage.objects.has(row!.uploadKey)).toBe(false); // Original mit EXIF gelöscht

    const feed = await api(t, fan).get("/feed");
    expect(feed.body.data).toHaveLength(1);
    expect(feed.body.data[0]).toMatchObject({
      status: "published",
      author: { id: author.id, isFollowing: true },
      image: { url: expect.stringContaining("display.webp") }
    });
    expect((await api(t, stranger).get("/feed")).body.data).toHaveLength(0);
    expect((await api(t, stranger).get(`/users/${author.id}`)).body.counts.posts).toBe(1);

    const postId = feed.body.data[0].id;
    expect((await api(t, fan).post(`/posts/${postId}/like`)).body).toEqual({ likeCount: 1, likedByMe: true });
    expect((await api(t, fan).post(`/posts/${postId}/like`)).body).toEqual({ likeCount: 1, likedByMe: true });
    expect((await api(t, stranger).post(`/posts/${postId}/like`)).body.likeCount).toBe(2);
    expect((await api(t, fan).del(`/posts/${postId}/like`)).body).toEqual({ likeCount: 1, likedByMe: false });

    expect((await api(t, fan).del(`/posts/${postId}`)).status).toBe(404);
    expect((await api(t, author).del(`/posts/${postId}`)).status).toBe(204);
    const files = () => [...t.storage.objects.keys()].filter((key) => key.includes(mediaId));
    expect(files()).toHaveLength(2);
    await runDeleteJobs(t, mediaId);
    expect(files()).toEqual([]);
  });

  it("blendet Posts mit auffälligem Text aus und verlangt einen eigenen, frischen Task", async () => {
    const author = await signUp(t);
    const other = await signUp(t);
    const run = (await api(t, author).post("/runs", { taskId: task(10).id, complete: true })).body.run;
    const foreignMedia = await upload(other, "post");
    expect((await api(t, author).post("/posts", { mediaId: foreignMedia, taskRunId: run.id })).body.error).toBe(
      "media_not_found"
    );
    const active = (await api(t, author).post("/runs", { taskId: task(11).id })).body.run;
    const mediaId = await upload(author, "post");
    expect((await api(t, author).post("/posts", { mediaId, taskRunId: active.id })).body.error).toBe("run_not_done");
    expect((await api(t, other).post("/posts", { mediaId: foreignMedia, taskRunId: run.id })).body.error).toBe(
      "run_not_found"
    );

    // Posten geht bis 24 h nach dem Abschluss: eine Minute danach nicht mehr, eine Minute davor noch
    const at = (minutes: number) => new Date(Date.parse(run.completedAt) + minutes * 60_000);
    let created: Awaited<ReturnType<ReturnType<typeof api>["post"]>>;
    try {
      t.setNow(at(24 * 60 + 1));
      expect((await api(t, author).post("/posts", { mediaId, taskRunId: run.id })).body.error).toBe("run_too_old");
      t.setNow(at(24 * 60 - 1));
      created = await api(t, author).post("/posts", { mediaId, taskRunId: run.id, caption: "verboten" });
      expect(created.status).toBe(201);
    } finally {
      t.setNow(null);
    }
    await t.handlers["media.process"]({ mediaId });
    expect((await api(t, author).get(`/posts/${created.body.id}`)).body.status).toBe("hidden");
    expect((await api(t, other).get(`/posts/${created.body.id}`)).status).toBe(404);
  });

  it("setzt den Avatar nach der Verarbeitung", async () => {
    const u = await signUp(t);
    const mediaId = await upload(u, "avatar");
    expect((await api(t, u).patch("/me", { avatarMediaId: mediaId })).status).toBe(200);
    await runJob(t, "media.process", mediaId);
    expect((await api(t, u).get("/me")).body.image).toContain(`${mediaId}/display.webp`);
  });

  it("meldet den Status des Avatar-Uploads in GET /me (processing, rejected, fertig)", async () => {
    const u = await signUp(t);
    expect((await api(t, u).get("/me")).body.avatarStatus).toBeNull();

    // Verarbeitung läuft: die Antwort auf PATCH /me und GET /me melden processing
    const first = await upload(u, "avatar");
    expect((await api(t, u).patch("/me", { avatarMediaId: first })).body.avatarStatus).toBe("processing");
    expect((await api(t, u).get("/me")).body.avatarStatus).toBe("processing");
    await runJob(t, "media.process", first);
    expect((await api(t, u).get("/me")).body.avatarStatus).toBeNull();

    // Kaputte Bilddaten: der worker lehnt ab, das alte Bild bleibt, der Status ist rejected
    const firstUrl = (await api(t, u).get("/me")).body.image;
    const broken = await api(t, u).post("/media/uploads", { purpose: "avatar", contentType: "image/jpeg" });
    t.storage.objects.set(broken.body.upload.fields.key, Buffer.from("kein bild"));
    await api(t, u).patch("/me", { avatarMediaId: broken.body.mediaId });
    await runJob(t, "media.process", broken.body.mediaId);
    const rejected = (await api(t, u).get("/me")).body;
    expect(rejected.avatarStatus).toBe("rejected");
    expect(rejected.image).toBe(firstUrl);

    // Ein neuer Upload setzt den Status zurück
    const second = await upload(u, "avatar");
    await api(t, u).patch("/me", { avatarMediaId: second });
    await runJob(t, "media.process", second);
    expect((await api(t, u).get("/me")).body.avatarStatus).toBeNull();

    // Avatar entfernen: kein Status
    await api(t, u).patch("/me", { avatarMediaId: null });
    expect((await api(t, u).get("/me")).body.avatarStatus).toBeNull();
  });
});

// Ohne diesen Job bleiben Posts und Avatare für immer in „processing“
describe("jobs anlegen", () => {
  it("legt mit POST /posts genau einen Job für das Bild an, bei Ablehnung keinen", async () => {
    const u = await signUp(t);
    const done = (await api(t, u).post("/runs", { taskId: task(0).id, complete: true })).body.run;
    const active = (await api(t, u).post("/runs", { taskId: task(1).id })).body.run;
    const mediaId = await upload(u, "post");

    expect((await api(t, u).post("/posts", { mediaId, taskRunId: active.id })).body.error).toBe("run_not_done");
    expect(await jobsFor(t, "media.process", mediaId)).toEqual([]);

    expect((await api(t, u).post("/posts", { mediaId, taskRunId: done.id })).status).toBe(201);
    expect(await jobsFor(t, "media.process", mediaId)).toEqual([{ mediaId, ownerId: u.id }]);
  });

  it("legt mit PATCH /me genau einen Job für den neuen Avatar an, bei Ablehnung keinen", async () => {
    const u = await signUp(t);
    const mediaId = await upload(u, "avatar");

    const rejected = await api(t, u).patch("/me", { avatarMediaId: mediaId, username: "äöü!" });
    expect(rejected.body.error).toBe("invalid_username");
    expect(await jobsFor(t, "media.process", mediaId)).toEqual([]);

    expect((await api(t, u).patch("/me", { avatarMediaId: mediaId })).status).toBe(200);
    // Dasselbe Bild noch einmal zu speichern stößt keine zweite Verarbeitung an
    expect((await api(t, u).patch("/me", { avatarMediaId: mediaId })).status).toBe(200);
    expect(await jobsFor(t, "media.process", mediaId)).toEqual([{ mediaId, ownerId: u.id }]);
  });
});

describe("konto löschen", () => {
  it("löscht Konto samt Daten und räumt Dateien auf", async () => {
    const u = await signUp(t);
    const mediaId = await upload(u, "avatar");
    const files = () => [...t.storage.objects.keys()].filter((key) => key.includes(mediaId));
    await api(t, u).post("/runs", { taskId: task(0).id, complete: true });
    const res = await t.app.inject({
      method: "POST",
      url: "/api/auth/delete-user",
      headers: { cookie: u.cookie, "content-type": "application/json", origin: "http://localhost:6767" },
      payload: {}
    });
    expect(res.statusCode).toBe(200);
    expect(await t.deps.database.db.select().from(users).where(eq(users.id, u.id))).toHaveLength(0);
    expect(
      await t.deps.database.db.select().from(pointTransactions).where(eq(pointTransactions.userId, u.id))
    ).toHaveLength(0);
    expect(await t.deps.database.db.select().from(taskRuns).where(eq(taskRuns.userId, u.id))).toHaveLength(0);
    expect(await t.deps.database.db.select().from(media).where(eq(media.ownerId, u.id))).toHaveLength(0);
    // Die Dateien entfernt erst der worker
    expect(files()).toHaveLength(1);
    await runJob(t, "media.delete", mediaId);
    expect(files()).toEqual([]);
    expect((await api(t, u).get("/me")).status).toBe(401);
  });
});

describe("bildverarbeitung", () => {
  it("lehnt kaputte Bilddaten ab, statt den Job zu wiederholen, und gibt den Task nach dem Löschen frei", async () => {
    const u = await signUp(t);
    const run = (await api(t, u).post("/runs", { taskId: task(12).id, complete: true })).body.run;
    const res = await api(t, u).post("/media/uploads", { purpose: "post", contentType: "image/png" });
    const valid = await testJpeg();
    // Gültiger Header, abgeschnittener Inhalt
    t.storage.objects.set(res.body.upload.fields.key, valid.subarray(0, Math.floor(valid.length / 3)));
    const post = await api(t, u).post("/posts", { mediaId: res.body.mediaId, taskRunId: run.id });
    await expect(t.handlers["media.process"]({ mediaId: res.body.mediaId })).resolves.toBeUndefined();
    expect((await api(t, u).get(`/posts/${post.body.id}`)).body.status).toBe("hidden");

    // Der versteckte Post belegt den Durchlauf, bis der Autor ihn löscht; danach geht ein neuer Post
    const retry = await api(t, u).post("/media/uploads", { purpose: "post", contentType: "image/jpeg" });
    t.storage.objects.set(retry.body.upload.fields.key, valid);
    const body = { mediaId: retry.body.mediaId, taskRunId: run.id };
    expect((await api(t, u).post("/posts", body)).body.error).toBe("run_already_posted");
    expect((await api(t, u).del(`/posts/${post.body.id}`)).status).toBe(204);
    const reposted = await api(t, u).post("/posts", body);
    expect(reposted.status).toBe(201);
    await t.handlers["media.process"]({ mediaId: retry.body.mediaId });
    expect((await api(t, u).get(`/posts/${reposted.body.id}`)).body.status).toBe("published");
  });
});

describe("moderation von bildern", () => {
  const flagImages: Moderate = async ({ image }) =>
    image ? { flagged: true, categories: ["sexual"] } : { flagged: false, categories: [] };
  // Echter Client mit einer API, die gerade nicht antwortet
  const apiDown = Moderation.createModerator("test-key", async () => new Response("", { status: 503 }));

  afterEach(() => t.setModerate(null));

  it("sperrt Posts mit auffälligem Bild und legt das Bild nicht öffentlich ab", async () => {
    const author = await signUp(t);
    const other = await signUp(t);
    const post = await createPost(author, 0, "Harmloser Text");
    t.setModerate(flagImages);
    await t.handlers["media.process"]({ mediaId: post.mediaId });

    expect((await api(t, author).get(`/posts/${post.id}`)).body).toMatchObject({ status: "hidden", image: null });
    expect((await api(t, other).get(`/posts/${post.id}`)).status).toBe(404);
    expect(publicFilesOf(author)).toEqual([]);
  });

  it("lehnt einen auffälligen Avatar ab und behält den bisherigen", async () => {
    const u = await signUp(t);
    const first = await upload(u, "avatar");
    await api(t, u).patch("/me", { avatarMediaId: first });
    await t.handlers["media.process"]({ mediaId: first });
    const before = (await api(t, u).get("/me")).body.image;
    expect(before).toContain(first);
    const filesBefore = publicFilesOf(u);

    const flagged = await upload(u, "avatar");
    await api(t, u).patch("/me", { avatarMediaId: flagged });
    t.setModerate(flagImages);
    await t.handlers["media.process"]({ mediaId: flagged });

    expect((await api(t, u).get("/me")).body).toMatchObject({ avatarStatus: "rejected", image: before });
    expect(publicFilesOf(u)).toEqual(filesBefore);
  });

  it("veröffentlicht einen Post bei Ausfall der Moderations-API nicht, erst der Wiederholversuch prüft ihn", async () => {
    const author = await signUp(t);
    const other = await signUp(t);
    const post = await createPost(author, 0);
    const process = () => t.handlers["media.process"]({ mediaId: post.mediaId });

    // Der Fehler muss beim Job ankommen, sonst wiederholt pg-boss ihn nicht
    t.setModerate(apiDown);
    await expect(process()).rejects.toThrow("Moderation fehlgeschlagen: 503");
    expect((await api(t, author).get(`/posts/${post.id}`)).body).toMatchObject({ status: "processing", image: null });
    expect((await api(t, other).get(`/posts/${post.id}`)).status).toBe(404);
    expect(publicFilesOf(author)).toEqual([]);

    t.setModerate(null);
    await process();
    expect((await api(t, other).get(`/posts/${post.id}`)).body.status).toBe("published");
  });

  it("zeigt einen Avatar bei Ausfall der Moderations-API nicht an, erst der Wiederholversuch prüft ihn", async () => {
    const u = await signUp(t);
    const mediaId = await upload(u, "avatar");
    await api(t, u).patch("/me", { avatarMediaId: mediaId });
    const process = () => t.handlers["media.process"]({ mediaId });

    t.setModerate(apiDown);
    await expect(process()).rejects.toThrow("Moderation fehlgeschlagen: 503");
    expect((await api(t, u).get("/me")).body).toMatchObject({ avatarStatus: "processing", image: null });
    expect(publicFilesOf(u)).toEqual([]);

    t.setModerate(null);
    await process();
    expect((await api(t, u).get("/me")).body).toMatchObject({
      avatarStatus: null,
      image: expect.stringContaining(mediaId)
    });
  });

  // Das Bild ist schon geprüft und gespeichert, erst die Prüfung der Bildunterschrift scheitert
  it("schließt einen Post ab, wenn die Moderation erst bei der Bildunterschrift ausfiel, ohne etwas doppelt auszuführen", async () => {
    const u = await signUp(t);
    const other = await signUp(t);
    const post = await createPost(u, 0, "Hallo");
    const process = () => t.handlers["media.process"]({ mediaId: post.mediaId });
    const checked: string[] = [];
    let textCheckDown = true;
    t.setModerate(async ({ text }) => {
      checked.push(text ? "text" : "bild");
      if (text && textCheckDown) throw new Error("503");
      return { flagged: false, categories: [] };
    });

    await expect(process()).rejects.toThrow("503");
    expect((await api(t, other).get(`/posts/${post.id}`)).status).toBe(404);

    textCheckDown = false;
    await process();
    expect((await api(t, u).get(`/posts/${post.id}`)).body.status).toBe("published");
    expect((await api(t, other).get(`/posts/${post.id}`)).status).toBe(200);

    // Ein weiterer Lauf prüft nichts mehr; das Bild wurde nur einmal geprüft
    await process();
    expect(checked).toEqual(["bild", "text", "text"]);
  });

  it("sperrt einen Post, dessen Bildunterschrift erst der Wiederholversuch als auffällig erkennt", async () => {
    const u = await signUp(t);
    const post = await createPost(u, 0, "Hallo");
    t.setModerate(async ({ text }) => {
      if (text) throw new Error("503");
      return { flagged: false, categories: [] };
    });
    // Auch der zweite Versuch scheitert: Der Fehler muss wieder beim Job ankommen, sonst endet das Wiederholen
    for (let i = 0; i < 2; i += 1) {
      await expect(t.handlers["media.process"]({ mediaId: post.mediaId })).rejects.toThrow("503");
      expect((await api(t, u).get(`/posts/${post.id}`)).body.status).toBe("processing");
    }

    t.setModerate(async ({ text }) => ({ flagged: Boolean(text), categories: [] }));
    await t.handlers["media.process"]({ mediaId: post.mediaId });
    expect((await api(t, u).get(`/posts/${post.id}`)).body.status).toBe("hidden");
  });
});

describe("wiederholte bildverarbeitung", () => {
  it("sperrt einen Post mit abgelehntem Bild, auch wenn das Löschen des Uploads zuerst scheitert", async () => {
    const u = await signUp(t);
    const post = await createPost(u, 0);
    const uploadKey = `uploads/${u.id}/${post.mediaId}`;
    t.storage.objects.set(uploadKey, Buffer.from("kein bild"));

    failStorageRemove();
    await t.handlers["media.process"]({ mediaId: post.mediaId });
    expect((await api(t, u).get(`/posts/${post.id}`)).body.status).toBe("hidden");
    await expect(runDeleteJobs(t, post.mediaId)).rejects.toThrow("speicher");
    await runDeleteJobs(t, post.mediaId);
    expect(t.storage.objects.has(uploadKey)).toBe(false);
  });

  // Nur als eigener Job wird das Löschen wiederholt: media.process findet den Eintrag beim zweiten Versuch nicht mehr
  it("übergibt die Dateien eines währenddessen gelöschten Posts an einen Lösch-Job", async () => {
    const u = await signUp(t);
    const post = await createPost(u, 0);
    t.setModerate(async () => {
      expect((await api(t, u).del(`/posts/${post.id}`)).status).toBe(204);
      return { flagged: false, categories: [] };
    });
    await t.handlers["media.process"]({ mediaId: post.mediaId });
    t.setModerate(null);
    const images = ["display", "thumb"].map((v) => `media/${u.id}/${post.mediaId}/${v}.webp`);
    const keys = [`uploads/${u.id}/${post.mediaId}`, ...images];
    // Einen Job legt das Löschen des Posts an, den zweiten der worker, nachdem er die Bilder abgelegt hat
    expect(await jobsFor(t, "media.delete", post.mediaId)).toEqual([{ keys }, { keys }]);
  });

  it("behält den angezeigten Avatar, solange der neuere nicht fertig ist", async () => {
    const u = await signUp(t);
    const process = (mediaId: string) => t.handlers["media.process"]({ mediaId });
    const choose = async () => {
      const mediaId = await upload(u, "avatar");
      expect((await api(t, u).patch("/me", { avatarMediaId: mediaId })).status).toBe(200);
      return mediaId;
    };
    const expectShown = async (mediaId: string) => {
      expect((await api(t, u).get("/me")).body.image).toContain(mediaId);
      expect(publicFilesOf(u).filter((k) => k.includes(mediaId))).toHaveLength(2);
    };
    await process(await choose());

    const shown = await choose();
    await process(shown);

    const rejected = await choose();
    t.storage.objects.set(`uploads/${u.id}/${rejected}`, Buffer.from("kein bild"));
    // Der Job des angezeigten Avatars läuft ein zweites Mal
    await process(shown);
    await expectShown(shown);
    await process(rejected);
    await expectShown(shown);

    const newest = await choose();
    await withDeleteJobs(() => process(newest));
    await expectShown(newest);
    expect(publicFilesOf(u).filter((k) => k.includes(shown))).toEqual([]);
  });

  it("entfernt den alten Avatar auch, wenn der Speicher dabei zuerst ausfällt", async () => {
    const u = await signUp(t);
    const change = async () => {
      const mediaId = await upload(u, "avatar");
      await api(t, u).patch("/me", { avatarMediaId: mediaId });
      await t.handlers["media.process"]({ mediaId });
      return mediaId;
    };
    const old = await change();
    const start = t.sent.length;
    const current = await change();

    failStorageRemove();
    const job = t.sent.slice(start).find((j) => j.name === "media.delete" && JSON.stringify(j.data).includes(old))!;
    const runJob = () => t.handlers["media.delete"](job.data as JobPayloads["media.delete"]);
    await expect(runJob()).rejects.toThrow("speicher");
    expect(publicFilesOf(u).filter((k) => k.includes(old))).toHaveLength(2);
    await runJob();
    expect(publicFilesOf(u).filter((k) => k.includes(old))).toEqual([]);
    expect(publicFilesOf(u).filter((k) => k.includes(current))).toHaveLength(2);
  });
});

describe("sichtbarkeit für andere", () => {
  // Autor mit je einem Post in Prüfung, gesperrt und veröffentlicht, dazu ein Follower
  const authorWithPosts = async () => {
    const author = await signUp(t);
    const follower = await signUp(t);
    await api(t, follower).post(`/users/${author.id}/follow`);
    const processing = await createPost(author, 0);
    const hidden = await createPost(author, 1, "verboten");
    await t.handlers["media.process"]({ mediaId: hidden.mediaId });
    const published = await createPost(author, 2);
    await t.handlers["media.process"]({ mediaId: published.mediaId });
    return { author, follower, processing, hidden, published };
  };
  const statusById = async (viewer: TestUser, url: string) =>
    Object.fromEntries(
      (await api(t, viewer).get(url)).body.data.map((p: { id: string; status: string }) => [p.id, p.status])
    );

  it.each([
    ["in den Profil-Posts", (authorId: string) => `/users/${authorId}/posts`],
    ["im Feed", () => "/feed"]
  ])("zeigt Posts in Prüfung und gesperrte Posts %s nur dem Autor", async (_label, urlFor) => {
    const { author, follower, processing, hidden, published } = await authorWithPosts();
    expect(await statusById(author, urlFor(author.id))).toEqual({
      [processing.id]: "processing",
      [hidden.id]: "hidden",
      [published.id]: "published"
    });
    expect(await statusById(follower, urlFor(author.id))).toEqual({ [published.id]: "published" });
  });

  it("verbirgt Posts in Prüfung und gesperrte Posts beim direkten Aufruf, beim Liken und in der Beitragszahl", async () => {
    const { author, follower, processing, hidden, published } = await authorWithPosts();
    const other = api(t, follower);
    for (const post of [processing, hidden]) {
      const notFound = { status: 404, body: { error: "post_not_found" } };
      expect(await other.get(`/posts/${post.id}`)).toMatchObject(notFound);
      expect(await other.post(`/posts/${post.id}/like`)).toMatchObject(notFound);
    }
    expect((await other.get(`/users/${author.id}`)).body.counts.posts).toBe(1);
    expect((await other.get(`/posts/${published.id}`)).status).toBe(200);
  });

  it("zeigt unbestätigte Konten weder in Suche und Vorschlägen noch als Profil", async () => {
    const viewer = api(t, await signUp(t));
    const username = `geist${Date.now().toString(36)}`;
    const signUpRes = await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-up/email",
      headers: { "content-type": "application/json", origin: "http://localhost:6767" },
      payload: { name: "Geist", username, email: `${username}@example.com`, password: "sehr-geheim-123" }
    });
    expect(signUpRes.statusCode).toBe(200);
    // Mit den meisten Punkten stünde das Konto in den Vorschlägen ganz oben. Geprüft ist damit nur die Auffüllung
    // nach Punkten, nicht „Freunde von Freunden“ (eigene Abfrage)
    const [ghost] = await t.deps.database.db
      .update(users)
      .set({ totalEarnedLifepoints: 1_000_000 })
      .where(eq(users.username, username))
      .returning({ id: users.id });
    const ids = async (url: string) => (await viewer.get(url)).body.data.map((x: { id: string }) => x.id);
    const search = `/users/search?q=${username}`;
    const suggestions = "/users/suggestions?limit=50";
    const profiles = [`/users/${ghost!.id}`, `/users/by-username/${username}`];

    expect(await ids(search)).toEqual([]);
    expect(await ids(suggestions)).not.toContain(ghost!.id);
    for (const url of profiles) {
      expect(await viewer.get(url)).toMatchObject({ status: 404, body: { error: "user_not_found" } });
    }

    // Gegenprobe: Nach der Bestätigung ist dasselbe Konto überall zu finden
    await t.deps.database.db.update(users).set({ emailVerified: true }).where(eq(users.id, ghost!.id));
    expect(await ids(search)).toEqual([ghost!.id]);
    expect(await ids(suggestions)).toContain(ghost!.id);
    for (const url of profiles) expect((await viewer.get(url)).body.id).toBe(ghost!.id);
  });

  const setVerified = (user: TestUser, emailVerified: boolean) =>
    t.deps.database.db.update(users).set({ emailVerified }).where(eq(users.id, user.id));
  const idsAt = async (viewer: TestUser, url: string) =>
    (await api(t, viewer).get(url)).body.data.map((x: { id: string }) => x.id);

  it("lässt unbestätigten Konten nicht folgen", async () => {
    const [a, b, ghost] = [await signUp(t), await signUp(t), await signUp(t)];
    await setVerified(ghost, false);
    const follow = await api(t, a).post(`/users/${ghost.id}/follow`);
    const following = await idsAt(a, `/users/${a.id}/following`);
    await api(t, b).post(`/users/${a.id}/follow`);
    const suggestions = await idsAt(b, "/users/suggestions");
    expect({ follow, following, suggested: suggestions.includes(ghost.id) }).toEqual({
      follow: { status: 404, body: { error: "user_not_found" } },
      following: [],
      suggested: false
    });
  });

  // Solche Einträge konnten entstehen, bevor das Folgen unbestätigter Konten abgelehnt wurde
  it("zeigt bereits gefolgte unbestätigte Konten erst nach der Bestätigung", async () => {
    const [a, b, ghost] = [await signUp(t), await signUp(t), await signUp(t)];
    await api(t, a).post(`/users/${ghost.id}/follow`);
    await api(t, b).post(`/users/${a.id}/follow`);

    await setVerified(ghost, false);
    expect(await idsAt(a, `/users/${a.id}/following`)).toEqual([]);
    const countsOf = async () => (await api(t, b).get(`/users/${a.id}`)).body.counts;
    expect(await countsOf()).toMatchObject({ followers: 1, following: 0 });
    expect(await idsAt(b, "/users/suggestions")).not.toContain(ghost.id);

    await setVerified(ghost, true);
    expect(await idsAt(a, `/users/${a.id}/following`)).toEqual([ghost.id]);
    expect(await countsOf()).toMatchObject({ followers: 1, following: 1 });
    expect((await idsAt(b, "/users/suggestions"))[0]).toBe(ghost.id);
  });
});

describe("dateien aufräumen", () => {
  // Alle Dateien eines Kontos: Originale unter uploads/, verarbeitete Bilder unter media/
  const filesOf = (user: TestUser) =>
    [...t.storage.objects.keys()].filter((key) => key.split("/")[1] === user.id).sort();

  const setAvatar = async (user: TestUser) => {
    const mediaId = await upload(user, "avatar");
    expect((await api(t, user).patch("/me", { avatarMediaId: mediaId })).status).toBe(200);
    await t.handlers["media.process"]({ mediaId });
    await runDeleteJobs(t, mediaId);
    return mediaId;
  };

  // Konto mit Avatar, veröffentlichtem Post und einem noch nicht verwendeten Upload
  const accountWithFiles = async () => {
    const user = await signUp(t);
    const avatarId = await setAvatar(user);
    const post = await createPost(user, 0);
    await t.handlers["media.process"]({ mediaId: post.mediaId });
    await runDeleteJobs(t, post.mediaId);
    const unusedId = await upload(user, "post");
    const files = {
      avatar: [`media/${user.id}/${avatarId}/display.webp`, `media/${user.id}/${avatarId}/thumb.webp`],
      others: [
        `media/${user.id}/${post.mediaId}/display.webp`,
        `media/${user.id}/${post.mediaId}/thumb.webp`,
        `uploads/${user.id}/${unusedId}`
      ]
    };
    expect(filesOf(user)).toEqual([...files.avatar, ...files.others].sort());
    return { user, post, files };
  };

  const expectUntouched = async ({ user, post, files }: Awaited<ReturnType<typeof accountWithFiles>>) => {
    expect(filesOf(user)).toEqual([...files.avatar, ...files.others].sort());
    expect((await api(t, user).get("/me")).body.image).toContain(files.avatar[0]);
    expect((await api(t, user).get(`/posts/${post.id}`)).body.image.url).toContain(files.others[0]);
  };

  it("entfernt bei der Kontolöschung alle eigenen Dateien und keine fremden", async () => {
    const own = await accountWithFiles();
    const foreign = await accountWithFiles();

    await withDeleteJobs(async () => {
      const res = await t.app.inject({
        method: "POST",
        url: "/api/auth/delete-user",
        headers: { cookie: own.user.cookie, "content-type": "application/json", origin: "http://localhost:6767" },
        payload: {}
      });
      expect(res.statusCode).toBe(200);
    });

    expect(filesOf(own.user)).toEqual([]);
    await expectUntouched(foreign);
  });

  it("entfernt beim Avatarwechsel nur den eigenen alten Avatar", async () => {
    const own = await accountWithFiles();
    const foreign = await accountWithFiles();

    let newId = "";
    await withDeleteJobs(async () => {
      newId = await setAvatar(own.user);
    });

    const newAvatar = [`media/${own.user.id}/${newId}/display.webp`, `media/${own.user.id}/${newId}/thumb.webp`];
    expect(filesOf(own.user)).toEqual([...newAvatar, ...own.files.others].sort());
    expect((await api(t, own.user).get("/me")).body.image).toContain(newAvatar[0]);
    await expectUntouched(foreign);
  });

  it("entfernt beim Löschen des Avatars nur dessen Dateien", async () => {
    const own = await accountWithFiles();
    const foreign = await accountWithFiles();

    await withDeleteJobs(() => api(t, own.user).patch("/me", { avatarMediaId: null }));

    expect(filesOf(own.user)).toEqual([...own.files.others].sort());
    expect((await api(t, own.user).get("/me")).body.image).toBeNull();
    await expectUntouched(foreign);
  });

  it("legt keine Dateien ab, wenn der Avatar während der Verarbeitung entfernt wurde", async () => {
    const u = await signUp(t);
    const mediaId = await upload(u, "avatar");
    await api(t, u).patch("/me", { avatarMediaId: mediaId });
    await api(t, u).patch("/me", { avatarMediaId: null });
    await t.handlers["media.process"]({ mediaId });
    expect((await api(t, u).get("/me")).body.image).toBeNull();
    expect([...t.storage.objects.keys()].filter((k) => k.includes(mediaId))).toEqual([]);
    expect(await t.deps.database.db.select().from(media).where(eq(media.id, mediaId))).toEqual([]);
  });

  it("verwirft einen überholten Avatar und behält den neueren und alle anderen Dateien", async () => {
    const own = await accountWithFiles();
    const foreign = await accountWithFiles();
    const outdated = await upload(own.user, "avatar");
    await api(t, own.user).patch("/me", { avatarMediaId: outdated });
    let newId = "";
    await withDeleteJobs(async () => {
      newId = await setAvatar(own.user);
    });
    // Der Job des überholten Avatars läuft erst nach dem des neueren
    await t.handlers["media.process"]({ mediaId: outdated });

    const newAvatar = [`media/${own.user.id}/${newId}/display.webp`, `media/${own.user.id}/${newId}/thumb.webp`];
    expect(filesOf(own.user)).toEqual([...newAvatar, ...own.files.others].sort());
    expect((await api(t, own.user).get("/me")).body.image).toContain(newAvatar[0]);
    await expectUntouched(foreign);
  });

  // Löschen (API), Lösch-Job und Verarbeitung (worker) können in jeder Reihenfolge zusammentreffen
  describe("post gelöscht, solange sein Bild verarbeitet wird", () => {
    type Steps = { readonly del: () => Promise<unknown>; readonly process: () => Promise<void> };
    const deleteDuringCheck =
      (flagged: boolean) =>
      async ({ del, process }: Steps) => {
        t.setModerate(async () => {
          await withDeleteJobs(del);
          return { flagged, categories: [] };
        });
        await withDeleteJobs(process);
      };

    afterEach(() => t.setModerate(null));

    it.each<[string, (steps: Steps) => Promise<void>]>([
      [
        "vor der Verarbeitung",
        ({ del, process }) =>
          withDeleteJobs(async () => {
            await del();
            await process();
          })
      ],
      [
        "vor der Verarbeitung, Lösch-Job schon gelaufen",
        async ({ del, process }) => {
          await withDeleteJobs(del);
          await process();
        }
      ],
      ["während der Bildprüfung", deleteDuringCheck(false)],
      ["während der Bildprüfung, Bild auffällig", deleteDuringCheck(true)]
    ])("%s: hinterlässt weder Dateien noch Medien-Eintrag", async (_label, run) => {
      const own = await accountWithFiles();
      const foreign = await accountWithFiles();
      const post = await createPost(own.user, 1);

      await run({
        del: async () => expect((await api(t, own.user).del(`/posts/${post.id}`)).status).toBe(204),
        process: () => expect(t.handlers["media.process"]({ mediaId: post.mediaId })).resolves.toBeUndefined()
      });

      expect([...t.storage.objects.keys()].filter((k) => k.includes(post.mediaId))).toEqual([]);
      expect(await t.deps.database.db.select().from(media).where(eq(media.id, post.mediaId))).toEqual([]);
      await expectUntouched(own);
      await expectUntouched(foreign);
    });
  });
});

describe("review-fixes", () => {
  it("ersetzt den Avatar erst nach der Verarbeitung und räumt den alten danach auf", async () => {
    const u = await signUp(t);
    const upload = async () => {
      const res = await api(t, u).post("/media/uploads", { purpose: "avatar", contentType: "image/jpeg" });
      t.storage.objects.set(res.body.upload.fields.key, await testJpeg());
      return res.body.mediaId as string;
    };
    const first = await upload();
    await api(t, u).patch("/me", { avatarMediaId: first });
    await runJob(t, "media.process", first);
    const firstUrl = (await api(t, u).get("/me")).body.image;
    const second = await upload();
    await api(t, u).patch("/me", { avatarMediaId: second });
    // Bis der neue verarbeitet ist, bleibt der alte sichtbar
    expect((await api(t, u).get("/me")).body.image).toBe(firstUrl);
    await runJob(t, "media.process", second);
    await runDeleteJobs(t, first);
    expect((await api(t, u).get("/me")).body.image).toContain(second);
    expect([...t.storage.objects.keys()].some((k) => k.includes(first))).toBe(false);
    expect(await t.deps.database.db.select().from(media).where(eq(media.id, first))).toHaveLength(0);

    await api(t, u).patch("/me", { avatarMediaId: null });
    expect((await api(t, u).get("/me")).body.image).toBeNull();
  });

  it("räumt nie benutzte Uploads per geplantem Job auf", async () => {
    const u = await signUp(t);
    const res = await api(t, u).post("/media/uploads", { purpose: "post", contentType: "image/jpeg" });
    await t.deps.database.db.execute(
      sql`update media set created_at = now() - interval '2 days' where id = ${res.body.mediaId}`
    );
    // Den Zeitplan legt der worker beim Start an, pg-boss macht daraus täglich einen Job mit diesen Daten
    await t.boss.unschedule("media.cleanup");
    await scheduleJobs(t.boss);
    const schedules = await t.boss.getSchedules("media.cleanup");
    expect(schedules).toHaveLength(1);
    await t.handlers["media.cleanup"](schedules[0]!.data as JobPayloads["media.cleanup"]);
    expect(await t.deps.database.db.select().from(media).where(eq(media.id, res.body.mediaId))).toHaveLength(0);
  });

  it("erlaubt keine ungeprüften Profilbilder oder Texte", async () => {
    const u = await signUp(t);
    const headers = { cookie: u.cookie, "content-type": "application/json", origin: "http://localhost:6767" };
    const res = await t.app.inject({
      method: "POST",
      url: "/api/auth/update-user",
      headers,
      payload: { image: "https://evil.example/x.png" }
    });
    expect(res.statusCode).toBe(404);
    const email = `img-${Date.now()}@example.com`;
    await t.app.inject({
      method: "POST",
      url: "/api/auth/sign-up/email",
      headers: { "content-type": "application/json", origin: "http://localhost:6767" },
      payload: { name: "Bild", email, password: "sehr-geheim-123", image: "https://evil.example/x.png" }
    });
    const [row] = await t.deps.database.db.select({ image: users.image }).from(users).where(eq(users.email, email));
    expect(row!.image).toBeNull();
    expect((await api(t, u).patch("/me", { bio: "das ist verboten" })).body.error).toBe("content_flagged");
    expect((await api(t, u).patch("/me", { name: "das ist verboten" })).body.error).toBe("content_flagged");
  });
});

describe("cors", () => {
  // Browser (Expo Web) fragen vor PATCH/DELETE per Preflight nach; fehlt die Methode, blockieren sie die Anfrage
  it.each([
    ["PATCH", "/api/v1/me"],
    ["DELETE", "/api/v1/posts/00000000-0000-0000-0000-000000000000"]
  ])("erlaubt %s im Preflight für %s", async (method, url) => {
    const res = await t.app.inject({
      method: "OPTIONS",
      url,
      headers: { origin: "http://localhost:8081", "access-control-request-method": method }
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:8081");
    expect(String(res.headers["access-control-allow-methods"]).split(/,\s*/)).toContain(method);
  });

  describe("in Produktion", () => {
    const allowedOrigin = async (trusted: string[], origin: string) => {
      const env = { ...t.deps.env, NODE_ENV: "production", LOG_LEVEL: "silent", TRUSTED_ORIGINS: trusted } as const;
      const app = await buildApp({ ...t.deps, env });
      try {
        const res = await app.inject({ method: "GET", url: "/health", headers: { origin } });
        expect(res.statusCode).toBe(200);
        return res.headers["access-control-allow-origin"];
      } finally {
        await app.close();
      }
    };

    // Cookies sind erlaubt (credentials): Eine fremde Seite könnte sonst Antworten im Namen des Users lesen
    it.each([
      ["eine fremde Seite", "https://evil.example"],
      ["eine Adresse, die nur so ähnlich heißt", "https://app.example.evil.example"]
    ])("gibt %s nicht frei", async (_label, origin) => {
      expect(await allowedOrigin(["https://app.example"], origin)).toBeUndefined();
      // Gegenprobe
      expect(await allowedOrigin(["https://app.example"], "https://app.example")).toBe("https://app.example");
    });

    it("gibt ohne eingetragene Seiten keine frei", async () => {
      expect(await allowedOrigin([], "https://evil.example")).toBeUndefined();
    });
  });
});

describe("ledger: ausgaben", () => {
  it("bucht nie mehr aus, als da ist, auch bei gleichzeitigen Käufen", async () => {
    const { withResultTransaction } = await import("../db/client.js");
    const Points = (await import("../modules/points/index.js")).default;
    const u = await signUp(t);
    await api(t, u).post("/runs", { taskId: task(13).id, complete: true });
    const balance = (await api(t, u).get("/me")).body.progress.lifepoints as number;
    const buy = (key: string) =>
      withResultTransaction(t.deps.database, (tx) =>
        Points.spend(tx, {
          userId: u.id,
          amount: balance,
          refId: null,
          idempotencyKey: `test:${u.id}:${key}`,
          breakdown: null
        })
      );
    const results = await Promise.all([buy("a"), buy("b")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: "insufficient_funds" });
    expect((await api(t, u).get("/me")).body.progress).toMatchObject({ lifepoints: 0, totalEarnedLifepoints: balance });
  });
});
