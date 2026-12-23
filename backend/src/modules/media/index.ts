// Öffentliche Schnittstelle des Moduls media (Uploads, Thumbnails, automatische Bildprüfung).
import {
  claimUpload,
  createUpload,
  deleteMedia,
  discardMedia,
  filesOfUser,
  getMediaByIds,
  processUpload,
  removeUnusedUploads,
  retireAvatars,
  toImageDto
} from "./media.js";
import { createMemoryStorage, createS3Storage, ensureBucket } from "./storage.js";

export type { ClaimError, MediaRow, ProcessOutcome } from "./media.js";
export type { Storage } from "./storage.js";

export default {
  createUpload,
  claimUpload,
  processUpload,
  toImageDto,
  getMediaByIds,
  filesOfUser,
  deleteMedia,
  retireAvatars,
  discardMedia,
  removeUnusedUploads,
  createS3Storage,
  createMemoryStorage,
  ensureBucket
};
