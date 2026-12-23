import { useCallback, useEffect, useMemo, useRef } from "react";

import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";

import { removePost } from "./postsCache";
import { mapPost, toCreatePostBody } from "./postsMappers";
import { createFeedQueryOptions, createUserPostsQueryOptions, postsKeys } from "./postsOptions";
import { apiRequest } from "../client/api";
import { cancelFetches } from "../client/cancelFetches";
import { uploadImage } from "../media/uploadImage";
import { profileKeys } from "../profile/profileOptions";

// Alle geladenen Seiten als eine Liste (Reihenfolge des Servers, neueste zuerst).
// loadMore lädt am Listenende die nächste Seite; nach einem Fehler erst wieder über retryNextPage, sonst würde
// die Liste am Ende endlos neu anfragen.
// Lädt die Liste gerade neu, wartet die nächste Seite: fetchNextPage bräche das Neuladen sonst ab, neue Posts fehlten.
const usePostList = (options) => {
  const query = useInfiniteQuery(options);
  const { data, hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const posts = useMemo(() => (data?.pages || []).flatMap((page) => page.posts), [data]);
  const isNextPageWaiting = useRef(false);

  const retryNextPage = useCallback(() => {
    if (isFetching) isNextPageWaiting.current = true;
    else fetchNextPage();
  }, [isFetching, fetchNextPage]);
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) retryNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, retryNextPage]);

  // Neuladen fertig: die wartende nächste Seite holen
  useEffect(() => {
    if (isFetching || !isNextPageWaiting.current) return;
    isNextPageWaiting.current = false;
    if (hasNextPage) fetchNextPage();
  }, [isFetching, hasNextPage, fetchNextPage]);

  return { ...query, posts, loadMore, retryNextPage };
};

// Feed aus GET /feed: eigene und gefolgte Posts.
// poll: ob der Feed nachladen darf, solange ein eigener Post geprüft wird (nur bei sichtbarem Home-Tab)
export const useFeed = ({ poll = true } = {}) => usePostList(createFeedQueryOptions({ poll }));

// Posts eines Nutzers aus GET /users/:id/posts (fremdes Profil); ohne userId wird nichts geladen
export const useUserPosts = (userId) => usePostList(createUserPostsQueryOptions(userId));

// Post erstellen: Bild hochladen (POST /media/uploads + Direkt-Upload), dann POST /posts mit dem erledigten Durchlauf.
// Der neue Post steht sofort oben im Feed (Status "processing", bis der worker das Bild geprüft hat).
export const useCreatePost = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: postsKeys.create,
    mutationFn: async ({ image, taskRunId, caption }) => {
      const mediaId = await uploadImage(image, "post");
      return mapPost(
        await apiRequest("/posts", {
          method: "POST",
          body: JSON.stringify(toCreatePostBody({ mediaId, taskRunId, caption }))
        })
      );
    },
    onSuccess: (post) => {
      queryClient.setQueryData(postsKeys.feed, (data) =>
        data?.pages?.length
          ? { ...data, pages: [{ ...data.pages[0], posts: [post, ...data.pages[0].posts] }, ...data.pages.slice(1)] }
          : data
      );
      queryClient.invalidateQueries({ queryKey: postsKeys.feed });
      // Zähler „Posts“ im Profil
      queryClient.invalidateQueries({ queryKey: profileKeys.me });
    }
  });
};

// Eigenen Post löschen (DELETE /posts/:id): macht den Durchlauf wieder frei, er kann danach neu gepostet werden.
export const useDeletePost = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: postsKeys.delete,
    mutationFn: async (postId) => {
      try {
        await apiRequest(`/posts/${postId}`, { method: "DELETE" });
      } catch (error) {
        // Schon gelöscht (z. B. auf einem anderen Gerät): Ziel erreicht
        if (error?.code !== "post_not_found") throw error;
      }
    },
    onSuccess: async (_data, postId) => {
      // Ein laufendes Nachladen könnte den gelöschten Post sonst wieder in den Cache schreiben
      await cancelFetches(queryClient, postsKeys.all);
      removePost(queryClient, postId);
      // Feed und die Posts auf dem eigenen Profil (user/[username])
      queryClient.invalidateQueries({ queryKey: postsKeys.feed });
      queryClient.invalidateQueries({ queryKey: postsKeys.ofUser() });
      // Zähler „Posts“ im Profil
      queryClient.invalidateQueries({ queryKey: profileKeys.me });
    }
  });
};
