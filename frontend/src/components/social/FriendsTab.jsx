import React, { memo, useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { router } from "expo-router";

import { SEARCH_MAX_LENGTH, toSearchQuery } from "@/api/users/usersOptions";
import { useToggleFollow } from "@/api/users/useToggleFollow";
import { useFollowing, useSuggestions, useUserSearch } from "@/api/users/useUsers";
import FormError from "@/components/auth/FormError";
import InviteFriendCard from "@/components/profile/InviteFriendCard";
import AppButton from "@/components/ui/AppButton";
import AppInput from "@/components/ui/AppInput";
import AppPressable from "@/components/ui/AppPressable";
import AppText from "@/components/ui/AppText";
import Avatar from "@/components/ui/Avatar";
import BaseCard from "@/components/ui/BaseCard";
import EmptyView from "@/components/ui/EmptyView";
import SectionHeader from "@/components/ui/SectionHeader";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import useStore from "@/store/useStore";
import { triggerHaptic } from "@/utils/haptics";

import UserRowsSkeleton from "./UserRowsSkeleton";

const FriendRow = memo(({ user, onToggleFollow }) => {
  const { isFollowing } = user;
  const MyTheme = useAppTheme();
  const { t } = useTranslation("profile");

  return (
    <View style={styles.row}>
      <AppPressable
        style={styles.rowUser}
        // Ohne Benutzernamen gibt es keine Profilseite (user/[username])
        disabled={!user.username}
        onPress={() => router.push(`/user/${user.username}`)}
        accessibilityRole="link"
        accessibilityLabel={user.name}
      >
        <Avatar source={user.avatar ? { uri: user.avatar } : null} name={user.name} />
        <View style={styles.rowText}>
          <AppText bold numberOfLines={1}>
            {user.name}
          </AppText>
          <AppText type="caption" numberOfLines={1} style={{ color: MyTheme.textMuted }}>
            {user.username ? `@${user.username} • ` : ""}LVL {user.level}
          </AppText>
        </View>
      </AppPressable>
      <AppButton
        size="sm"
        variant={isFollowing ? "outline" : "primary"}
        title={isFollowing ? t("Following") : t("Follow")}
        onPress={() => onToggleFollow(user)}
        accessibilityLabel={`${isFollowing ? t("Unfollow") : t("Follow")} ${user.name}`}
      />
    </View>
  );
});
FriendRow.displayName = "FriendRow";

// Karte mit Nutzern samt Lade-, Fehler- und Leerzustand (empty)
const UserList = ({ list, errorTitle, empty, onToggleFollow, testID }) => {
  const MyTheme = useAppTheme();
  const { t } = useTranslation("profile");

  if (list.isLoading) return <UserRowsSkeleton testID={`${testID}-loading`} />;
  if (list.isError) {
    return (
      <EmptyView
        icon="infoCircle"
        iconColor={MyTheme.error}
        iconSize={24}
        title={errorTitle}
        description={t("Please check your internet connection and try again.")}
        actionTitle={t("Try again")}
        onAction={() => list.retry()}
      />
    );
  }
  if (list.users.length === 0) return <EmptyView iconColor={MyTheme.accent} iconSize={24} {...empty} />;
  return (
    <BaseCard>
      {list.users.map((user) => (
        <FriendRow key={user.id} user={user} onToggleFollow={onToggleFollow} />
      ))}
    </BaseCard>
  );
};

// Freunde: wem ich folge, Vorschläge und Live-Suche, alles aus dem Backend (src/api/users)
export default function FriendsTab() {
  const { t } = useTranslation("profile");
  const myUsername = useStore((state) => state.profile?.username);
  const [searchText, setSearchText] = useState("");
  const searchQuery = toSearchQuery(searchText);
  const isSearching = searchQuery.length > 0;

  const following = useFollowing();
  const suggestions = useSuggestions();
  const search = useUserSearch(searchQuery);
  const { mutateAsync: toggleFollow } = useToggleFollow();
  // Alle Zeilen teilen sich die Mutation, ihr isError kennt nur den letzten Aufruf. Deshalb zählt hier das Ergebnis
  // jedes Aufrufs, je Nutzer aber nur das des letzten Tippens. Das nächste Tippen blendet den Hinweis aus.
  const [isFollowError, setIsFollowError] = useState(false);
  const lastToggles = useRef(new Map());

  const handleToggleFollow = useCallback(
    (user) => {
      if (!user.isFollowing) triggerHaptic("success");
      const toggle = {};
      lastToggles.current.set(user.id, toggle);
      setIsFollowError(false);
      toggleFollow({ user, follow: !user.isFollowing }).catch(() => {
        // Protokolliert und zurückgesetzt wird in useToggleFollow
        if (lastToggles.current.get(user.id) === toggle) setIsFollowError(true);
      });
    },
    [toggleFollow]
  );

  // Zahl erst zeigen, wenn die Liste geladen ist
  const withCount = (title, list, count) => (list.isLoading || list.isError ? title : `${title} (${count})`);

  return (
    <View style={styles.container}>
      <View style={styles.search}>
        <SectionHeader title={t("Find friends")} style={styles.searchHeader} />
        <AppInput
          icon="search"
          placeholder={t("Search by name or username")}
          value={searchText}
          onChangeText={setSearchText}
          maxLength={SEARCH_MAX_LENGTH}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          rightIcon={searchText ? "close" : undefined}
          onRightIconPress={() => setSearchText("")}
          rightIconLabel={t("Clear search")}
          bottomMargin={false}
          accessibilityLabel={t("Search by name or username")}
        />
        {isFollowError && <FormError message={t("Your change could not be saved. Please try again.")} />}
      </View>

      {isSearching ? (
        <View>
          <SectionHeader title={withCount(t("Search results"), search, search.users.length)} />
          <UserList
            testID="search"
            list={search}
            errorTitle={t("Search is not available right now")}
            empty={{
              icon: "search",
              title: t("No users found"),
              description: t("Check the spelling or invite your friends to LifePoints.")
            }}
            onToggleFollow={handleToggleFollow}
          />
        </View>
      ) : (
        <>
          <View>
            <SectionHeader title={withCount(t("Following"), following, following.total)} />
            <UserList
              testID="following"
              list={following}
              errorTitle={t("Could not load who you follow")}
              empty={{
                icon: "profile",
                title: t("You are not following anyone yet"),
                description: t("Follow friends to see their good deeds in your feed.")
              }}
              onToggleFollow={handleToggleFollow}
            />
            {following.hasNextPage && (
              <AppButton
                size="sm"
                variant="link"
                title={t("More")}
                loading={following.isFetchingNextPage}
                onPress={() => following.fetchNextPage()}
              />
            )}
          </View>

          <View>
            <SectionHeader title={t("Suggestions")} />
            <UserList
              testID="suggestions"
              list={suggestions}
              errorTitle={t("Could not load suggestions")}
              empty={{
                icon: "social",
                title: t("No suggestions right now"),
                description: t("Search for friends by name or invite them to LifePoints.")
              }}
              onToggleFollow={handleToggleFollow}
            />
          </View>
        </>
      )}

      <InviteFriendCard referralCode={myUsername} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.lg
  },
  search: {
    gap: Spacing.sm
  },
  // Abstand zum Suchfeld wie bei den anderen Überschriften: gap (sm) + sm
  searchHeader: {
    marginBottom: Spacing.sm
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.md,
    paddingVertical: Spacing.sm
  },
  rowUser: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md
  },
  rowText: {
    flex: 1
  }
});
