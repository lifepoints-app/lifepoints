import { eq, sql } from "drizzle-orm";
import type { PoolClient } from "pg";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { media, posts } from "../db/schema.js";
import { api, createTestApp, jobsFor, runDeleteJobs, runJob, signUp, type TestApp, testJpeg } from "./helpers.js";

// Der worker schreibt in Speicher und Datenbank ohne gemeinsame Transaktion. Hier fällt jeder dieser Schritte einmal aus,
// und der Post kann zu jedem Zeitpunkt gelöscht werden. „Status speichern“ ist die Transaktion, die auch den Lösch-Job anlegt.
const STEPS = ["Anzeigebild ablegen", "Vorschaubild ablegen", "Status speichern"] as const;
const DELETE_JOB = "Lösch-Job anlegen";
const DELETE_FILES = "Dateien löschen";
type Step = (typeof STEPS)[number] | typeof DELETE_JOB | typeof DELETE_FILES;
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
const filesOf = (post: Pick<Post, "mediaId">) =>
  [...t.storage.objects.keys()].filter((key) => key.includes(post.mediaId)).sort();
const mediaRowsOf = (post: Pick<Post, "mediaId">) =>
  t.deps.database.db.select().from(media).where(eq(media.id, post.mediaId));

// Meldet jeden Schritt der Verarbeitung an `onStep` (vor und nach seiner Wirkung). Wirft `onStep`, scheitert der Schritt.
const watchSteps = (onStep: (step: Step, when: Fault["when"]) => Promise<void>) => {
  const storage = t.storage as { -readonly [K in "put" | "remove"]: TestApp["storage"][K] };
  const { pool } = t.deps.database;
  const { put, remove } = storage;
  const connect = pool.connect;
  const send = t.boss.send;
  const run = async <T>(step: Step, action: () => Promise<T>): Promise<T> => {
    await onStep(step, "davor");
    const result = await action();
    await onStep(step, "danach");
    return result;
  };
  storage.put = (key, body, type) =>
    run(key.endsWith("display.webp") ? "Anzeigebild ablegen" : "Vorschaubild ablegen", () => put(key, body, type));
  storage.remove = (keys) => run(DELETE_FILES, () => remove(keys));
  // Transaktionen holen sich den Client per Promise, einzelne Abfragen des Pools per Callback
  pool.connect = ((callback?: () => void) => {
    if (callback) return (connect as (cb: () => void) => void).call(pool, callback);
    return (connect as () => Promise<PoolClient>).call(pool).then((client) => {
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      const own = client as unknown as { query?: typeof query };
      own.query = async (...args) => {
        if (args[0] === "BEGIN") await onStep("Status speichern", "davor");
        // Danach geht der Client zurück in den Pool: wieder die eigentliche Methode verwenden
        if (args[0] === "COMMIT" || args[0] === "ROLLBACK") delete own.query;
        const result = await query(...args);
        if (args[0] === "COMMIT") await onStep("Status speichern", "danach");
        return result;
      };
      return client;
    });
  }) as typeof connect;
  t.boss.send = ((...args: Parameters<typeof send>) => run(DELETE_JOB, () => send.apply(t.boss, args))) as typeof send;
  restore = () => {
    Object.assign(storage, { put, remove });
    pool.connect = connect;
    t.boss.send = send;
    restore = () => undefined;
  };
};

const outage = new Error("absichtlich ausgefallen");

describe("post gelöscht und ein Schritt der Bildverarbeitung fällt aus", () => {
  const deletePost = async (post: Post) => {
    expect((await api(t, post.author).del(`/posts/${post.id}`)).status).toBe(204);
    // Ungünstigster Fall: Der Lösch-Job läuft sofort, also vor allem, was der worker danach noch ablegt
    await runDeleteJobs(t, post.mediaId);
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
    await runDeleteJobs(t, post.mediaId);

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
    await runDeleteJobs(t, post.mediaId);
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

  it.each(faultsOf([...STEPS, DELETE_JOB]))(
    "veröffentlicht den Post und löscht das Original (Ausfall $when: $step)",
    async (fault) => {
      const post = await createPost();
      await failOnce(post, fault);
      expect(await stateOf(post)).toMatchObject({ post: "processing", visible: false });

      await process(post);
      await runDeleteJobs(t, post.mediaId);
      expect(await stateOf(post)).toEqual({ post: "published", visible: true, files: ["media", "media"] });
    }
  );

  it.each(faultsOf(["Status speichern", DELETE_JOB]))(
    "sperrt ein auffälliges Bild und löscht das Original (Ausfall $when: $step)",
    async (fault) => {
      t.setModerate(async () => ({ flagged: true, categories: ["sexual"] }));
      const post = await createPost();
      await failOnce(post, fault);
      expect((await stateOf(post)).visible).toBe(false);

      await process(post);
      await runDeleteJobs(t, post.mediaId);
      expect(await stateOf(post)).toEqual({ post: "hidden", visible: false, files: [] });
    }
  );

  // Der erste Versuch hat schon Bilder abgelegt, erst der zweite stuft das Bild als auffällig ein
  it.each<Fault>([
    { step: "Anzeigebild ablegen", when: "danach" },
    ...faultsOf(["Vorschaubild ablegen"]),
    { step: "Status speichern", when: "davor" }
  ])("löscht schon abgelegte Bilder, wenn erst der Wiederholversuch sperrt (Ausfall $when: $step)", async (fault) => {
    const post = await createPost();
    await failOnce(post, fault);
    expect((await stateOf(post)).files).toContain("media");

    t.setModerate(async () => ({ flagged: true, categories: ["sexual"] }));
    await process(post);
    await runDeleteJobs(t, post.mediaId);
    expect(await stateOf(post)).toEqual({ post: "hidden", visible: false, files: [] });
  });
});

describe("der Speicher löscht nichts", () => {
  // Zum Beispiel, weil dem S3-Schlüssel das Recht zum Löschen fehlt
  const denyRemove = () =>
    watchSteps(async (step) => {
      if (step === DELETE_FILES) throw outage;
    });

  it("veröffentlicht den Post trotzdem und löscht das Original später", async () => {
    const post = await createPost();
    denyRemove();
    await process(post);
    expect((await api(t, await signUp(t)).get(`/posts/${post.id}`)).body.status).toBe("published");
    await expect(runDeleteJobs(t, post.mediaId)).rejects.toBe(outage);
    restore();

    await runDeleteJobs(t, post.mediaId);
    expect(filesOf(post).map((key) => key.split("/")[0])).toEqual(["media", "media"]);
  });

  it("zeigt den neuen Avatar trotzdem an und löscht das Original später", async () => {
    const user = await signUp(t);
    const { mediaId, upload } = (
      await api(t, user).post("/media/uploads", { purpose: "avatar", contentType: "image/jpeg" })
    ).body;
    t.storage.objects.set(upload.fields.key, await testJpeg());
    expect((await api(t, user).patch("/me", { avatarMediaId: mediaId })).status).toBe(200);
    denyRemove();
    await runJob(t, "media.process", mediaId);
    expect((await api(t, user).get("/me")).body).toMatchObject({
      avatarStatus: null,
      image: expect.stringContaining(mediaId)
    });
    restore();

    await runDeleteJobs(t, mediaId);
    expect(filesOf({ mediaId }).map((key) => key.split("/")[0])).toEqual(["media", "media"]);
  });
});

// Die Bilder sind öffentlich abrufbar: Aufnahmeort und Kameradaten des Originals dürfen nicht darin stehen
describe("Metadaten des Originals", () => {
  const exif = {
    IFD0: { Copyright: "geheim", Model: "Kamera-geheim" },
    IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 31/1 12/1", GPSLongitudeRef: "E", GPSLongitude: "13/1 24/1 18/1" }
  };
  const GPS_POINTER = Buffer.from([0x25, 0x88]); // EXIF-Tag 0x8825, little endian

  it.each(["jpeg", "png", "webp"] as const)("stehen bei %s weder im Anzeige- noch im Vorschaubild", async (format) => {
    const author = await signUp(t);
    const { mediaId, upload } = (
      await api(t, author).post("/media/uploads", { purpose: "avatar", contentType: `image/${format}` })
    ).body;
    const original = await sharp(await testJpeg())
      .withExif(exif)
      .toFormat(format)
      .toBuffer();
    // Gegenprobe: Das Original enthält alles
    const originalExif = (await sharp(original).metadata()).exif!;
    expect(originalExif.includes("Kamera-geheim")).toBe(true);
    expect(originalExif.includes(GPS_POINTER)).toBe(true);
    t.storage.objects.set(upload.fields.key, original);
    expect((await api(t, author).patch("/me", { avatarMediaId: mediaId })).status).toBe(200);
    await runJob(t, "media.process", mediaId);

    const files = filesOf({ mediaId }).filter((key) => key.startsWith("media/"));
    expect(files).toEqual([`media/${author.id}/${mediaId}/display.webp`, `media/${author.id}/${mediaId}/thumb.webp`]);
    for (const key of files) {
      const file = t.storage.objects.get(key)!;
      const { exif: kept, xmp, iptc } = await sharp(file).metadata();
      expect({ key, kept, xmp, iptc }).toEqual({ key, kept: undefined, xmp: undefined, iptc: undefined });
      expect(file.includes("geheim")).toBe(false);
    }
  });
});

// Post und Verarbeitungs-Job gehören zusammen: Ohne Job bliebe der Post für immer „processing“, ein Job ohne Post
// verarbeitete ein Bild, das niemand sieht.
describe("Anlegen eines Posts scheitert am Verarbeitungs-Job", () => {
  it.each(["davor", "danach"] as const)("%s: weder Post noch Job bleiben, ein neuer Versuch gelingt", async (when) => {
    const author = await signUp(t);
    const { run } = (await api(t, author).post("/runs", { taskId, complete: true })).body;
    const { mediaId, upload } = (
      await api(t, author).post("/media/uploads", { purpose: "post", contentType: "image/jpeg" })
    ).body;
    t.storage.objects.set(upload.fields.key, await testJpeg());
    const create = () => api(t, author).post("/posts", { mediaId, taskRunId: run.id });
    const state = async () => ({
      posts: (await t.deps.database.db.select().from(posts).where(eq(posts.mediaId, mediaId))).length,
      jobs: (await jobsFor(t, "media.process", mediaId)).length
    });

    const send = t.boss.send;
    t.boss.send = (async (...args: Parameters<typeof send>) => {
      const isProcessJob = (args[0] as unknown) === "media.process";
      if (isProcessJob && when === "davor") throw outage;
      const id = await send.apply(t.boss, args);
      if (isProcessJob) throw outage;
      return id;
    }) as typeof send;
    restore = () => {
      t.boss.send = send;
      restore = () => undefined;
    };
    expect((await create()).status).toBe(500);
    restore();
    expect(await state()).toEqual({ posts: 0, jobs: 0 });

    expect((await create()).status).toBe(201);
    expect(await state()).toEqual({ posts: 1, jobs: 1 });
  });
});

describe("nie benutzte Uploads aufräumen", () => {
  const cleanup = () => t.handlers["media.cleanup"]({});

  const oldUpload = async (purpose: "post" | "avatar" = "post", age = "2 days") => {
    const user = await signUp(t);
    const { mediaId, upload } = (await api(t, user).post("/media/uploads", { purpose, contentType: "image/jpeg" }))
      .body;
    t.storage.objects.set(upload.fields.key, await testJpeg());
    await t.deps.database.db.execute(sql`update media set created_at = now() - ${age}::interval where id = ${mediaId}`);
    return { user, mediaId: mediaId as string };
  };
  type Upload = Awaited<ReturnType<typeof oldUpload>>;

  // Verwendet den Upload über die API; gibt den HTTP-Status zurück
  const useAsPost = async ({ user, mediaId }: Upload) => {
    const { run } = (await api(t, user).post("/runs", { taskId, complete: true })).body;
    return (await api(t, user).post("/posts", { mediaId, taskRunId: run.id })).status;
  };
  const useAsAvatar = async ({ user, mediaId }: Upload) =>
    (await api(t, user).patch("/me", { avatarMediaId: mediaId })).status;

  // Wer gerade erst ein Bild gewählt hat, schreibt vielleicht noch am Text
  it.each(["post", "avatar"] as const)("löscht nach 24 Stunden, nicht früher (%s)", async (purpose) => {
    const [fresh, expired] = [await oldUpload(purpose, "23 hours"), await oldUpload(purpose, "25 hours")];
    await cleanup();
    for (const { mediaId } of [fresh, expired]) await runDeleteJobs(t, mediaId);

    expect(await mediaRowsOf(fresh)).toHaveLength(1);
    expect(filesOf(fresh)).toHaveLength(1);
    expect(await mediaRowsOf(expired)).toEqual([]);
    expect(filesOf(expired)).toEqual([]);
  });

  it("löscht die Datei auch, wenn der Speicher zuerst ausfällt", async () => {
    const upload = await oldUpload();
    watchSteps(async (step) => {
      if (step === DELETE_FILES) throw outage;
    });
    await cleanup();
    await expect(runDeleteJobs(t, upload.mediaId)).rejects.toBe(outage);
    restore();
    expect(await mediaRowsOf(upload)).toEqual([]);
    expect(filesOf(upload)).toHaveLength(1);

    await runJob(t, "media.delete", upload.mediaId);
    expect(filesOf(upload)).toEqual([]);
  });

  it.each(faultsOf([DELETE_JOB]))(
    "speichert Löschen und Lösch-Job nur zusammen (Ausfall $when: $step)",
    async (fault) => {
      const upload = await oldUpload();
      watchSteps(async (step, when) => {
        if (step === fault.step && when === fault.when) throw outage;
      });
      await expect(cleanup()).rejects.toBe(outage);
      restore();
      expect(await mediaRowsOf(upload)).toHaveLength(1);
      expect(await jobsFor(t, "media.delete", upload.mediaId)).toEqual([]);

      await cleanup();
      await runJob(t, "media.delete", upload.mediaId);
      expect(await mediaRowsOf(upload)).toEqual([]);
      expect(filesOf(upload)).toEqual([]);
    }
  );

  describe.each([
    { label: "Post", purpose: "post" as const, use: useAsPost, success: 201 },
    { label: "Avatar", purpose: "avatar" as const, use: useAsAvatar, success: 200 }
  ])("gleichzeitig als $label verwendet", ({ purpose, use, success }) => {
    it("verschont den Upload, wenn er schon reserviert, aber noch nicht gespeichert ist", async () => {
      const upload = await oldUpload(purpose);
      let running: Promise<void> | undefined;
      const send = t.boss.send;
      restore = () => {
        t.boss.send = send;
        restore = () => undefined;
      };
      // Der Job media.process entsteht in der Transaktion, die den Upload reserviert: Hier ist sie noch offen
      t.boss.send = (async (...args: Parameters<typeof send>) => {
        if ((args[0] as unknown) !== "media.process") return send.apply(t.boss, args);
        restore();
        running = cleanup();
        await vi.waitFor(async () => {
          const { rows } = await t.deps.database.db.execute(
            sql`select 1 from pg_stat_activity
                where datname = current_database() and wait_event_type = 'Lock' and query like 'delete from "media"%'`
          );
          expect(rows).toHaveLength(1);
        });
        return send.apply(t.boss, args);
      }) as typeof send;

      expect(await use(upload)).toBe(success);
      expect(running).toBeDefined();
      await running;

      expect(await jobsFor(t, "media.delete", upload.mediaId)).toEqual([]);
      await runJob(t, "media.process", upload.mediaId);
      expect(await mediaRowsOf(upload)).toMatchObject([{ status: "ready" }]);
      await runDeleteJobs(t, upload.mediaId);
      expect(filesOf(upload).map((key) => key.split("/")[0])).toEqual(["media", "media"]);
    });

    it("lehnt die Verwendung ab, wenn das Aufräumen schneller war", async () => {
      const upload = await oldUpload(purpose);
      const storage = t.storage as { head: TestApp["storage"]["head"] };
      const { head } = storage;
      restore = () => {
        storage.head = head;
        restore = () => undefined;
      };
      // Zwischen Prüfen und Reservieren des Uploads
      storage.head = async (key) => {
        restore();
        const result = await head(key);
        await cleanup();
        return result;
      };

      expect(await use(upload)).toBe(409);
      expect(await jobsFor(t, "media.process", upload.mediaId)).toEqual([]);
      await runJob(t, "media.delete", upload.mediaId);
      expect(await mediaRowsOf(upload)).toEqual([]);
      expect(filesOf(upload)).toEqual([]);
    });
  });
});
