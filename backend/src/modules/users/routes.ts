import { z } from "zod";

import { ErrorBody, IdParams, paged, PageQuery } from "../../contracts/common.js";
import { LedgerEntryDto } from "../../contracts/points.js";
import {
  FollowListQuery,
  LimitQuery,
  MeDto,
  PublicProfile,
  SearchQuery,
  UpdateMeBody,
  UserList,
  UsernameParams,
  UserSummary
} from "../../contracts/users.js";
import { type Db, withResultTransaction } from "../../db/client.js";
import type { App, Deps } from "../../http/deps.js";
import { errorResponses, sendError } from "../../http/errors.js";
import { toLocalDate } from "../../lib/dates.js";
import { toPage } from "../../lib/pagination.js";
import { ok } from "../../lib/result.js";
import Media from "../media/index.js";
import Points from "../points/index.js";
import Progression from "../progression/index.js";
import Runs from "../runs/index.js";
import Users, { type UserRow } from "./index.js";

// Was die Routen aus anderen Modulen übergeben bekommen, statt sie zu importieren.
// social importiert users (Feed, Autoren); ein Import in Gegenrichtung wäre ein Zyklus.
export type UserRoutePorts = {
  readonly countPosts: (db: Db, authorId: string, viewerId: string) => Promise<number>;
};

const counts = async (ports: UserRoutePorts, db: Db, userId: string, viewerId: string) => {
  const [follow, posts, completedTasks] = await Promise.all([
    Users.followCounts(db, userId),
    ports.countPosts(db, userId, viewerId),
    Runs.countCompleted(db, userId)
  ]);
  return { ...follow, posts, completedTasks };
};

const progressOf = (u: UserRow, now: Date) => ({
  lifepoints: u.lifepoints,
  totalEarnedLifepoints: u.totalEarnedLifepoints,
  ...Progression.levelFromTotal(u.totalEarnedLifepoints),
  streak: Progression.currentStreak({ count: u.streakCount, lastDay: u.lastStreakDay }, toLocalDate(now, u.timezone))
});

// Status des zuletzt gespeicherten Profilbilds; nur ein nicht fertiges Medium hat einen Status
const avatarStatusOf = async (db: Db, u: UserRow): Promise<z.infer<typeof MeDto>["avatarStatus"]> => {
  if (!u.avatarMediaId) return null;
  const row = (await Media.getMediaByIds(db, [u.avatarMediaId])).get(u.avatarMediaId);
  if (!row || row.status === "ready") return null;
  return row.status === "rejected" ? "rejected" : "processing";
};

const toMe = async (ports: UserRoutePorts, db: Db, u: UserRow, now: Date): Promise<z.infer<typeof MeDto>> => ({
  id: u.id,
  email: u.email,
  emailVerified: u.emailVerified,
  name: u.name,
  username: u.displayUsername ?? u.username,
  image: u.image,
  avatarStatus: await avatarStatusOf(db, u),
  bio: u.bio,
  timezone: u.timezone,
  language: u.language === "en" ? "en" : "de",
  createdAt: u.createdAt.toISOString(),
  onboardingCompletedAt: u.onboardingCompletedAt?.toISOString() ?? null,
  progress: progressOf(u, now),
  counts: await counts(ports, db, u.id, u.id)
});

export const userRoutes = (app: App, deps: Deps, ports: UserRoutePorts): void => {
  const db = deps.database.db;

  const summaries = async (viewerId: string, rows: readonly UserRow[]) => {
    const followed = await Users.followedAmong(
      db,
      viewerId,
      rows.map((u) => u.id)
    );
    return rows.map((u) => Users.toUserSummary(u, followed.has(u.id)));
  };

  app.get(
    "/me",
    {
      schema: {
        tags: ["me"],
        summary: "Eigenes Profil mit Fortschritt",
        response: { 200: MeDto, ...errorResponses(ErrorBody) }
      }
    },
    async (req, reply) => {
      const user = await Users.getUser(db, req.user.id);
      if (!user) return sendError(reply, "user_not_found");
      return toMe(ports, db, user, deps.now());
    }
  );

  app.patch(
    "/me",
    {
      schema: {
        tags: ["me"],
        summary: "Profil bearbeiten",
        body: UpdateMeBody,
        response: { 200: MeDto, ...errorResponses(ErrorBody) }
      }
    },
    async (req, reply) => {
      const { avatarMediaId, ...patch } = req.body;
      // Name und Bio sind öffentlich sichtbar und werden vor dem Speichern geprüft
      const publicText = [patch.name, patch.bio].filter(Boolean).join("\n");
      if (publicText && (await deps.moderate({ text: publicText })).flagged) return sendError(reply, "content_flagged");

      const result = await withResultTransaction(deps.database, async (tx, sql) => {
        const before = await Users.getUser(tx, req.user.id);
        const updated = await Users.updateProfile(tx, req.user.id, patch);
        if (!updated.ok || avatarMediaId === undefined || avatarMediaId === before?.avatarMediaId) return updated;
        if (avatarMediaId === null) {
          await Users.setAvatarMedia(tx, req.user.id, null);
          const keys = await Media.retireAvatars(tx, req.user.id, null);
          if (keys.length > 0) await deps.send("media.delete", { keys }, sql);
          return ok(true);
        }
        const claimed = await Media.claimUpload(tx, deps.storage, {
          mediaId: avatarMediaId,
          ownerId: req.user.id,
          purpose: "avatar"
        });
        if (!claimed.ok) return claimed;
        await Users.setAvatarMedia(tx, req.user.id, avatarMediaId);
        // Das Bild erscheint, sobald der worker es verarbeitet hat; dann wird der alte Avatar entfernt.
        await deps.send("media.process", { mediaId: avatarMediaId, ownerId: req.user.id }, sql);
        return ok(true);
      });
      if (!result.ok) return sendError(reply, result.error);
      const user = await Users.getUser(db, req.user.id);
      return toMe(ports, db, user!, deps.now());
    }
  );

  app.post(
    "/me/onboarding",
    {
      schema: {
        tags: ["me"],
        summary: "Onboarding als erledigt markieren (idempotent)",
        response: { 200: MeDto, ...errorResponses(ErrorBody) }
      }
    },
    async (req, reply) => {
      const user = await Users.completeOnboarding(db, req.user.id, deps.now());
      if (!user) return sendError(reply, "user_not_found");
      return toMe(ports, db, user, deps.now());
    }
  );

  app.get(
    "/me/points",
    {
      schema: {
        tags: ["me"],
        summary: "Punkte-History aus dem Ledger",
        querystring: PageQuery,
        response: { 200: paged(LedgerEntryDto), ...errorResponses(ErrorBody) }
      }
    },
    async (req) => {
      const rows = await Points.listTransactions(db, req.user.id, req.query);
      const page = toPage(rows, req.query.limit, (r) => r.id);
      return { ...page, data: page.data.map((r) => ({ ...r, occurredAt: r.occurredAt.toISOString() })) };
    }
  );

  app.get(
    "/users/search",
    {
      schema: {
        tags: ["users"],
        summary: "Live-Suche nach Name oder Benutzername",
        querystring: SearchQuery,
        response: { 200: UserList, ...errorResponses(ErrorBody) }
      }
    },
    async (req) => ({
      data: await summaries(req.user.id, await Users.searchUsers(db, req.user.id, req.query.q, req.query.limit))
    })
  );

  app.get(
    "/users/suggestions",
    {
      schema: {
        tags: ["users"],
        summary: "Vorschläge zum Folgen",
        querystring: LimitQuery,
        response: { 200: UserList, ...errorResponses(ErrorBody) }
      }
    },
    async (req) => ({ data: await summaries(req.user.id, await Users.suggestUsers(db, req.user.id, req.query.limit)) })
  );

  const publicProfile = async (viewerId: string, u: UserRow) => ({
    ...(await summaries(viewerId, [u]))[0]!,
    bio: u.bio,
    streak: progressOf(u, deps.now()).streak,
    counts: await counts(ports, db, u.id, viewerId),
    createdAt: u.createdAt.toISOString()
  });

  app.get(
    "/users/by-username/:username",
    {
      schema: {
        tags: ["users"],
        params: UsernameParams,
        response: { 200: PublicProfile, ...errorResponses(ErrorBody) }
      }
    },
    async (req, reply) => {
      const user = await Users.getUserByUsername(db, req.params.username);
      if (!user || !user.emailVerified) return sendError(reply, "user_not_found");
      return publicProfile(req.user.id, user);
    }
  );

  app.get(
    "/users/:id",
    { schema: { tags: ["users"], params: IdParams, response: { 200: PublicProfile, ...errorResponses(ErrorBody) } } },
    async (req, reply) => {
      const user = await Users.getUser(db, req.params.id);
      if (!user || !user.emailVerified) return sendError(reply, "user_not_found");
      return publicProfile(req.user.id, user);
    }
  );

  app.post(
    "/users/:id/follow",
    {
      schema: {
        tags: ["users"],
        summary: "Folgen (einseitig)",
        params: IdParams,
        response: { 204: z.null(), ...errorResponses(ErrorBody) }
      }
    },
    async (req, reply) => {
      const result = await Users.follow(db, req.user.id, req.params.id);
      if (!result.ok) return sendError(reply, result.error);
      return reply.status(204).send(null);
    }
  );

  app.delete(
    "/users/:id/follow",
    {
      schema: {
        tags: ["users"],
        summary: "Entfolgen",
        params: IdParams,
        response: { 204: z.null(), ...errorResponses(ErrorBody) }
      }
    },
    async (req, reply) => {
      await Users.unfollow(db, req.user.id, req.params.id);
      return reply.status(204).send(null);
    }
  );

  for (const [path, list] of [
    ["/users/:id/following", Users.listFollowing],
    ["/users/:id/followers", Users.listFollowers]
  ] as const) {
    app.get(
      path,
      {
        schema: {
          tags: ["users"],
          params: IdParams,
          querystring: FollowListQuery,
          response: { 200: paged(UserSummary), ...errorResponses(ErrorBody) }
        }
      },
      async (req) => {
        const rows = await list(db, req.params.id, req.query);
        const page = toPage(rows, req.query.limit, (u) => u.id);
        return { ...page, data: await summaries(req.user.id, page.data) };
      }
    );
  }
};
