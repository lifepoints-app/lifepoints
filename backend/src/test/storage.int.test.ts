import { DeleteBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Env } from "../config/env.js";
import { createS3Storage, ensureBucket, type Storage } from "../modules/media/storage.js";

// Prüft gegen einen echten S3-Speicher (RustFS aus docker-compose.yml), ob er Regeln auch durchsetzt.
// Ohne TEST_S3_ENDPOINT übersprungen; welche Regeln wir senden, prüft storage.test.ts immer.
const endpoint = process.env.TEST_S3_ENDPOINT;

describe.skipIf(!endpoint)("S3-Speicher", () => {
  // Eigener Bucket: Der des Dev-Stacks bleibt unberührt
  const bucket = `lifepoints-test-${Date.now()}`;
  const env = {
    S3_ENDPOINT: endpoint,
    S3_FORCE_PATH_STYLE: true,
    S3_REGION: "us-east-1",
    S3_BUCKET: bucket,
    S3_ACCESS_KEY_ID: "lifepoints",
    S3_SECRET_ACCESS_KEY: "lifepoints-dev-secret",
    MEDIA_PUBLIC_URL: `${endpoint}/${bucket}`
  } as Env;
  const files = [
    "media/u/m/display.webp",
    "uploads/u/m",
    "uploads/klein",
    "uploads/genau",
    "uploads/leer",
    "uploads/gross"
  ];
  let storage: Storage;

  beforeAll(async () => {
    expect(await ensureBucket(env)).toBe("created");
    storage = createS3Storage(env);
  });
  afterAll(async () => {
    await storage?.remove(files);
    const client = new S3Client({
      endpoint: endpoint!,
      forcePathStyle: true,
      region: env.S3_REGION,
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
    });
    await client.send(new DeleteBucketCommand({ Bucket: bucket }));
  });

  describe("Upload der App", () => {
    const MAX = 1000;
    // Wie die App: alle Felder, die Datei zuletzt
    const upload = async (key: string, size: number) => {
      const { url, fields } = await storage.presignUpload(key, "image/jpeg", MAX);
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) form.append(name, value);
      form.append("file", new Blob([new Uint8Array(size)], { type: "image/jpeg" }), "bild.jpg");
      const res = await fetch(url, { method: "POST", body: form });
      const error = (await res.text()).match(/<Code>(.*?)<\/Code>/)?.[1] ?? null;
      return { error, stored: (await storage.head(key))?.size ?? null };
    };

    it.each([
      ["uploads/klein", 1],
      ["uploads/genau", MAX]
    ])("nimmt eine Datei bis zur erlaubten Größe an (%s)", async (key, size) => {
      expect(await upload(key, size)).toEqual({ error: null, stored: size });
    });

    // Der Fehlercode zeigt, dass unsere Grenze greift: Leere Dateien lehnt RustFS sonst mit einem anderen ab
    it.each([
      ["uploads/gross", MAX + 1, "EntityTooLarge"],
      ["uploads/leer", 0, "EntityTooSmall"]
    ])("lehnt eine zu große oder leere Datei ab (%s)", async (key, size, error) => {
      expect(await upload(key, size)).toEqual({ error, stored: null });
    });
  });

  describe("Zugriff ohne Anmeldung", () => {
    const [image, original] = ["media/u/m/display.webp", "uploads/u/m"] as const;
    const status = async (method: string, path: string, body?: string) =>
      (await fetch(`${endpoint}/${bucket}/${path}`, { method, ...(body ? { body } : {}) })).status;

    beforeAll(async () => {
      await storage.put(image, Buffer.from("bild"), "image/webp");
      await storage.put(original, Buffer.from("original"), "image/jpeg");
    });

    it("liest verarbeitete Bilder, aber weder Originale noch die Dateiliste", async () => {
      expect(await (await fetch(storage.publicUrl(image))).text()).toBe("bild");
      expect(await status("GET", original)).toBe(403);
      expect(await status("GET", "?list-type=2")).toBe(403);
    });

    it("ändert und löscht nichts", async () => {
      expect(await status("PUT", image, "ersetzt")).toBe(403);
      expect(await status("DELETE", image)).toBe(403);
      expect((await storage.get(image)).toString()).toBe("bild");
    });
  });
});
