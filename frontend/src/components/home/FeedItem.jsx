import React, { memo, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { router } from "expo-router";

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
    username,
    avatar,
    description,
    image,
    initialLikes = 120,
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

    const myUsername = useStore((state) => state.profile?.username);
    const myName = useStore((state) => state.profile?.name);
    const isOwner = useMemo(() => username === myUsername, [username, myUsername]);
    const avatarName = isOwner ? myName || username : username;
    const { isLiked, likesCount, heartScale, heartOpacity, handleLike, handleShare, handleDoubleTap } = useFeedItem({
      initialLikes: initialLikes,
      username: username,
      description: description
    });

    // Nur fremde Posts verlinken auf das Nutzerprofil; der eigene Name ist nicht anklickbar
    const navigateToProfile = useCallback(() => {
      router.push({
        pathname: `/user/${username}`,
        params: { sourceId: id }
      });
    }, [username, id]);
    const onProfilePress = isOwner ? undefined : navigateToProfile;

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
            isLiked={isLiked}
            handleShare={handleShare}
            likesCount={likesCount}
          />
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
    }
  });

export default FeedItem;
