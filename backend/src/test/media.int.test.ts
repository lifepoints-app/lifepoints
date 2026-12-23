import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { media } from "../db/schema.js";
import { api, createTestApp, jobsFor, runJob, signUp, type TestApp, testJpeg } from "./helpers.js";

// Der worker schreibt in Speicher und Datenbank ohne gemeinsame Transaktion. Hier fällt jeder dieser Schritte einmal aus,
// und der Post kann zu jedem Zeitpunkt gelöscht werden.
const STEPS = ["Anzeigebild ablegen", "Vorschaubild ablegen", "Status speichern", "Upload löschen"] as const;
const DELETE_JOB = "Lösch-Job anlegen";
type Step = (typeof STEPS)[number] | typeof DELETE_JOB;
// „danach“: Der Schritt hat gewirkt, nur die Antwort ging verloren
type Fault = { readonly step: Step; readonly when: "davor" | "danach" };
const faultsOf = (steps: readonly Step[]): readonly Fault[] =>
  steps.flatMap((step) => (["davor", "danach"] as const).map((when) => ({ step, when })));

let t: TestApp;
let taskId: string;
let restore: () => void = () => undefined;

beforeAll(async () => {
  t = await createTestApp();
  taskId = (await api(t, await signUp(t)).get("/tasks?limit=1")).body.data[0].id;
});
afterEach(() => {
  restore();
  t.setModerate(null);
});
afterAll(async () => t?.close());

const createPost = async () => {
  const author = await signUp(t);
  const { run } = (await api(t, author).post("/runs", { taskId, complete: true })).body;
  const { mediaId, upload } = (
    await api(t, author).post("/media/uploads", { purpose: "post", contentType: "image/jpeg" })
  ).body;
  t.storage.objects.set(upload.fields.key, await testJpeg());
  const res = await api(t, author).post("/posts", { mediaId, taskRunId: run.id });
  expect(res.status).toBe(201);
  return { id: res.body.id as string, mediaId: mediaId as string, author };
};
type Post = Awaited<ReturnType<typeof createPost>>;

const process = (post: Post) => runJob(t, "media.process", post.mediaId);
const filesOf = (post: Post) => [...t.storage.objects.keys()].filter((key) => key.includes(post.mediaId)).sort();
const mediaRowsOf = (post: Post) => t.deps.database.db.select().from(media).where(eq(media.id, post.mediaId));

const runDeleteJobs = async (post: Post) => {
  for (const data of await jobsFor(t, "media.delete", post.mediaId)) await t.handlers["media.delete"](data);
};

// Meldet jeden Schritt der Verarbeitung an `onStep` (vor und nach seiner Wirkung). Wirft `onStep`, scheitert der Schritt.
const watchSteps = (onStep: (step: Step, when: Fault["when"]) => Promise<void>) => {
  const storage = t.storage as { -readonly [K in "put" | "remove"]: TestApp["storage"][K] };
  const { db } = t.deps.database;
  const { put, remove } = storage;
  const update = db.update;
  const send = t.boss.send;
  const run = async <T>(step: Step, action: () => Promise<T>): Promise<T> => {
    await onStep(step, "davor");
    const result = await action();
    await onStep(step, "danach");
    return result;
  };
  storage.put = (key, body, type) =>
    run(key.endsWith("display.webp") ? "Anzeigebild ablegen" : "Vorschaubild ablegen", () => put(key, body, type));
  storage.remove = (keys) => run("Upload löschen", () => remove(keys));
  db.update = ((table: Parameters<typeof update>[0]) => {
    if (table !== media) return update.call(db, table);
    return {
      set: (values: object) => ({
        where: (condition: ReturnType<typeof eq>) => ({
          returning: () =>
            run("Status speichern", async () => update.call(db, media).set(values).where(condition).returning())
        })
      })
    };
  }) as typeof update;
  t.boss.send = ((...args: Parameters<typeof send>) => run(DELETE_JOB, () => send.apply(t.boss, args))) as typeof send;
  restore = () => {
    Object.assign(storage, { put, remove });
    db.update = update;
    t.boss.send = send;
    restore = () => undefined;
  };
};

const outage = new Error("absichtlich ausgefallen");

describe("post gelöscht und ein Schritt der Bildverarbeitung fällt aus", () => {
  const deletePost = async (post: Post) => {
    expect((await api(t, post.author).del(`/posts/${post.id}`)).status).toBe(204);
    // Ungünstigster Fall: Der Lösch-Job läuft sofort, also vor allem, was der worker danach noch ablegt
    await runDeleteJobs(post);
  };

  // Löschen beim genannten Schritt oder erst, nachdem der Versuch gescheitert ist
  const cases = faultsOf([...STEPS, DELETE_JOB]).flatMap((fault) =>
    ([...STEPS, "nach dem Fehlschlag"] as const).map((deletedAt) => ({ ...fault, deletedAt }))
  );

  it.each(cases)("gelöscht: $deletedAt, Ausfall $when: $step", async ({ step, when, deletedAt }) => {
    const post = await createPost();
    let deleted = false;
    let failed = false;
    let busy = false;
    watchSteps(async (current, moment) => {
      if (busy) return; // Schritte des Löschens selbst
      if (!deleted && current === deletedAt && moment === "davor") {
        deleted = true;
        busy = true;
        await deletePost(post);
        busy = false;
      }
      if (!failed && current === step && moment === when) {
        failed = true;
        throw outage;
      }
    });
    // Nicht jeder Schritt kommt vor, wenn der Post früh gelöscht wurde: dann gelingt schon der erste Versuch
    const error = await process(post).then(
      () => null,
      (e: unknown) => e
    );
    restore();
    expect(error).toBe(failed ? outage : null);
    if (!deleted) await deletePost(post);
    if (failed) await process(post);
    await runDeleteJobs(post);

    expect(filesOf(post)).toEqual([]);
    expect(await mediaRowsOf(post)).toEqual([]);
  });

  // pg-boss gibt nach dem letzten Versuch auf: Dann muss das Löschen allein alles finden
  it.each<[string, (post: Post) => Promise<unknown>]>([
    ["Post", deletePost],
    [
      "Konto",
      async (post) => {
        const res = await t.app.inject({
          method: "POST",
          url: "/api/auth/delete-user",
          headers: {
            cookie: post.author.cookie,
            "content-type": "application/json",
            origin: "http://localhost:6767"
          },
          payload: {}
        });
        expect(res.statusCode).toBe(200);
      }
    ]
  ])("%s löschen entfernt auch Bilder einer endgültig gescheiterten Verarbeitung", async (_label, remove) => {
    const post = await createPost();
    watchSteps(async (step, when) => {
      if (step === "Status speichern" && when === "davor") throw outage;
    });
    await expect(process(post)).rejects.toBe(outage);
    restore();
    expect(filesOf(post).filter((key) => key.startsWith("media/"))).toHaveLength(2);

    await remove(post);
    await runDeleteJobs(post);
    expect(filesOf(post)).toEqual([]);
  });
});

describe("ein Schritt der Bildverarbeitung fällt aus, der Wiederholversuch gelingt", () => {
  // Status und Dateien, dazu ob ein fremdes Konto den Post sieht
  const stateOf = async (post: Post) => ({
    post: (await api(t, post.author).get(`/posts/${post.id}`)).body.status,
    visible: (await api(t, await signUp(t)).get(`/posts/${post.id}`)).status === 200,
    files: filesOf(post).map((key) => key.split("/")[0])
  });

  const failOnce = async (post: Post, fault: Fault) => {
    watchSteps(async (step, when) => {
      if (step === fault.step && when === fault.when) throw outage;
    });
    await expect(process(post)).rejects.toBe(outage);
    restore();
  };

  it.each(faultsOf(STEPS))("veröffentlicht den Post und löscht das Original (Ausfall $when: $step)", async (fault) => {
    const post = await createPost();
    await failOnce(post, fault);
    expect(await stateOf(post)).toMatchObject({ post: "processing", visible: false });

    await process(post);
    expect(await stateOf(post)).toEqual({ post: "published", visible: true, files: ["media", "media"] });
  });

  it.each(faultsOf(["Status speichern", "Upload löschen"]))(
    "sperrt ein auffälliges Bild und löscht das Original (Ausfall $when: $step)",
    async (fault) => {
      t.setModerate(async () => ({ flagged: true, categories: ["sexual"] }));
      const post = await createPost();
      await failOnce(post, fault);
      expect((await stateOf(post)).visible).toBe(false);

      await process(post);
      expect(await stateOf(post)).toEqual({ post: "hidden", visible: false, files: [] });
    }
  );
});
