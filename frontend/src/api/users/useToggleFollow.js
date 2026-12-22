import { useMutation, useQueryClient } from "@tanstack/react-query";

import { usersKeys } from "./usersOptions";
import { apiRequest } from "../client/api";
import { cancelFetches } from "../client/cancelFetches";
import { removePostsOfAuthor } from "../posts/postsCache";
import { postsKeys } from "../posts/postsOptions";
import { profileKeys } from "../profile/profileOptions";

// Nutzer in „Folge ich“ an die Stelle setzen, an der ihn auch der Server führt (absteigend nach ID)
const insertUser = (data, user) => {
  const pages = data.pages;
  if (!pages.length || pages.some((page) => page.users.some((entry) => entry.id === user.id))) return data;
  const found = pages.findIndex((page) => page.users.some((entry) => entry.id < user.id));
  const pageIndex = found === -1 ? pages.length - 1 : found;
  const users = [...pages[pageIndex].users, user].sort((a, b) => (a.id < b.id ? 1 : -1));
  return { ...data, pages: pages.map((page, index) => (index === pageIndex ? { ...page, users } : page)) };
};

// Folgen-Status in allen geladenen Listen (Folge ich, Vorschläge, Suche) und im fremden Profil setzen
const setFollowing = (queryClient, user, isFollowing) => {
  const patch = (entry) => (entry.id === user.id ? { ...entry, isFollowing } : entry);
  queryClient.setQueriesData({ queryKey: usersKeys.all }, (data) => {
    if (!data) return data;
    if (Array.isArray(data)) return data.map(patch);
    if (data.pages) return { ...data, pages: data.pages.map((page) => ({ ...page, users: page.users.map(patch) })) };
    return patch(data);
  });
  if (!isFollowing) return;
  const { id, name, username, avatar, level } = user;
  queryClient.setQueriesData({ queryKey: usersKeys.following() }, (data) =>
    data?.pages ? insertUser(data, { id, name, username, avatar, level, isFollowing: true }) : data
  );
};

const ofUser = (userId) => (mutation) => mutation.state.variables?.user.id === userId;

// Folgen/Entfolgen: POST bzw. DELETE /users/:id/follow, Aufruf mit { user, follow }.
// Die Anzeige wechselt sofort und springt bei einem Fehler auf den zuletzt bestätigten Stand zurück.
// Schnelles Hin und Her: Die Anfragen laufen nacheinander (scope), nur die letzte bestimmt die Anzeige.
export const useToggleFollow = () => {
  const queryClient = useQueryClient();
  const isLastOfUser = (userId) =>
    queryClient.isMutating({ mutationKey: usersKeys.follow, predicate: ofUser(userId) }) === 1;

  return useMutation({
    mutationKey: usersKeys.follow,
    scope: { id: "follow" },
    // Ohne Netz sofort scheitern (und zurückspringen), statt bis zur nächsten Verbindung zu warten
    networkMode: "always",
    // Fastify lehnt einen leeren Body bei Content-Type application/json ab
    mutationFn: ({ user, follow }) =>
      apiRequest(`/users/${user.id}/follow`, { method: follow ? "POST" : "DELETE", body: JSON.stringify({}) }),
    onMutate: async ({ user, follow }) => {
      await cancelFetches(queryClient, usersKeys.all);
      // Läuft für den Nutzer schon eine Anfrage, gilt deren bestätigter Stand (gemeinsames Objekt)
      const earlier = queryClient
        .getMutationCache()
        .findAll({ mutationKey: usersKeys.follow, status: "pending", predicate: ofUser(user.id) })
        .find((mutation) => mutation.state.context);
      setFollowing(queryClient, user, follow);
      return { confirmed: earlier?.state.context.confirmed ?? { isFollowing: user.isFollowing } };
    },
    onSuccess: (_data, { user, follow }, { confirmed }) => {
      confirmed.isFollowing = follow;
      // Posts eines entfolgten Nutzers gehören nicht mehr in den Feed, auch wenn das Nachladen scheitert
      if (!follow && isLastOfUser(user.id)) removePostsOfAuthor(queryClient, user.id);
    },
    onError: (error, { user }, context) => {
      console.error("Folgen konnte nicht geändert werden:", error?.code || error?.message);
      if (context && isLastOfUser(user.id)) setFollowing(queryClient, user, context.confirmed.isFollowing);
    },
    onSettled: () => {
      // Erst nach der letzten Anfrage nachladen, sonst überschreibt die Antwort noch wartende Änderungen
      if (queryClient.isMutating({ mutationKey: usersKeys.follow }) > 1) return;
      queryClient.invalidateQueries({ queryKey: usersKeys.all });
      queryClient.invalidateQueries({ queryKey: postsKeys.feed });
      queryClient.invalidateQueries({ queryKey: profileKeys.me });
    }
  });
};
