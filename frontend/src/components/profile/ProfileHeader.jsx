import React, { memo, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { router } from "expo-router";

import FormError from "@/components/auth/FormError";
import { Icon } from "@/components/icons/Icon";
import AppButton from "@/components/ui/AppButton";
import AppText from "@/components/ui/AppText";
import { getLeagueData } from "@/constants/Progression";
import { Radius } from "@/constants/Radius";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";

import ProfileHeaderSkeleton from "./ProfileHeaderSkeleton";
import LevelProgress from "../LevelProgress";
import AppBadge from "../ui/AppBadge";
import Avatar from "../ui/Avatar";

// Fremdes Profil: profileData.isFollowing und onToggleFollow steuern den Folgen-Button; followError erscheint darunter
const ProfileHeader = memo(({ isLoading, isExternUser = true, sourceId, profileData, onToggleFollow, followError }) => {
  const MyTheme = useAppTheme();
  const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
  const { t } = useTranslation("profile");
  const profile = profileData || {};
  const isFollowing = isExternUser && Boolean(profile.isFollowing);
  const leagueName = profile?.leagueName || "Unranked";
  const rankName = profile?.rankName || "Newbie";
  const league = getLeagueData(leagueName);

  // Ohne eigenes Bild zeigt Avatar die Initiale des Displaynamens
  const avatarSource = useMemo(() => (profile.avatar ? { uri: profile.avatar } : null), [profile.avatar]);

  const transitionTag = sourceId ? `avatar-${profile.username}-${sourceId}` : `avatar-${profile.username}`;

  const handleEditProfile = useCallback(() => router.push("/setting/edit-profile"), []);

  const AvatarWrapper = isExternUser ? Animated.View : View;
  const wrapperProps = isExternUser ? { sharedTransitionTag: transitionTag } : {};
  return (
    <View style={styles.profileHeader}>
      <View style={styles.avatarContainer}>
        <AvatarWrapper {...wrapperProps} style={styles.avatarWrapper}>
          <Avatar source={avatarSource} name={profile.name || profile.username} size="big" />
        </AvatarWrapper>

        {!isLoading && profile.level && (
          <AppBadge label={`LVL ${profile.level}`} style={styles.levelBadge} textStyle={{ color: MyTheme.text }} />
        )}
      </View>

      {isLoading ? (
        <ProfileHeaderSkeleton styles={styles} />
      ) : (
        <>
          <AppText type="caption">@{profile.username}</AppText>

          <AppText type="h1">{profile.name}</AppText>

          <AppText type="caption" bold style={styles.leagueText}>
            {t(leagueName)} •{" "}
            <AppText bold type="caption" style={{ color: league?.color }}>
              {t(rankName)}
            </AppText>
          </AppText>

          <View style={{ height: Spacing.lg }}></View>

          <AppText type="body" style={styles.descriptionText}>
            {profile.description}
          </AppText>

          {/* Fortschritt nur mit Daten aus GET /me, nie ein geratener Stand */}
          {!isExternUser && profile.maxXp != null && (
            <LevelProgress
              currentXp={profile?.profileXp || 0}
              maxXp={profile?.maxXp}
              isLoading={isLoading}
              style={styles.levelProgress}
            />
          )}

          <View style={styles.actionButtons}>
            <AppButton
              title={isExternUser ? (isFollowing ? t("Following") : t("Follow")) : t("Edit Profile")}
              icon={
                isExternUser ? (
                  isFollowing ? (
                    <Icon name="checkmark" size={16} color={MyTheme.textOnAccent} />
                  ) : (
                    <Icon name="add" size={16} color={MyTheme.textOnAccent} />
                  )
                ) : (
                  <Icon name="pencil" size={16} color={MyTheme.textOnAccent} />
                )
              }
              onPress={isExternUser ? onToggleFollow : handleEditProfile}
              accessibilityLabel={
                isExternUser ? `${isFollowing ? t("Unfollow") : t("Follow")} ${profile.name}` : undefined
              }
            />
            <AppButton
              title={isExternUser ? t("Share Profile") : t("Share Stats")}
              icon={<Icon name="share" size={16} color={MyTheme.text} />}
              variant="secondary"
            />
          </View>
          {followError ? (
            <View style={styles.followError}>
              <FormError message={followError} />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
});

ProfileHeader.displayName = "ProfileHeader";

const getStyles = (theme) =>
  StyleSheet.create({
    avatarWrapper: {
      width: 110,
      height: 110,
      borderRadius: Radius.full,
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: "transparent"
    },
    profileHeader: {
      alignItems: "center",
      paddingTop: Spacing.lg
    },
    avatarContainer: {
      position: "relative",
      marginBottom: Spacing.md
    },
    actionButtons: {
      flexDirection: "row",
      gap: Spacing.md,
      marginTop: Spacing.lg
    },
    followError: {
      marginTop: Spacing.sm
    },
    levelBadge: {
      position: "absolute",
      bottom: -Spacing.sm,
      alignSelf: "center",
      backgroundColor: theme.accent,
      paddingVertical: 2,
      borderWidth: 2,
      borderColor: theme.background
    },
    leagueText: {
      marginTop: Spacing.xs
    },
    descriptionText: {
      color: theme.text,
      opacity: 0.9
    },
    levelProgress: {
      marginTop: Spacing.lg
    }
  });

export default ProfileHeader;
