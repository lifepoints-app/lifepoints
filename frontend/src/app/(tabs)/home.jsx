import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Animated, StyleSheet, View } from "react-native";

import { router } from "expo-router";

import FeedItem from "@/components/home/FeedItem";
import FeedListFooter from "@/components/home/FeedListFooter";
import AnimatedScreenList from "@/components/layout/AnimatedScreenList";
import ScreenWrapper from "@/components/layout/ScreenWrapper";
import EmptyView from "@/components/ui/EmptyView";
import SectionHeader from "@/components/ui/SectionHeader";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import { useHome } from "@/hooks/useHome";

const SKELETON_ITEMS = [1, 2, 3];

export default function HomeScreen() {
  const { t } = useTranslation("home");
  const MyTheme = useAppTheme();
  const {
    feedItems,
    isLoading,
    isError,
    retry,
    isRefreshing,
    now,
    refreshHomeData,
    loadMore,
    retryNextPage,
    isFetchingNextPage,
    isNextPageError
  } = useHome();
  const scrollY = useMemo(() => new Animated.Value(0), []);

  const renderHeader = useMemo(
    () => (
      <View style={[styles.paddedContent, styles.feedHeaderOffset]}>
        <SectionHeader title={"Feed"} />
      </View>
    ),
    []
  );

  const renderItem = useCallback(
    ({ item }) => <FeedItem {...item} now={now} isLoading={isLoading} />,
    [isLoading, now]
  );

  // GET /feed fehlgeschlagen oder noch keine eigenen und gefolgten Posts
  const emptyView = isError ? (
    <EmptyView
      icon="infoCircle"
      iconColor={MyTheme.error}
      title={t("Posts could not be loaded.")}
      description={t("Please check your internet connection and try again.")}
      actionTitle={t("Try again")}
      onAction={() => retry()}
    />
  ) : (
    <EmptyView
      icon="social"
      iconColor={MyTheme.accent}
      title={t("Your feed is still empty")}
      description={t("Follow friends or share your first good deed.")}
      actionTitle={t("Find friends")}
      onAction={() => router.push("/social")}
    />
  );

  return (
    <ScreenWrapper variant="list" scrollY={scrollY} scrollable={false}>
      <AnimatedScreenList
        scrollY={scrollY}
        data={isLoading ? SKELETON_ITEMS : feedItems}
        keyExtractor={(item, index) => (isLoading ? `skel-${index}` : String(item.id))}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={emptyView}
        ListFooterComponent={
          <FeedListFooter
            isFetchingNextPage={isFetchingNextPage}
            isNextPageError={isNextPageError}
            onRetry={retryNextPage}
          />
        }
        onRefresh={refreshHomeData}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        refreshing={isRefreshing}
        renderItem={renderItem}
        extraData={now}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  paddedContent: {
    paddingHorizontal: Spacing.md
  },
  // Abstand zur Toolbar
  feedHeaderOffset: {
    marginTop: Spacing.md
  }
});
