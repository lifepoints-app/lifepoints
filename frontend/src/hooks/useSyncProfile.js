import { useEffect } from "react";

import { useQueryClient } from "@tanstack/react-query";

import {
  AVATAR_PROCESSING_MAX_AGE_MS,
  AVATAR_REFETCH_MS,
  isAvatarProcessing,
  profileKeys
} from "@/api/profile/profileOptions";
import { useAvatarUpload } from "@/api/profile/useAvatarUpload";
import { useMyProfile } from "@/api/profile/useMyProfile";
import useStore from "@/store/useStore";

// Übernimmt die Stammdaten aus GET /me in den Store, damit Posts und Feed den echten Benutzernamen nutzen.
// Das Profilbild kommt nur vom Backend (URL oder null), nie ein lokaler Dateipfad.
// Solange ein neues Profilbild verarbeitet wird, lädt GET /me regelmäßig nach.
export const useSyncProfile = () => {
  const queryClient = useQueryClient();
  const avatarUpload = useAvatarUpload();
  const { data } = useMyProfile({
    refetchInterval: (query) => (isAvatarProcessing(avatarUpload, query.state.data) ? AVATAR_REFETCH_MS : false)
  });

  useEffect(() => {
    if (!data) return;

    useStore.getState().updateProfile({
      id: data.id,
      name: data.name,
      username: data.username,
      description: data.description ?? "",
      avatar: data.avatar ?? null
    });
  }, [data]);

  // Nach der Höchstdauer die Vorschau verwerfen (Bild abgelehnt oder Job hängt): dann gilt wieder das Backend-Bild
  useEffect(() => {
    if (!avatarUpload) return undefined;
    const remaining = Math.max(0, avatarUpload.startedAt + AVATAR_PROCESSING_MAX_AGE_MS - Date.now());
    const timer = setTimeout(() => queryClient.setQueryData(profileKeys.avatarUpload, null), remaining);
    return () => clearTimeout(timer);
  }, [avatarUpload, queryClient]);
};
