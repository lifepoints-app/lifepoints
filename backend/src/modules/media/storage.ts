import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";

import type { Env } from "../../config/env.js";

export type PresignedUpload = {
  readonly url: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly expiresAt: Date;
};

// Dateispeicher als Sammlung von Funktionen. Tests ersetzen ihn durch eine In-Memory-Variante.
export type Storage = {
  readonly presignUpload: (key: string, contentType: string, maxBytes: number) => Promise<PresignedUpload>;
  readonly head: (key: string) => Promise<{ readonly size: number; readonly contentType: string | null } | null>;
  readonly get: (key: string) => Promise<Buffer>;
  readonly put: (key: string, body: Buffer, contentType: string) => Promise<void>;
  readonly remove: (keys: readonly string[]) => Promise<void>;
  readonly publicUrl: (key: string) => string;
};

const UPLOAD_TTL_SECONDS = 10 * 60;

const isNotFound = (error: unknown): boolean => {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
};

// S3-kompatibler EU-Speicher. Die App lädt direkt dorthin hoch; die Datei geht nicht über unseren Server.
export const createS3Storage = (env: Env): Storage => {
  const base = {
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY }
  };
  const internal = new S3Client({ ...base, ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}) });
  // Signiert mit der Adresse, unter der die App den Speicher erreicht (lokal localhost statt Docker-Hostname)
  const publicEndpoint = env.S3_PUBLIC_ENDPOINT ?? env.S3_ENDPOINT;
  const presigner = new S3Client({ ...base, ...(publicEndpoint ? { endpoint: publicEndpoint } : {}) });
  const bucket = env.S3_BUCKET;
  const mediaBase = env.MEDIA_PUBLIC_URL.replace(/\/+$/, "");

  return {
    presignUpload: async (key, contentType, maxBytes) => {
      const { url, fields } = await createPresignedPost(presigner, {
        Bucket: bucket,
        Key: key,
        Conditions: [
          ["content-length-range", 1, maxBytes],
          ["eq", "$Content-Type", contentType]
        ],
        Fields: { "Content-Type": contentType },
        Expires: UPLOAD_TTL_SECONDS
      });
      return { url, fields, expiresAt: new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000) };
    },
    head: async (key) => {
      try {
        const res = await internal.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { size: res.ContentLength ?? 0, contentType: res.ContentType ?? null };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    get: async (key) => {
      const res = await internal.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res.Body) throw new Error(`Leeres Objekt: ${key}`);
      return Buffer.from(await res.Body.transformToByteArray());
    },
    put: async (key, body, contentType) => {
      await internal.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: "public, max-age=31536000, immutable"
        })
      );
    },
    remove: async (keys) => {
      const failed: string[] = [];
      for (let i = 0; i < keys.length; i += 1000) {
        const chunk = keys.slice(i, i + 1000);
        const { Errors = [] } = await internal.send(
          new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true } })
        );
        // S3 antwortet auch dann mit 200, wenn einzelne Dateien nicht gelöscht wurden. Schon gelöschte sind kein Fehler.
        for (const { Key, Code } of Errors) if (Code !== "NoSuchKey") failed.push(`${Key}: ${Code}`);
      }
      // Werfen, damit der Job wiederholt wird
      if (failed.length > 0)
        throw new Error(`${failed.length} Dateien nicht gelöscht, z. B. ${failed.slice(0, 3).join(", ")}`);
    },
    publicUrl: (key) => `${mediaBase}/${key}`
  };
};

// Lokale Entwicklung: Bucket anlegen und verarbeitete Bilder (media/*) öffentlich lesbar machen.
// In Produktion richtet die Infrastruktur Bucket, Policy und CDN ein.
export const ensureBucket = async (env: Env): Promise<"created" | "exists"> => {
  const client = new S3Client({
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {})
  });
  let result: "created" | "exists" = "exists";
  try {
    await client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
  } catch (error) {
    if (!isNotFound(error)) throw error;
    await client.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
    result = "created";
  }
  const policy = {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { AWS: ["*"] },
        Action: ["s3:GetObject"],
        Resource: [`arn:aws:s3:::${env.S3_BUCKET}/media/*`]
      }
    ]
  };
  await client.send(new PutBucketPolicyCommand({ Bucket: env.S3_BUCKET, Policy: JSON.stringify(policy) }));
  return result;
};

// In-Memory-Speicher für Tests und lokale Experimente ohne S3.
export const createMemoryStorage = (
  publicBase = "http://media.test"
): Storage & { readonly objects: Map<string, Buffer> } => {
  const objects = new Map<string, Buffer>();
  const types = new Map<string, string>();
  return {
    objects,
    presignUpload: async (key, contentType) => ({
      url: `${publicBase}/upload`,
      fields: { key, "Content-Type": contentType },
      expiresAt: new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000)
    }),
    head: async (key) => {
      const o = objects.get(key);
      return o ? { size: o.length, contentType: types.get(key) ?? null } : null;
    },
    get: async (key) => {
      const o = objects.get(key);
      if (!o) throw new Error(`NoSuchKey ${key}`);
      return o;
    },
    put: async (key, body, contentType) => {
      objects.set(key, body);
      types.set(key, contentType);
    },
    remove: async (keys) => {
      for (const k of keys) objects.delete(k);
    },
    publicUrl: (key) => `${publicBase}/${key}`
  };
};
