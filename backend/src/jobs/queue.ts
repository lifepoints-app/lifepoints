import { PgBoss } from "pg-boss";

import type { SqlExecutor } from "../db/client.js";

// Alle Jobs mit ihren Nutzdaten. Ereignisse werden in derselben Transaktion wie die auslösende Änderung
// als Job gespeichert (Outbox-Prinzip), der worker arbeitet sie mit Wiederholversuchen ab.
export type JobPayloads = {
  "email.send": { readonly to: string; readonly subject: string; readonly html: string; readonly text: string };
  "media.process": { readonly mediaId: string; readonly ownerId?: string };
  "media.delete": { readonly keys: readonly string[] };
  // Geplanter Job (täglich): unbenutzte Uploads aufräumen
  "media.cleanup": Record<string, never>;
  "task.completed": {
    readonly userId: string;
    readonly runId: string;
    readonly taskId: string;
    readonly lifepoints: number;
    readonly completedAt: string;
  };
};
export type JobName = keyof JobPayloads;

// Vollständigkeit wird vom Typsystem geprüft: ein neuer Job fehlt hier sonst mit Compilerfehler.
const JOB_REGISTRY: Readonly<Record<JobName, true>> = {
  "email.send": true,
  "media.process": true,
  "media.delete": true,
  "media.cleanup": true,
  "task.completed": true
};
export const JOB_NAMES = Object.keys(JOB_REGISTRY) as readonly JobName[];

export type SendJob = <N extends JobName>(name: N, data: JobPayloads[N], via?: SqlExecutor) => Promise<void>;

export type Jobs = {
  readonly send: SendJob;
  readonly boss: PgBoss;
  readonly stop: () => Promise<void>;
};

export const startJobs = async (connectionString: string, opts: { readonly supervise: boolean }): Promise<Jobs> => {
  // Nur der worker übernimmt Wartung und Zeitpläne; die API legt nur Jobs an.
  const boss = new PgBoss({ connectionString, max: 3, supervise: opts.supervise, schedule: opts.supervise });
  boss.on("error", (error) => console.error("[pg-boss]", error));
  await boss.start();
  for (const name of JOB_NAMES) {
    await boss.createQueue(name, { retryLimit: 5, retryDelay: 30, retryBackoff: true });
  }
  const send: SendJob = async (name, data, via) => {
    await boss.send(name, data, via ? { db: via } : {});
  };
  return { send, boss, stop: () => boss.stop({ graceful: true }) };
};
