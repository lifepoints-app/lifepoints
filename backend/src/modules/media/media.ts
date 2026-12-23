import { and, eq, inArray, lt, ne } from "drizzle-orm";
import sharp, { type Metadata, type Sharp } from "sharp";

import { type ImageDto, MAX_UPLOAD_BYTES } from "../../contracts/media.js";
import type { Db, Tx } from "../../db/client.js";
import { newId } from "../../lib/ids.js";
import { err, ok, type Result } from "../../lib/result.js";
import type { Moderate } from "../moderation/moderate.js";
import { media } from "./schema.js";
import type { PresignedUpload, Storage } from "./storage.js";

export type MediaRow = typeof media.$inferSelect;
export type MediaPurpose = MediaRow["purpose"];

// Original-Uploads liegen privat unter uploads/, verarbeitete Bilder öffentlich unter media/.
const uploadKeyFor = (ownerId: string, id: string) => `uploads/${ownerId}/${id}`;
const publicKeyFor = (ownerId: string, id: string, variant: "display" | "thumb") =>
  `media/${ownerId}/${id}/${variant}.webp`;
// Alle Dateien, die es zu einem Medium geben kann. Unabhängig vom Eintrag, denn der worker legt die Bilder ab, bevor er sie dort vermerkt.
const allKeysFor = (ownerId: string, id: string): readonly string[] => [
  uploadKeyFor(ownerId, id),
  publicKeyFor(ownerId, id, "display"),
  publicKeyFor(ownerId, id, "thumb")
];

export const createUpload = async (
  db: Db,
  storage: Storage,
  input: { readonly ownerId: string; readonly purpose: MediaPurpose; readonly contentType: string }
): Promise<{ readonly mediaId: string; readonly upload: PresignedUpload; readonly maxBytes: number }> => {
  const id = newId();
  const uploadKey = uploadKeyFor(input.ownerId, id);
  const upload = await storage.presignUpload(uploadKey, input.contentType, MAX_UPLOAD_BYTES);
  await db
    .insert(media)
    .values({ id, ownerId: input.ownerId, purpose: input.purpose, uploadKey, contentType: input.contentType });
  return { mediaId: id, upload, maxBytes: MAX_UPLOAD_BYTES };
};

export type ClaimError = "media_not_found" | "media_not_uploaded" | "media_already_used" | "media_wrong_purpose";

// Prüft, ob der Upload wirklich vorliegt, und reserviert das Medium genau einmal für einen Post oder Avatar.
export const claimUpload = async (
  tx: Tx,
  storage: Storage,
  input: { readonly mediaId: string; readonly ownerId: string; readonly purpose: MediaPurpose }
): Promise<Result<MediaRow, ClaimError>> => {
  const [row] = await tx
    .select()
    .from(media)
    .where(and(eq(media.id, input.mediaId), eq(media.ownerId, input.ownerId)));
  if (!row) return err("media_not_found");
  if (row.purpose !== input.purpose) return err("media_wrong_purpose");
  if (row.status !== "pending") return err("media_already_used");
  const head = await storage.head(row.uploadKey);
  if (!head || head.size === 0) return err("media_not_uploaded");
  const [claimed] = await tx
    .update(media)
    .set({ status: "processing" })
    .where(and(eq(media.id, row.id), eq(media.status, "pending")))
    .returning();
  return claimed ? ok(claimed) : err("media_already_used");
};

export type ProcessOutcome =
  | { readonly status: "ready"; readonly media: MediaRow }
  | { readonly status: "rejected"; readonly media: MediaRow; readonly reason: string }
  // Eintrag vor oder während der Verarbeitung gelöscht: Der Aufrufer muss diese Dateien entfernen
  | { readonly status: "deleted"; readonly files: readonly string[] }
  | { readonly status: "skipped" };

const DISPLAY_WIDTH = 1440;
const THUMB_WIDTH = 480;

// Worker: Bild prüfen, neu kodieren (entfernt EXIF inkl. GPS), Thumbnail erzeugen, optional automatisch prüfen.
export const processUpload = async (
  db: Db,
  storage: Storage,
  moderate: Moderate,
  mediaId: string,
  // Fehlt nur bei Jobs, die vor Einführung des Felds angelegt wurden
  ownerId?: string
): Promise<ProcessOutcome> => {
  const [row] = await db.select().from(media).where(eq(media.id, mediaId));
  // Ein früherer Versuch kann Bilder abgelegt haben, bevor er scheiterte
  if (!row && ownerId) return { status: "deleted", files: allKeysFor(ownerId, mediaId) };
  // Schon verarbeitet: Ein früherer Versuch ist erst danach gescheitert. Den Upload löschen, falls genau das gescheitert ist,
  // und das Ergebnis melden, damit der Job den Rest nachholt.
  if (row?.status === "ready") {
    await storage.remove([row.uploadKey]);
    return { status: "ready", media: row };
  }
  // Schon abgelehnt: ebenso
  if (row?.status === "rejected") {
    await storage.remove(filesOfMedia(row));
    return { status: "rejected", media: row, reason: row.rejectReason ?? "" };
  }
  if (!row || row.status !== "processing") return { status: "skipped" };

  const reject = async (reason: string): Promise<ProcessOutcome> => {
    const [updated] = await db
      .update(media)
      .set({ status: "rejected", rejectReason: reason })
      .where(eq(media.id, row.id))
      .returning();
    // Auch die Bilder: Ein früherer Versuch kann sie schon öffentlich abgelegt haben
    await storage.remove(filesOfMedia(row));
    return updated ? { status: "rejected", media: updated, reason } : { status: "skipped" };
  };

  const original = await storage.get(row.uploadKey);
  let image: Sharp;
  let meta: Metadata;
  try {
    image = sharp(original, { limitInputPixels: 50_000_000 }).rotate();
    meta = await image.metadata();
  } catch {
    return reject("invalid_image");
  }
  if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) return reject("unsupported_format");

  // Kaputte Bilddaten fallen oft erst beim Dekodieren auf: ablehnen statt den Job endlos zu wiederholen
  let display: { data: Buffer; info: { width: number; height: number } };
  let thumb: Buffer;
  try {
    display = await image
      .clone()
      .resize({ width: DISPLAY_WIDTH, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    thumb = await image
      .clone()
      .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
      .webp({ quality: 75 })
      .toBuffer();
  } catch {
    return reject("invalid_image");
  }

  const verdict = await moderate({ image: { data: thumb, mime: "image/webp" } });
  if (verdict.flagged) return reject(`moderation:${verdict.categories.join(",")}`);

  const displayKey = publicKeyFor(row.ownerId, row.id, "display");
  const thumbKey = publicKeyFor(row.ownerId, row.id, "thumb");
  await storage.put(displayKey, display.data, "image/webp");
  await storage.put(thumbKey, thumb, "image/webp");
  const [updated] = await db
    .update(media)
    .set({ status: "ready", displayKey, thumbKey, width: display.info.width, height: display.info.height })
    .where(eq(media.id, row.id))
    .returning();
  if (!updated) return { status: "deleted", files: allKeysFor(row.ownerId, row.id) };
  // Erst nach dem Speichern: Sonst fehlte einem Wiederholversuch das Original
  await storage.remove([row.uploadKey]);
  return { status: "ready", media: updated };
};

export const toImageDto = (
  storage: Storage,
  row: Pick<MediaRow, "status" | "displayKey" | "thumbKey" | "width" | "height">
): ImageDto | null =>
  row.status === "ready" && row.displayKey && row.thumbKey
    ? {
        url: storage.publicUrl(row.displayKey),
        thumbUrl: storage.publicUrl(row.thumbKey),
        width: row.width,
        height: row.height
      }
    : null;

export const getMediaByIds = async (db: Db, ids: readonly string[]): Promise<ReadonlyMap<string, MediaRow>> => {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(media)
    .where(inArray(media.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r]));
};

// Alle Dateien eines Users (für die Kontolöschung)
export const filesOfUser = async (db: Db, ownerId: string): Promise<readonly string[]> => {
  const rows = await db.select({ id: media.id, ownerId: media.ownerId }).from(media).where(eq(media.ownerId, ownerId));
  return rows.flatMap(filesOfMedia);
};

export const filesOfMedia = (row: Pick<MediaRow, "id" | "ownerId">): readonly string[] =>
  allKeysFor(row.ownerId, row.id);

// Löscht den Eintrag eines Mediums und gibt seine Dateien zurück, die der worker entfernen soll.
export const deleteMedia = async (tx: Tx, mediaId: string): Promise<readonly string[]> =>
  (await tx.delete(media).where(eq(media.id, mediaId)).returning()).flatMap(filesOfMedia);

// Entfernt frühere Avatare eines Users, sobald der neue verarbeitet ist (oder alle, wenn er den Avatar löscht).
// Laufende Uploads (pending/processing) bleiben unberührt. Gibt die zu löschenden Dateien zurück.
export const retireAvatars = async (
  db: Db,
  ownerId: string,
  keepMediaId: string | null
): Promise<readonly string[]> => {
  const rows = await db
    .delete(media)
    .where(
      and(
        eq(media.ownerId, ownerId),
        eq(media.purpose, "avatar"),
        inArray(media.status, ["ready", "rejected"]),
        keepMediaId ? ne(media.id, keepMediaId) : undefined
      )
    )
    .returning();
  return rows.flatMap(filesOfMedia);
};

// Entfernt ein Medium, das niemand mehr verwendet. Zuerst die Dateien: Scheitert das, bleibt der Eintrag für den Wiederholversuch.
export const discardMedia = async (db: Db, storage: Storage, row: MediaRow): Promise<void> => {
  await storage.remove(filesOfMedia(row));
  await db.delete(media).where(eq(media.id, row.id));
};

// Täglicher Job: Upload-URLs, die nie benutzt wurden, samt eventuell hochgeladener Datei entfernen.
export const removeUnusedUploads = async (db: Db, olderThan: Date): Promise<readonly string[]> => {
  const rows = await db
    .delete(media)
    .where(and(eq(media.status, "pending"), lt(media.createdAt, olderThan)))
    .returning();
  return rows.flatMap(filesOfMedia);
};
