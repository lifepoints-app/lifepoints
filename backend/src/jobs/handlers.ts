import type { Env } from "../config/env.js";
import { type Database, withTransaction } from "../db/client.js";
import type { SendMail } from "../modules/email/index.js";
import Media, { type Storage } from "../modules/media/index.js";
import type { Moderate } from "../modules/moderation/index.js";
import Social from "../modules/social/index.js";
import Users from "../modules/users/index.js";
import type { JobName, JobPayloads, SendJob } from "./queue.js";

const UNUSED_UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export type WorkerDeps = {
  readonly env: Env;
  readonly database: Database;
  readonly send: SendJob;
  readonly storage: Storage;
  readonly sendMail: SendMail;
  readonly moderate: Moderate;
  readonly fetch: typeof fetch;
};

export type Handlers = { readonly [N in JobName]: (data: JobPayloads[N]) => Promise<void> };

// Reaktionen auf Ereignisse und Hintergrundaufgaben. Wirft ein Handler, wiederholt pg-boss den Job.
export const createHandlers = (deps: WorkerDeps): Handlers => ({
  "email.send": (mail) => deps.sendMail(mail),

  "media.process": async ({ mediaId, ownerId }) => {
    const outcome = await Media.processUpload(deps.database.db, deps.storage, deps.moderate, mediaId, ownerId);
    if (outcome.status === "skipped") return;
    // Eigener Job: Scheitert der Speicher, wird nur das Löschen wiederholt
    if (outcome.status === "deleted") return deps.send("media.delete", { keys: outcome.files });
    if (outcome.media.purpose === "post") {
      await Social.finalizePostMedia(deps.database.db, deps.moderate, outcome);
    } else if (outcome.status === "ready" && outcome.media.displayKey) {
      const { ownerId, id, displayKey } = outcome.media;
      const url = deps.storage.publicUrl(displayKey);
      const applied = await Users.applyAvatar(deps.database.db, ownerId, id, url);
      // Erst jetzt den alten Avatar entfernen, damit nie ein leeres Bild angezeigt wird. Eintrag und Lösch-Job in einer
      // Transaktion: Scheitert der Speicher, wiederholt der Lösch-Job, und keine Datei bleibt ohne Eintrag liegen.
      if (applied)
        await withTransaction(deps.database, async (tx, sql) => {
          const keys = await Media.retireAvatars(tx, ownerId, id);
          if (keys.length > 0) await deps.send("media.delete", { keys }, sql);
        });
      // Inzwischen entfernt oder durch einen neueren Avatar ersetzt: die Dateien braucht niemand. Ausnahme bei einem
      // Wiederholversuch: Das Bild wird noch angezeigt, bis der neuere Avatar fertig ist; der räumt es dann weg.
      else if ((await Users.getUser(deps.database.db, ownerId))?.image !== url)
        await Media.discardMedia(deps.database.db, deps.storage, outcome.media);
    }
  },

  "media.delete": ({ keys }) => deps.storage.remove(keys),

  "media.cleanup": async () => {
    // Eintrag und Lösch-Job in einer Transaktion: Scheitert der Speicher, wiederholt der Lösch-Job
    await withTransaction(deps.database, async (tx, sql) => {
      const keys = await Media.removeUnusedUploads(tx, new Date(Date.now() - UNUSED_UPLOAD_TTL_MS));
      if (keys.length > 0) await deps.send("media.delete", { keys }, sql);
    });
  },

  // TaskCompleted: Analytics (Retention nach Kernaktionen). Weitere Reaktionen (Trophäen, Jackpot, Truhen) folgen nach dem MVP.
  "task.completed": async (event) => {
    if (!deps.env.POSTHOG_KEY) return;
    const res = await deps.fetch(`${deps.env.POSTHOG_HOST}/capture/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: deps.env.POSTHOG_KEY,
        event: "task_completed",
        distinct_id: event.userId,
        timestamp: event.completedAt,
        properties: { task_id: event.taskId, lifepoints: event.lifepoints, $process_person_profile: false }
      })
    });
    if (!res.ok) throw new Error(`PostHog: ${res.status}`);
  }
});
