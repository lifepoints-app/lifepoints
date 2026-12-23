import type { PgBoss } from "pg-boss";

import type { Handlers } from "./handlers.js";
import { JOB_NAMES, type JobPayloads } from "./queue.js";

// Geplante Jobs (pg-boss übernimmt die Zeitsteuerung, auch bei mehreren worker-Instanzen nur einmal)
export const scheduleJobs = (boss: PgBoss): Promise<void> =>
  boss.schedule("media.cleanup", "17 3 * * *", {}, { tz: "Europe/Berlin" });

// Verbindet jeden Job mit seinem Handler und legt die Zeitpläne an. Ab hier arbeitet der worker Jobs ab.
export const registerJobs = async (boss: PgBoss, handlers: Handlers): Promise<void> => {
  for (const name of JOB_NAMES) {
    const handle = handlers[name] as (data: JobPayloads[typeof name]) => Promise<void>;
    await boss.work<JobPayloads[typeof name]>(name, { batchSize: 1 }, async (batch) => {
      for (const job of batch) await handle(job.data);
    });
  }
  await scheduleJobs(boss);
};
