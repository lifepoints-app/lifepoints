import { parseEnv } from "../config/env.js";
import { createDatabase } from "../db/client.js";
import { createHandlers } from "../jobs/handlers.js";
import { JOB_NAMES, startJobs } from "../jobs/queue.js";
import { registerJobs } from "../jobs/register.js";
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

await registerJobs(jobs.boss, handlers);
console.info(`[worker] bereit: ${JOB_NAMES.join(", ")}`);

const shutdown = async () => {
  await jobs.stop();
  await database.pool.end();
  process.exit(0);
};
process.once("SIGTERM", () => void shutdown());
process.once("SIGINT", () => void shutdown());
