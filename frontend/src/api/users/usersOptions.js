import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import { mapPublicProfile, mapUserSummary } from "./usersMappers";
import { apiRequest } from "../client/api";

export const usersKeys = {
  all: ["users"],
  // Ohne ID: Präfix für alle geladenen Listen
  following: (userId) => (userId ? ["users", "following", userId] : ["users", "following"]),
  suggestions: ["users", "suggestions"],
  search: (query) => ["users", "search", query.toLowerCase()],
  profile: (username) => ["users", "profile", String(username).toLowerCase()],
  // Mutation-Key
  follow: ["users", "follow"]
};

const FOLLOWING_PAGE_SIZE = 50;
const SUGGESTIONS_LIMIT = 10;
// Längere Suchbegriffe lehnt GET /users/search ab
export const SEARCH_MAX_LENGTH = 50;
// So lange nach dem letzten Tastendruck startet die Live-Suche
export const SEARCH_DEBOUNCE_MS = 300;

// Eingabe im Suchfeld → Suchbegriff (führendes @ und Leerzeichen zählen nicht)
export const toSearchQuery = (text) => text.trim().replace(/^@/, "").trim().slice(0, SEARCH_MAX_LENGTH);

// GET /users/:id/following: wem der Nutzer folgt, seitenweise per Cursor
export const createFollowingQueryOptions = (userId) =>
  infiniteQueryOptions({
    queryKey: usersKeys.following(userId),
    queryFn: async ({ pageParam }) => {
      const cursor = pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : "";
      const page = await apiRequest(`/users/${userId}/following?limit=${FOLLOWING_PAGE_SIZE}${cursor}`);
      return { users: (page?.data || []).map(mapUserSummary), pagination: page?.pagination };
    },
    initialPageParam: null,
    getNextPageParam: (lastPage) => (lastPage?.pagination?.hasNextPage ? lastPage.pagination.nextCursor : undefined),
    enabled: Boolean(userId)
  });

// GET /users/suggestions: Vorschläge zum Folgen
export const createSuggestionsQueryOptions = () =>
  queryOptions({
    queryKey: usersKeys.suggestions,
    queryFn: async () =>
      ((await apiRequest(`/users/suggestions?limit=${SUGGESTIONS_LIMIT}`))?.data || []).map(mapUserSummary)
  });

// GET /users/search: Teil von Name oder Benutzername
export const createUserSearchQueryOptions = (query) =>
  queryOptions({
    queryKey: usersKeys.search(query),
    queryFn: async () =>
      ((await apiRequest(`/users/search?q=${encodeURIComponent(query)}`))?.data || []).map(mapUserSummary),
    enabled: query.length > 0
  });

// GET /users/by-username/:name: fremdes Profil
export const createPublicProfileQueryOptions = (username) =>
  queryOptions({
    queryKey: usersKeys.profile(username),
    queryFn: async () => mapPublicProfile(await apiRequest(`/users/by-username/${encodeURIComponent(username)}`)),
    enabled: Boolean(username)
  });
