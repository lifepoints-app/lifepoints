import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Env } from "../../config/env.js";
import { createS3Storage, ensureBucket, type Storage } from "./storage.js";

// S3 beantwortet DeleteObjects mit 200, auch wenn einzelne Dateien nicht gelöscht wurden. Die Fehler stehen nur im Body.
describe("createS3Storage: remove", () => {
  let server: Server;
  let storage: Storage;
  let failing: Record<string, string>;
  let requested: string[][];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        const keys = [...body.matchAll(/<Key>(.*?)<\/Key>/g)].map((match) => match[1]!);
        requested.push(keys);
        const errors = keys
          .filter((key) => failing[key])
          .map((key) => `<Error><Key>${key}</Key><Code>${failing[key]}</Code><Message>x</Message></Error>`);
        res.writeHead(200, { "content-type": "application/xml" });
        res.end(`<?xml version="1.0" encoding="UTF-8"?><DeleteResult>${errors.join("")}</DeleteResult>`);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    storage = createS3Storage({
      S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      S3_FORCE_PATH_STYLE: true,
      S3_REGION: "us-east-1",
      S3_BUCKET: "test",
      S3_ACCESS_KEY_ID: "test",
      S3_SECRET_ACCESS_KEY: "test",
      MEDIA_PUBLIC_URL: "http://media.test"
    } as Env);
  });
  beforeEach(() => {
    failing = {};
    requested = [];
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("gelingt, wenn S3 keinen Fehler meldet", async () => {
    await expect(storage.remove(["uploads/a", "media/b"])).resolves.toBeUndefined();
    expect(requested).toEqual([["uploads/a", "media/b"]]);
  });

  it("scheitert, wenn S3 eine einzelne Datei nicht löschen konnte", async () => {
    failing = { "media/b": "InternalError" };
    await expect(storage.remove(["uploads/a", "media/b"])).rejects.toThrow("media/b: InternalError");
  });

  it("wertet schon gelöschte Dateien nicht als Fehler, andere daneben schon", async () => {
    failing = { "uploads/a": "NoSuchKey" };
    await expect(storage.remove(["uploads/a", "media/b"])).resolves.toBeUndefined();
    failing = { "uploads/a": "NoSuchKey", "media/b": "AccessDenied" };
    await expect(storage.remove(["uploads/a", "media/b"])).rejects.toThrow("media/b: AccessDenied");
  });

  // Mehr als 1000 Dateien gehen in mehreren Anfragen an S3
  it("versucht alle Dateien und scheitert auch bei einem Fehler in der ersten von zwei Anfragen", async () => {
    const keys = Array.from({ length: 1001 }, (_, i) => `media/${i}`);
    failing = { "media/0": "InternalError" };
    await expect(storage.remove(keys)).rejects.toThrow("media/0: InternalError");
    expect(requested.map((chunk) => chunk.length)).toEqual([1000, 1]);
  });
});

// Welche Regeln wir an S3 schicken. Ob ein echter Speicher sie durchsetzt, prüft src/test/storage.int.test.ts.
describe("Regeln für den Bucket", () => {
  let server: Server;
  let env: Env;
  const received: { readonly method: string; readonly url: string; readonly body: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        received.push({ method: req.method!, url: req.url!, body });
        res.writeHead(200).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    env = {
      S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      S3_FORCE_PATH_STYLE: true,
      S3_REGION: "us-east-1",
      S3_BUCKET: "test",
      S3_ACCESS_KEY_ID: "test",
      S3_SECRET_ACCESS_KEY: "test",
      MEDIA_PUBLIC_URL: "http://media.test"
    } as Env;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("begrenzt einen Upload auf 1 Byte bis zur erlaubten Größe", async () => {
    const { fields } = await createS3Storage(env).presignUpload("uploads/a", "image/jpeg", 123);
    const policy = JSON.parse(Buffer.from(fields.Policy!, "base64").toString()) as { conditions: unknown[] };
    expect(policy.conditions).toContainEqual(["content-length-range", 1, 123]);
  });

  it("gibt nur das Lesen verarbeiteter Bilder frei", async () => {
    expect(await ensureBucket(env)).toBe("exists");
    const request = received.find(({ method, url }) => method === "PUT" && url.includes("policy"));
    expect((JSON.parse(request!.body) as { Statement: unknown }).Statement).toEqual([
      {
        Effect: "Allow",
        Principal: { AWS: ["*"] },
        Action: ["s3:GetObject"],
        Resource: ["arn:aws:s3:::test/media/*"]
      }
    ]);
  });
});
