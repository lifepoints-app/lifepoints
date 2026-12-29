import { useMemo } from "react";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import {
  createFollowingQueryOptions,
  createPublicProfileQueryOptions,
  createSuggestionsQueryOptions,
  createUserSearchQueryOptions,
  SEARCH_DEBOUNCE_MS
} from "./usersOptions";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { useMyProfile } from "../profile/useMyProfile";

// Wem ich folge. Ein gerade entfolgter Nutzer bleibt bis zum Nachladen mit isFollowing: false im Cache
// (useToggleFollow) und fehlt deshalb hier; schlägt das Entfolgen fehl, steht er wieder an seinem Platz.
export const useFollowing = () => {
  const me = useMyProfile();
  const query = useInfiniteQuery(createFollowingQueryOptions(me.data?.id));

  const users = useMemo(
    () => (query.data?.pages || []).flatMap((page) => page.users).filter((user) => user.isFollowing),
    [query.data]
  );
  // Sind noch nicht alle Seiten geladen, kennt nur GET /me die Gesamtzahl
  const total = query.hasNextPage ? Math.max(me.data?.counts?.following ?? 0, users.length) : users.length;
  const isError = !query.data && (query.isError || (!me.data && me.isError));

  return {
    users,
    total,
    isLoading: !query.data && !isError,
    isError,
    // Ohne GET /me fehlt die eigene ID: dann zuerst das eigene Profil neu laden
    retry: me.data ? query.refetch : me.refetch,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: query.fetchNextPage
  };
};

// Vorschläge ohne die Nutzer, denen ich inzwischen folge
export const useSuggestions = () => {
  const query = useQuery(createSuggestionsQueryOptions());
  const users = useMemo(() => (query.data || []).filter((user) => !user.isFollowing), [query.data]);
  return {
    users,
    isLoading: !query.data && !query.isError,
    isError: !query.data && query.isError,
    retry: query.refetch
  };
};

// Live-Suche: fragt erst nach einer kurzen Tipppause an. query kommt aus toSearchQuery.
export const useUserSearch = (query) => {
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const search = useQuery(createUserSearchQueryOptions(debouncedQuery));
  const isWaiting = debouncedQuery !== query;
  return {
    users: search.data || [],
    isLoading: isWaiting || (!search.data && !search.isError),
    isError: !isWaiting && !search.data && search.isError,
    retry: search.refetch
  };
};

export const usePublicProfile = (username) => useQuery(createPublicProfileQueryOptions(username));
