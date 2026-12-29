import { infiniteQueryOptions } from "@tanstack/react-query";

import { mapPost } from "./postsMappers";
import { apiRequest } from "../client/api";

export const postsKeys = {
  all: ["posts"],
  feed: ["posts", "feed"],
  ofUser: (userId) => (userId ? ["posts", "user", userId] : ["posts", "user"]),
  // Mutation-Keys
  create: ["posts", "create"],
  delete: ["posts", "delete"],
  like: (postId) => ["posts", "like", postId]
};

const POSTS_PAGE_SIZE = 20;
// Solange ein eigener Post noch geprüft wird, lädt der Feed regelmäßig nach, bis das Bild da ist
export const PROCESSING_REFETCH_MS = 5000;
// Höchstens so lange nach dem Erstellen: Der worker braucht normalerweise Sekunden. Bleibt ein Post hängen
// (worker aus, Job gescheitert), hört das Nachladen auf; Pull-to-Refresh lädt weiter neu.
export const PROCESSING_POLL_MAX_AGE_MS = 2 * 60 * 1000;

const isRecentlyProcessing = (post, now) =>
  post.status === "processing" && now - new Date(post.createdAt).getTime() < PROCESSING_POLL_MAX_AGE_MS;

const hasRecentlyProcessingPost = (data, now = Date.now()) =>
  (data?.pages || []).some((page) => page.posts.some((post) => isRecentlyProcessing(post, now)));

// Eine Liste von Posts (neueste zuerst), seitenweise per Cursor
const postListOptions = (endpoint) => ({
  queryFn: async ({ pageParam }) => {
    const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
    const page = await apiRequest(`${endpoint}?limit=${POSTS_PAGE_SIZE}${cursor}`);
    return { posts: (page?.data || []).map(mapPost), pagination: page?.pagination };
  },
  initialPageParam: null,
  getNextPageParam: (lastPage) => (lastPage?.pagination?.hasNextPage ? lastPage.pagination.nextCursor : undefined)
});

// GET /feed: eigene und gefolgte Posts, neueste zuerst, seitenweise per Cursor.
// poll: false schaltet das Nachladen ab (z. B. solange der Home-Tab nicht sichtbar ist).
export const createFeedQueryOptions = ({ poll = true } = {}) =>
  infiniteQueryOptions({
    queryKey: postsKeys.feed,
    ...postListOptions("/feed"),
    refetchInterval: (query) => (poll && hasRecentlyProcessingPost(query.state.data) ? PROCESSING_REFETCH_MS : false)
  });

// GET /users/:id/posts: Posts eines Nutzers (fremdes Profil)
export const createUserPostsQueryOptions = (userId) =>
  infiniteQueryOptions({
    queryKey: postsKeys.ofUser(userId),
    ...postListOptions(`/users/${userId}/posts`),
    enabled: Boolean(userId)
  });
