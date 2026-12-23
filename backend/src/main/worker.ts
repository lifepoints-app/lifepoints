import { parseEnv } from "../config/env.js";
import { createDatabase } from "../db/client.js";
import { createHandlers } from "../jobs/handlers.js";
import { JOB_NAMES, type JobPayloads, startJobs } from "../jobs/queue.js";
import Email from "../modules/email/index.js";
import Media from "../modules/media/index.js";
import Moderation from "../modules/moderation/index.js";

const env = parseEnv(process.env);
const database = createDatabase(env.DATABASE_URL, 5);
const jobs = await startJobs(env.DATABASE_URL, { supervise: true });

if (!env.OPENAI_API_KEY)
  console.warn("[worker] OPENAI_API_KEY fehlt: Bilder und Texte werden nicht automatisch geprüft.");

const handlers = createHandlers({
  env,
  database,
  send: jobs.send,
  storage: Media.createS3Storage(env),
  sendMail: Email.createMailer(env.SMTP_URL, env.MAIL_FROM),
  moderate: Moderation.createModerator(env.OPENAI_API_KEY),
  fetch
});

for (const name of JOB_NAMES) {
  const handle = handlers[name] as (data: JobPayloads[typeof name]) => Promise<void>;
  await jobs.boss.work<JobPayloads[typeof name]>(name, { batchSize: 1 }, async (batch) => {
    for (const job of batch) await handle(job.data);
  });
}
// Geplante Jobs (pg-boss übernimmt die Zeitsteuerung, auch bei mehreren worker-Instanzen nur einmal)
await jobs.boss.schedule("media.cleanup", "17 3 * * *", {}, { tz: "Europe/Berlin" });
console.info(`[worker] bereit: ${JOB_NAMES.join(", ")}`);

const shutdown = async () => {
  await jobs.stop();
  await database.pool.end();
  process.exit(0);
};
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());
