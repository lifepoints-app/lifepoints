import { useCallback, useState } from "react";

import { useFocusEffect } from "expo-router";

import { useFeed } from "@/api/posts/usePosts";

// Home-Feed: eigene und gefolgte Posts aus GET /feed
export const useHome = () => {
  const [isRefreshing, setIsRefreshing] = useState(false);
  // Bezugszeitpunkt für "vor X Minuten": wird nur beim Fokus und beim Aktualisieren neu gesetzt
  const [now, setNow] = useState(Date.now);
  // Die Tabs bleiben gemountet: ohne diese Prüfung liefe das Nachladen auch in den anderen Tabs weiter
  const [isFocused, setIsFocused] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      setIsFocused(true);
      return () => setIsFocused(false);
    }, [])
  );

  const {
    data,
    posts,
    isLoading,
    isError,
    refetch,
    loadMore,
    retryNextPage,
    isFetchingNextPage,
    isFetchNextPageError
  } = useFeed({ poll: isFocused });

  const refreshHomeData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await refetch();
    } finally {
      setNow(Date.now());
      setIsRefreshing(false);
    }
  }, [refetch]);

  return {
    feedItems: posts,
    isLoading,
    // Fehler nur ohne geladene Posts; scheitert ein Nachladen (Aktualisieren, nächste Seite), bleibt der letzte Stand stehen
    isError: isError && !data,
    retry: refetch,
    isRefreshing,
    now,
    refreshHomeData,
    loadMore,
    retryNextPage,
    isFetchingNextPage,
    isNextPageError: isFetchNextPageError
  };
};
