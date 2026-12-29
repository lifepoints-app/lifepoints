import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";

import type { PostDto } from "../../contracts/posts.js";
import type { Db, SqlExecutor, Tx } from "../../db/client.js";
import type { SendJob } from "../../jobs/queue.js";
import { newId } from "../../lib/ids.js";
import { err, ok, type Result } from "../../lib/result.js";
import Media, { type ClaimError, type ProcessOutcome, type Storage } from "../media/index.js";
import type { Moderate } from "../moderation/index.js";
import Runs from "../runs/index.js";
import Tasks from "../tasks/index.js";
import Users from "../users/index.js";
import { postLikes, posts } from "./schema.js";

export type PostRow = typeof posts.$inferSelect;

// Ein Post zeigt einen Task, der höchstens so lange erledigt ist.
export const POST_WINDOW_MS = 24 * 60 * 60 * 1000;

export type CreatePostError = "run_not_found" | "run_not_done" | "run_too_old" | "run_already_posted" | ClaimError;

export const createPost = async (
  ctx: {
    readonly tx: Tx;
    readonly sql: SqlExecutor;
    readonly send: SendJob;
    readonly storage: Storage;
    readonly now: Date;
  },
  authorId: string,
  input: { readonly mediaId: string; readonly taskRunId: string; readonly caption: string }
): Promise<Result<PostRow, CreatePostError>> => {
  const run = await Runs.getRun(ctx.tx, authorId, input.taskRunId);
  if (!run) return err("run_not_found");
  if (run.status !== "done" || !run.completedAt) return err("run_not_done");
  if (run.completedAt.getTime() < ctx.now.getTime() - POST_WINDOW_MS) return err("run_too_old");
  const [existing] = await ctx.tx.select({ id: posts.id }).from(posts).where(eq(posts.taskRunId, run.id));
  if (existing) return err("run_already_posted");

  const claimed = await Media.claimUpload(ctx.tx, ctx.storage, {
    mediaId: input.mediaId,
    ownerId: authorId,
    purpose: "post"
  });
  if (!claimed.ok) return claimed;

  const [post] = await ctx.tx
    .insert(posts)
    .values({ id: newId(), authorId, taskRunId: run.id, mediaId: claimed.value.id, caption: input.caption })
    .returning();
  // Veröffentlicht wird erst, wenn der worker das Bild verarbeitet und geprüft hat.
  await ctx.send("media.process", { mediaId: claimed.value.id, ownerId: authorId }, ctx.sql);
  return ok(post!);
};

// Vom worker nach der Bildverarbeitung aufgerufen: Text prüfen und veröffentlichen oder ausblenden.
export const finalizePostMedia = async (db: Db, moderate: Moderate, outcome: ProcessOutcome): Promise<void> => {
  if (outcome.status === "skipped" || outcome.status === "deleted") return;
  const [post] = await db.select().from(posts).where(eq(posts.mediaId, outcome.media.id));
  if (!post || post.status !== "processing") return;
  let status: PostRow["status"] = "published";
  if (outcome.status === "rejected") status = "hidden";
  else if (post.caption && (await moderate({ text: post.caption })).flagged) status = "hidden";
  await db
    .update(posts)
    .set({ status })
    .where(and(eq(posts.id, post.id), eq(posts.status, "processing")));
};

const visibleTo = (viewerId: string) => or(eq(posts.status, "published"), eq(posts.authorId, viewerId));

export const getPost = async (db: Db, viewerId: string, postId: string): Promise<PostRow | null> => {
  const [row] = await db
    .select()
    .from(posts)
    .where(and(eq(posts.id, postId), visibleTo(viewerId)));
  return row ?? null;
};

// Feed: eigene und gefolgte Posts, chronologisch (UUIDv7 ist zeitlich sortiert), Cursor-Pagination.
export const feed = async (
  db: Db,
  viewerId: string,
  page: { readonly cursor?: string | undefined; readonly limit: number }
): Promise<readonly PostRow[]> => {
  const authors = [viewerId, ...(await Users.followingIds(db, viewerId))];
  return db
    .select()
    .from(posts)
    .where(
      and(inArray(posts.authorId, authors), visibleTo(viewerId), page.cursor ? lt(posts.id, page.cursor) : undefined)
    )
    .orderBy(desc(posts.id))
    .limit(page.limit + 1);
};

export const postsOfUser = async (
  db: Db,
  viewerId: string,
  authorId: string,
  page: { readonly cursor?: string | undefined; readonly limit: number }
): Promise<readonly PostRow[]> =>
  db
    .select()
    .from(posts)
    .where(and(eq(posts.authorId, authorId), visibleTo(viewerId), page.cursor ? lt(posts.id, page.cursor) : undefined))
    .orderBy(desc(posts.id))
    .limit(page.limit + 1);

export const countPosts = async (db: Db, authorId: string, viewerId: string): Promise<number> => {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(posts)
    .where(and(eq(posts.authorId, authorId), visibleTo(viewerId)));
  return row?.n ?? 0;
};

// Löscht einen eigenen Post. Gibt die Dateien zurück, die der worker entfernen soll.
export const deletePost = async (
  tx: Tx,
  authorId: string,
  postId: string
): Promise<Result<readonly string[], "post_not_found">> => {
  const [post] = await tx
    .delete(posts)
    .where(and(eq(posts.id, postId), eq(posts.authorId, authorId)))
    .returning();
  if (!post) return err("post_not_found");
  return ok(await Media.deleteMedia(tx, post.mediaId));
};

export type LikeState = { readonly likeCount: number; readonly likedByMe: boolean };

export const like = async (tx: Tx, userId: string, postId: string): Promise<Result<LikeState, "post_not_found">> => {
  const post = await getPost(tx, userId, postId);
  if (!post) return err("post_not_found");
  const inserted = await tx
    .insert(postLikes)
    .values({ postId, userId })
    .onConflictDoNothing()
    .returning({ postId: postLikes.postId });
  if (inserted.length === 0) return ok({ likeCount: post.likeCount, likedByMe: true });
  const [row] = await tx
    .update(posts)
    .set({ likeCount: sql`${posts.likeCount} + 1` })
    .where(eq(posts.id, postId))
    .returning({ likeCount: posts.likeCount });
  return ok({ likeCount: row!.likeCount, likedByMe: true });
};

export const unlike = async (tx: Tx, userId: string, postId: string): Promise<Result<LikeState, "post_not_found">> => {
  const post = await getPost(tx, userId, postId);
  if (!post) return err("post_not_found");
  const removed = await tx
    .delete(postLikes)
    .where(and(eq(postLikes.postId, postId), eq(postLikes.userId, userId)))
    .returning({ postId: postLikes.postId });
  if (removed.length === 0) return ok({ likeCount: post.likeCount, likedByMe: false });
  const [row] = await tx
    .update(posts)
    .set({ likeCount: sql`greatest(${posts.likeCount} - 1, 0)` })
    .where(eq(posts.id, postId))
    .returning({ likeCount: posts.likeCount });
  return ok({ likeCount: row!.likeCount, likedByMe: false });
};

// Baut die Antwortobjekte mit wenigen Sammelabfragen (keine N+1-Abfragen).
export const toPostDtos = async (
  db: Db,
  storage: Storage,
  viewerId: string,
  lang: string,
  rows: readonly PostRow[]
): Promise<PostDto[]> => {
  if (rows.length === 0) return [];
  const postIds = rows.map((p) => p.id);
  const [authors, followed, mediaById, runsById, liked] = await Promise.all([
    Users.getUsersByIds(
      db,
      rows.map((p) => p.authorId)
    ),
    Users.followedAmong(
      db,
      viewerId,
      rows.map((p) => p.authorId)
    ),
    Media.getMediaByIds(
      db,
      rows.map((p) => p.mediaId)
    ),
    Runs.getRunsByIds(
      db,
      rows.map((p) => p.taskRunId)
    ),
    db
      .select({ postId: postLikes.postId })
      .from(postLikes)
      .where(and(eq(postLikes.userId, viewerId), inArray(postLikes.postId, postIds)))
      .then((r) => new Set(r.map((x) => x.postId)))
  ]);
  const tasksById = await Tasks.getTasksByIds(
    db,
    [...runsById.values()].map((r) => r.taskId)
  );

  return rows.flatMap((p) => {
    const author = authors.get(p.authorId);
    const run = runsById.get(p.taskRunId);
    const task = run ? tasksById.get(run.taskId) : undefined;
    if (!author || !run || !task) return [];
    const media = mediaById.get(p.mediaId);
    return [
      {
        id: p.id,
        author: Users.toUserSummary(author, followed.has(author.id)),
        caption: p.caption,
        status: p.status,
        image: media ? Media.toImageDto(storage, media) : null,
        likeCount: p.likeCount,
        likedByMe: liked.has(p.id),
        task: {
          id: task.id,
          runId: run.id,
          title: Tasks.toTaskSummary(task, lang).title,
          icon: task.icon,
          lifepoints: run.lifepointsAwarded ?? 0,
          completedAt: run.completedAt?.toISOString() ?? null
        },
        createdAt: p.createdAt.toISOString()
      }
    ];
  });
};
