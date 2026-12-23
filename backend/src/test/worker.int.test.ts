import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { Handlers } from "../jobs/handlers.js";
import { type JobName, type JobPayloads, type Jobs, startJobs } from "../jobs/queue.js";
import { registerJobs } from "../jobs/register.js";

// Ein neuer Job fehlt hier sonst mit Compilerfehler
const PAYLOADS: JobPayloads = {
  "email.send": { to: "worker@example.com", subject: "Betreff", html: "<p>Hallo</p>", text: "Hallo" },
  "media.process": { mediaId: "medium-1" },
  "media.delete": { keys: ["media/a", "media/b"] },
  "media.cleanup": {},
  "task.completed": { userId: "u", runId: "r", taskId: "t", lifepoints: 5, completedAt: "2026-12-01T10:00:00.000Z" }
};
const NAMES = Object.keys(PAYLOADS) as JobName[];

let jobs: Jobs;
let failing: JobName | null = null;
let received: Partial<Record<JobName, unknown[]>> = {};
const handlers = Object.fromEntries(
  NAMES.map((name) => [
    name,
    async (data: unknown) => {
      (received[name] ??= []).push(data);
      if (name === failing) throw new Error("absichtlich gescheitert");
    }
  ])
) as Handlers;

// Der worker fragt die Warteschlangen alle zwei Sekunden ab
const WAIT = { timeout: 10_000, interval: 100 };

const clearQueues = async () => {
  for (const name of NAMES) await jobs.boss.deleteAllJobs(name);
};

beforeAll(async () => {
  jobs = await startJobs(process.env.DATABASE_URL!, { supervise: false });
  // Reste anderer Testdateien: Der worker würde sie sonst zuerst abarbeiten
  await clearQueues();
  await jobs.boss.unschedule("media.cleanup");
  await registerJobs(jobs.boss, handlers);
});
// Jeder Test beginnt mit leeren Warteschlangen: Sonst zählt der Wiederholversuch aus einem Test im nächsten mit
beforeEach(async () => {
  failing = null;
  await clearQueues();
  received = {};
});
afterAll(async () => jobs?.stop());

it("übergibt jeden angelegten Job mit seinen Daten an den passenden Handler", async () => {
  for (const name of NAMES) await jobs.send(name, PAYLOADS[name]);
  const expected = Object.fromEntries(NAMES.map((name) => [name, [PAYLOADS[name]]]));
  await vi.waitFor(() => expect(received).toEqual(expected), WAIT);
});

it("lässt einen gescheiterten Job wiederholen", async () => {
  failing = "media.process";
  const id = await jobs.boss.send("media.process", { mediaId: "medium-2" });
  await vi.waitFor(async () => {
    const [job] = await jobs.boss.findJobs("media.process", { id: id! });
    expect(job).toMatchObject({ state: "retry", retryLimit: 5 });
  }, WAIT);
});

it("plant das Aufräumen unbenutzter Uploads täglich um 03:17 Uhr deutscher Zeit ein", async () => {
  expect(await jobs.boss.getSchedules()).toEqual([
    expect.objectContaining({ name: "media.cleanup", cron: "17 3 * * *", timezone: "Europe/Berlin" })
  ]);
});
