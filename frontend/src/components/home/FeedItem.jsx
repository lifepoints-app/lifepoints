import React, { memo, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { router } from "expo-router";

import FormError from "@/components/auth/FormError";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import { useFeedItem } from "@/hooks/useFeedItem";
import useStore from "@/store/useStore";

import FeedImageContainer from "./FeedImageContainer";
import FeedItemActionBar from "./FeedItemActionBar";
import FeedItemFooter from "./FeedItemFooter";
import FeedItemHeader from "./FeedItemHeader";
import FeedItemSkeleton from "./FeedItemSkeleton";
import HiddenPostNotice from "./HiddenPostNotice";
import AppText from "../ui/AppText";
import Separator from "../ui/Separator";

const FeedItem = memo(
  ({
    authorId,
    username,
    avatar,
    description,
    image,
    likeCount = 0,
    likedByMe = false,
    // false: kein Link zum Profil (Autor ohne Profilseite oder Post auf seiner eigenen Profilseite)
    hasProfile = true,
    id,
    taskName,
    taskId,
    taskPoints,
    taskCompletedAt,
    taskRunId,
    taskIcon,
    createdAt,
    status,
    now,
    isLoading
  }) => {
    const MyTheme = useAppTheme();
    const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
    const { t } = useTranslation("home");

    const myId = useStore((state) => state.profile?.id);
    const myUsername = useStore((state) => state.profile?.username);
    const myName = useStore((state) => state.profile?.name);
    // Über die ID: der Benutzername im Post kann nach einer Änderung noch der alte sein. Die eigene ID fehlt im Store
    // nur, bis GET /me zum ersten Mal geantwortet hat.
    const isOwner = myId && authorId ? authorId === myId : username === myUsername;
    const avatarName = isOwner ? myName || username : username;
    const { isLikeError, heartScale, heartOpacity, handleLike, handleShare, handleDoubleTap } = useFeedItem({
      id,
      isLiked: likedByMe,
      username,
      description
    });

    // Nur fremde Posts verlinken auf das Nutzerprofil; der eigene Name ist nicht anklickbar
    const navigateToProfile = useCallback(() => {
      router.push({
        pathname: `/user/${username}`,
        params: { sourceId: id }
      });
    }, [username, id]);
    const onProfilePress = isOwner || !hasProfile ? undefined : navigateToProfile;

    const handleTaskPress = useCallback(() => router.push(`/task/${taskId}`), [taskId]);

    if (isLoading) return <FeedItemSkeleton styles={styles} />;
    return (
      <>
        <View style={styles.card}>
          <FeedItemHeader
            id={id}
            username={username}
            avatar={avatar}
            avatarName={avatarName}
            taskName={taskName}
            taskPoints={taskPoints}
            onPress={onProfilePress}
            onTaskPress={taskId ? handleTaskPress : undefined}
          />

          {image ? (
            <FeedImageContainer
              image={image}
              heartOpacity={heartOpacity}
              heartScale={heartScale}
              onPress={handleDoubleTap}
            />
          ) : null}
          {/* Beide Zustände sieht nur der Autor: das Backend liefert anderen nur veröffentlichte Posts */}
          {status === "processing" ? (
            <AppText type="caption" style={styles.statusHint}>
              {t("Your post is being checked and will be visible to others shortly.")}
            </AppText>
          ) : null}
          {status === "hidden" ? (
            <HiddenPostNotice
              postId={id}
              taskId={taskId}
              taskRunId={taskRunId}
              taskTitle={taskName}
              taskIcon={taskIcon}
              taskPoints={taskPoints}
              taskCompletedAt={taskCompletedAt}
              caption={description}
              now={now}
            />
          ) : null}
          <FeedItemActionBar
            handleLike={handleLike}
            isLiked={likedByMe}
            handleShare={handleShare}
            likesCount={likeCount}
          />
          {isLikeError ? (
            <View style={styles.likeError}>
              <FormError message={t("Your like could not be changed. Please try again.")} />
            </View>
          ) : null}
          <FeedItemFooter
            username={username}
            description={description}
            createdAt={createdAt}
            now={now}
            onPress={onProfilePress}
          />
        </View>
        <Separator />
      </>
    );
  }
);
FeedItem.displayName = "FeedItem";

const getStyles = (theme) =>
  StyleSheet.create({
    card: {
      backgroundColor: theme.surface,
      paddingBottom: Spacing.sm
    },
    statusHint: {
      color: theme.textMuted,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm
    },
    likeError: {
      paddingHorizontal: Spacing.md - Spacing.xs,
      paddingBottom: Spacing.sm
    }
  });

export default FeedItem;
