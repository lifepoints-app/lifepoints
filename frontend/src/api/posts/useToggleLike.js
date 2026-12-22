import { useMutation, useQueryClient } from "@tanstack/react-query";

import { findPost, updatePost } from "./postsCache";
import { postsKeys } from "./postsOptions";
import { apiRequest } from "../client/api";
import { cancelFetches } from "../client/cancelFetches";

const toLikeState = ({ likedByMe, likeCount }) => ({ likedByMe, likeCount });

// Like setzen/entfernen: POST bzw. DELETE /posts/:id/like, Aufruf mit { liked }.
// Herz und Zahl wechseln sofort und springen bei einem Fehler auf den zuletzt bestätigten Stand zurück.
// Schnelles Hin und Her: Die Anfragen eines Posts laufen nacheinander (scope), nur die letzte bestimmt die Anzeige.
export const useToggleLike = (postId) => {
  const queryClient = useQueryClient();
  const mutationKey = postsKeys.like(postId);
  const isLast = () => queryClient.isMutating({ mutationKey }) === 1;

  return useMutation({
    mutationKey,
    scope: { id: `like-${postId}` },
    // Ohne Netz sofort scheitern (und zurückspringen), statt bis zur nächsten Verbindung zu warten
    networkMode: "always",
    // Fastify lehnt einen leeren Body bei Content-Type application/json ab
    mutationFn: ({ liked }) =>
      apiRequest(`/posts/${postId}/like`, { method: liked ? "POST" : "DELETE", body: JSON.stringify({}) }),
    onMutate: async ({ liked }) => {
      const cancelled = await cancelFetches(queryClient, postsKeys.all);
      // Läuft für den Post schon eine Anfrage, gilt deren bestätigter Stand (gemeinsames Objekt)
      const earlier = queryClient
        .getMutationCache()
        .findAll({ mutationKey, status: "pending" })
        .find((mutation) => mutation.state.context)?.state.context;
      const post = findPost(queryClient, postId);
      updatePost(queryClient, postId, ({ likedByMe, likeCount }) =>
        likedByMe === liked ? {} : { likedByMe: liked, likeCount: Math.max(0, likeCount + (liked ? 1 : -1)) }
      );
      return {
        confirmed: earlier?.confirmed ?? (post ? toLikeState(post) : {}),
        cancelled: [...(earlier?.cancelled ?? []), ...cancelled]
      };
    },
    onSuccess: (state, _variables, { confirmed }) => {
      Object.assign(confirmed, toLikeState(state));
      if (isLast()) updatePost(queryClient, postId, () => confirmed);
    },
    onError: (error, _variables, context) => {
      console.error("Like konnte nicht geändert werden:", error?.code || error?.message);
      if (context && isLast()) updatePost(queryClient, postId, () => context.confirmed);
    },
    onSettled: (_data, error, _variables, context) => {
      if (!isLast()) return;
      // Nach einem Fehler gilt der Server (z. B. Post gelöscht). Sonst nur Abfragen neu starten, die für das Like
      // abgebrochen wurden oder gerade laufen und den Stand davor liefern könnten.
      queryClient.invalidateQueries({
        queryKey: postsKeys.all,
        predicate: (query) =>
          Boolean(error) || query.state.fetchStatus !== "idle" || Boolean(context?.cancelled.includes(query.queryHash))
      });
    }
  });
};
