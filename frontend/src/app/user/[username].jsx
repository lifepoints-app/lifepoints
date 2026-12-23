import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Animated, StyleSheet, View } from "react-native";

import { useLocalSearchParams } from "expo-router";

import { useUserPosts } from "@/api/posts/usePosts";
import { useMyProfile } from "@/api/profile/useMyProfile";
import { useToggleFollow } from "@/api/users/useToggleFollow";
import { usePublicProfile } from "@/api/users/useUsers";
import FeedItem from "@/components/home/FeedItem";
import FeedListFooter from "@/components/home/FeedListFooter";
import AnimatedScreenList from "@/components/layout/AnimatedScreenList";
import ScreenWrapper from "@/components/layout/ScreenWrapper";
import ProfileHeader from "@/components/profile/ProfileHeader";
import EmptyView from "@/components/ui/EmptyView";
import SectionHeader from "@/components/ui/SectionHeader";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import { triggerHaptic } from "@/utils/haptics";

const SKELETON_ITEMS = [1, 2];
// 404: Konto gibt es nicht (mehr). 400: kein gültiger Benutzername im Link (z. B. zu lang)
const NOT_FOUND_STATUS = [400, 404];

// Fremdes Profil aus GET /users/by-username/:name mit den Posts aus GET /users/:id/posts
export default function PublicProfileScreen() {
  const { username, sourceId } = useLocalSearchParams();
  const { t } = useTranslation("profile");
  const MyTheme = useAppTheme();
  const scrollY = useMemo(() => new Animated.Value(0), []);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Bezugszeitpunkt für "vor X Minuten"
  const [now, setNow] = useState(Date.now);

  const { data: profile, error: profileError, refetch: refetchProfile } = usePublicProfile(username);
  const { data: me } = useMyProfile();
  const posts = useUserPosts(profile?.id);
  const { mutate: toggleFollow, isError: isFollowError } = useToggleFollow();

  const isNotFound = NOT_FOUND_STATUS.includes(profileError?.status);
  const isProfileError = Boolean(profileError) && !profile;
  const isPostsError = !posts.data && posts.isError;
  const isPostsLoading = !posts.data && !posts.isError;
  const isOwnProfile = Boolean(profile && me) && profile.id === me.id;

  const { refetch: refetchPosts } = posts;
  const hasProfile = Boolean(profile);
  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      // Ohne Profil fehlt die ID für die Posts (refetch ignoriert enabled); sie laden dann von selbst, sobald es da ist
      await Promise.all([refetchProfile(), hasProfile ? refetchPosts() : undefined]);
    } finally {
      setNow(Date.now());
      setIsRefreshing(false);
    }
  }, [refetchProfile, refetchPosts, hasProfile]);

  const handleToggleFollow = useCallback(() => {
    if (!profile.isFollowing) triggerHaptic("success");
    toggleFollow({ user: profile, follow: !profile.isFollowing });
  }, [profile, toggleFollow]);

  const renderItem = useCallback(
    ({ item }) => <FeedItem {...item} hasProfile={false} now={now} isLoading={isPostsLoading} />,
    [isPostsLoading, now]
  );

  if (isNotFound || isProfileError) {
    return (
      <ScreenWrapper variant="stack" scrollable={false} style={styles.centered}>
        {isNotFound ? (
          <EmptyView
            icon="profile"
            title={t("Profile not found")}
            description={t("This profile does not exist or is no longer available.")}
          />
        ) : (
          <EmptyView
            icon="infoCircle"
            iconColor={MyTheme.error}
            title={t("Could not load the profile")}
            description={t("Please check your internet connection and try again.")}
            actionTitle={t("Try again")}
            onAction={() => refetchProfile()}
          />
        )}
      </ScreenWrapper>
    );
  }

  const emptyView = isPostsError ? (
    <EmptyView
      icon="infoCircle"
      iconColor={MyTheme.error}
      iconSize={24}
      title={t("Could not load the posts")}
      description={t("Please check your internet connection and try again.")}
      actionTitle={t("Try again")}
      onAction={() => refetchPosts()}
    />
  ) : (
    <EmptyView
      icon="camera"
      iconColor={MyTheme.accent}
      iconSize={24}
      title={t("No posts yet")}
      description={t("Shared good deeds will appear here.")}
    />
  );

  return (
    <ScreenWrapper variant="list" scrollY={scrollY} scrollable={false}>
      <AnimatedScreenList
        testID="user-posts"
        scrollY={scrollY}
        data={isPostsLoading ? SKELETON_ITEMS : posts.posts}
        keyExtractor={(item, index) => (isPostsLoading ? `skel-${index}` : String(item.id))}
        ListHeaderComponent={
          <View style={styles.header}>
            <ProfileHeader
              isLoading={!profile}
              isExternUser={!isOwnProfile}
              sourceId={sourceId}
              profileData={profile}
              onToggleFollow={handleToggleFollow}
              followError={isFollowError ? t("Your change could not be saved. Please try again.") : undefined}
            />
            <SectionHeader title={t("Posts")} />
          </View>
        }
        ListEmptyComponent={emptyView}
        ListFooterComponent={
          <FeedListFooter
            isFetchingNextPage={posts.isFetchingNextPage}
            isNextPageError={posts.isFetchNextPageError}
            onRetry={posts.retryNextPage}
          />
        }
        onRefresh={refresh}
        refreshing={isRefreshing}
        onEndReached={posts.loadMore}
        onEndReachedThreshold={0.5}
        renderItem={renderItem}
        extraData={now}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  // Gleiche Sektionsabstände wie im eigenen Profil (xl), zentral über gap
  header: {
    gap: Spacing.xl,
    paddingHorizontal: Spacing.md
  },
  centered: {
    justifyContent: "center"
  }
});
