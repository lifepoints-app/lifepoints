import { and, count, desc, eq, ilike, inArray, lt, ne, notInArray, or, sql } from "drizzle-orm";

import type { Db, Tx } from "../../db/client.js";
import { isValidTimeZone } from "../../lib/dates.js";
import { err, ok, type Result } from "../../lib/result.js";
import Auth from "../auth/index.js";
import { users } from "../auth/schema.js";
import { follows } from "./schema.js";

export type UserRow = typeof users.$inferSelect;

const isUniqueViolation = (error: unknown): boolean =>
  (error as { code?: string })?.code === "23505" || (error as { cause?: { code?: string } })?.cause?.code === "23505";

export const getUser = async (db: Db, id: string): Promise<UserRow | null> => {
  const [row] = await db.select().from(users).where(eq(users.id, id));
  return row ?? null;
};

export const getUsersByIds = async (db: Db, ids: readonly string[]): Promise<ReadonlyMap<string, UserRow>> => {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(users)
    .where(inArray(users.id, [...new Set(ids)]));
  return new Map(rows.map((r) => [r.id, r]));
};

export const getUserByUsername = async (db: Db, username: string): Promise<UserRow | null> => {
  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.username, Auth.normalizeUsername(username)));
  return row ?? null;
};

// Onboarding als erledigt markieren. Idempotent: ein schon gesetzter Zeitpunkt bleibt (erster Abschluss zählt).
export const completeOnboarding = async (db: Db, userId: string, now: Date): Promise<UserRow | null> => {
  const [row] = await db
    .update(users)
    .set({ onboardingCompletedAt: sql`coalesce(${users.onboardingCompletedAt}, ${now})` })
    .where(eq(users.id, userId))
    .returning();
  return row ?? null;
};

export type ProfilePatch = {
  readonly name?: string | undefined;
  readonly username?: string | undefined;
  readonly bio?: string | undefined;
  readonly timezone?: string | undefined;
  readonly language?: "de" | "en" | undefined;
};

export type UpdateError = "invalid_username" | "username_taken" | "invalid_timezone" | "user_not_found";

export const updateProfile = async (
  tx: Tx,
  userId: string,
  patch: ProfilePatch
): Promise<Result<UserRow, UpdateError>> => {
  const set: Partial<typeof users.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.bio !== undefined) set.bio = patch.bio;
  if (patch.language !== undefined) set.language = patch.language;
  if (patch.timezone !== undefined) {
    if (!isValidTimeZone(patch.timezone)) return err("invalid_timezone");
    set.timezone = patch.timezone;
  }
  if (patch.username !== undefined) {
    const normalized = Auth.normalizeUsername(patch.username);
    if (!Auth.USERNAME_RE.test(normalized)) return err("invalid_username");
    set.username = normalized;
    set.displayUsername = patch.username.trim();
  }
  if (Object.keys(set).length === 0) {
    const current = await getUser(tx, userId);
    return current ? ok(current) : err("user_not_found");
  }
  try {
    const [row] = await tx.update(users).set(set).where(eq(users.id, userId)).returning();
    return row ? ok(row) : err("user_not_found");
  } catch (error) {
    if (isUniqueViolation(error)) return err("username_taken");
    throw error;
  }
};

export const setAvatarMedia = async (tx: Tx, userId: string, mediaId: string | null): Promise<void> => {
  await tx
    .update(users)
    .set(mediaId === null ? { avatarMediaId: null, image: null } : { avatarMediaId: mediaId })
    .where(eq(users.id, userId));
};

// Vom worker aufgerufen, sobald das Avatar-Bild verarbeitet ist; nur wenn es noch der aktuelle Avatar ist.
export const applyAvatar = async (db: Db, userId: string, mediaId: string, url: string): Promise<boolean> => {
  const rows = await db
    .update(users)
    .set({ image: url })
    .where(and(eq(users.id, userId), eq(users.avatarMediaId, mediaId)))
    .returning({ id: users.id });
  return rows.length > 0;
};

// --- Folgen ---------------------------------------------------------------

export const follow = async (
  db: Db,
  followerId: string,
  followeeId: string
): Promise<Result<true, "cannot_follow_self" | "user_not_found">> => {
  if (followerId === followeeId) return err("cannot_follow_self");
  // Unbestätigte Konten verhalten sich wie auf den Profilrouten: nicht vorhanden
  const followee = await getUser(db, followeeId);
  if (!followee?.emailVerified) return err("user_not_found");
  await db.insert(follows).values({ followerId, followeeId }).onConflictDoNothing();
  return ok(true);
};

export const unfollow = async (db: Db, followerId: string, followeeId: string): Promise<void> => {
  await db.delete(follows).where(and(eq(follows.followerId, followerId), eq(follows.followeeId, followeeId)));
};

export const followCounts = async (
  db: Db,
  userId: string
): Promise<{ readonly followers: number; readonly following: number }> => {
  const [row] = await db
    .select({
      followers: sql<number>`count(*) filter (where ${follows.followeeId} = ${userId})::int`,
      // Wie in listFollowing: unbestätigte Konten zählen nicht mit
      following: sql<number>`count(*) filter (where ${follows.followerId} = ${userId} and ${users.emailVerified})::int`
    })
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followeeId))
    .where(or(eq(follows.followeeId, userId), eq(follows.followerId, userId)));
  return { followers: row?.followers ?? 0, following: row?.following ?? 0 };
};

export const followedAmong = async (db: Db, viewerId: string, ids: readonly string[]): Promise<ReadonlySet<string>> => {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: follows.followeeId })
    .from(follows)
    .where(and(eq(follows.followerId, viewerId), inArray(follows.followeeId, [...new Set(ids)])));
  return new Set(rows.map((r) => r.id));
};

export const followingIds = async (db: Db, userId: string): Promise<readonly string[]> => {
  const rows = await db.select({ id: follows.followeeId }).from(follows).where(eq(follows.followerId, userId));
  return rows.map((r) => r.id);
};

// Gefolgte bzw. Follower, sortiert nach User-ID (Cursor)
export const listFollowing = async (
  db: Db,
  userId: string,
  page: { readonly cursor?: string | undefined; readonly limit: number }
) =>
  db
    .select({ user: users })
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followeeId))
    .where(
      and(
        eq(follows.followerId, userId),
        eq(users.emailVerified, true),
        page.cursor ? lt(users.id, page.cursor) : undefined
      )
    )
    .orderBy(desc(users.id))
    .limit(page.limit + 1)
    .then((rows) => rows.map((r) => r.user));

export const listFollowers = async (
  db: Db,
  userId: string,
  page: { readonly cursor?: string | undefined; readonly limit: number }
) =>
  db
    .select({ user: users })
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followerId))
    .where(and(eq(follows.followeeId, userId), page.cursor ? lt(users.id, page.cursor) : undefined))
    .orderBy(desc(users.id))
    .limit(page.limit + 1)
    .then((rows) => rows.map((r) => r.user));

// --- Suche & Vorschläge ---------------------------------------------------

const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// Live-Suche nach einem Teil von Name oder Benutzername (Trigramm-Index)
export const searchUsers = async (
  db: Db,
  viewerId: string,
  query: string,
  limit: number
): Promise<readonly UserRow[]> => {
  const q = query.trim().replace(/^@/, "");
  if (q.length === 0) return [];
  const pattern = `%${escapeLike(q)}%`;
  return db
    .select()
    .from(users)
    .where(
      and(
        ne(users.id, viewerId),
        eq(users.emailVerified, true),
        or(ilike(users.username, pattern), ilike(users.name, pattern))
      )
    )
    .orderBy(
      sql`(lower(${users.username}) = lower(${q})) desc`,
      sql`greatest(similarity(${users.username}, ${q}), similarity(${users.name}, ${q})) desc`,
      users.id
    )
    .limit(limit);
};

// Vorschläge: zuerst Freunde von Freunden (nach gemeinsamen Kontakten), dann aktive neue Nutzer.
export const suggestUsers = async (db: Db, viewerId: string, limit: number): Promise<readonly UserRow[]> => {
  const exclude = [viewerId, ...(await followingIds(db, viewerId))];
  const mine = db.select({ id: follows.followeeId }).from(follows).where(eq(follows.followerId, viewerId));
  const fof = await db
    .select({ id: follows.followeeId, mutual: count() })
    .from(follows)
    .innerJoin(users, eq(users.id, follows.followeeId))
    .where(
      and(
        inArray(follows.followerId, mine),
        notInArray(follows.followeeId, exclude),
        eq(users.emailVerified, true)
      )
    )
    .groupBy(follows.followeeId)
    .orderBy(desc(count()))
    .limit(limit);
  const picked = fof.map((r) => r.id);
  const byId = await getUsersByIds(db, picked);
  const result = picked.map((id) => byId.get(id)).filter((u): u is UserRow => u !== undefined);
  if (result.length >= limit) return result;
  const more = await db
    .select()
    .from(users)
    .where(and(eq(users.emailVerified, true), notInArray(users.id, [...exclude, ...picked])))
    .orderBy(desc(users.totalEarnedLifepoints), desc(users.id))
    .limit(limit - result.length);
  return [...result, ...more];
};
