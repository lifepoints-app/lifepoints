import { useCallback, useRef, useState } from "react";
import { Animated, Platform, Share } from "react-native";

import { useToggleLike } from "@/api/posts/useToggleLike";
import { Duration, Spring } from "@/constants/Motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";

const DOUBLE_PRESS_DELAY = 300;

// isLiked kommt aus dem Post im Query-Cache; useToggleLike ändert ihn dort sofort
export const useFeedItem = ({ id, isLiked, username, description }) => {
  const { mutate: toggleLike, isError: isLikeError } = useToggleLike(id);
  const lastTap = useRef(0);
  const reduceMotion = useReducedMotion();

  const [heartScale] = useState(() => new Animated.Value(0));
  const [heartOpacity] = useState(() => new Animated.Value(0));

  const handleLike = useCallback(() => toggleLike({ liked: !isLiked }), [toggleLike, isLiked]);

  const handleShare = useCallback(async () => {
    try {
      const result = await Share.share({
        message: `Schau dir diesen Beitrag von ${username} an: "${description}" \n\nlifepoints://profile`,
        title: `Beitrag von ${username}`
      });

      if (result.action === Share.sharedAction) {
        if (result.activityType) {
          console.log("Geteilt mit:", result.activityType);
        } else {
          console.log("Erfolgreich geteilt");
        }
      } else if (result.action === Share.dismissedAction) {
        console.log("Teilen abgebrochen");
      }
    } catch (error) {
      console.error("Fehler beim Teilen:", error.message);
    }
  }, [username, description]);

  const handleDoubleTap = useCallback(() => {
    const now = Date.now();
    let isDoubleTap = false;
    if (now - lastTap.current < DOUBLE_PRESS_DELAY) {
      isDoubleTap = true;
      if (!isLiked) toggleLike({ liked: true });

      // Das Herz ist reine Deko: mit "Bewegung reduzieren" entfällt es, das Like selbst bleibt
      if (reduceMotion) {
        lastTap.current = now;
        return isDoubleTap;
      }

      Animated.sequence([
        Animated.parallel([
          Animated.spring(heartScale, { toValue: 1, ...Spring.pop, useNativeDriver: Platform.OS !== "web" }),
          Animated.timing(heartOpacity, {
            toValue: 1,
            duration: Duration.instant,
            useNativeDriver: Platform.OS !== "web"
          })
        ]),
        Animated.delay(Duration.hold),
        Animated.timing(heartOpacity, { toValue: 0, duration: Duration.short, useNativeDriver: Platform.OS !== "web" }),
        Animated.timing(heartScale, { toValue: 0, duration: 0, useNativeDriver: Platform.OS !== "web" })
      ]).start();
    }
    lastTap.current = now;
    return isDoubleTap;
  }, [heartOpacity, heartScale, isLiked, reduceMotion, toggleLike]);

  return {
    isLikeError,
    heartScale,
    heartOpacity,
    handleLike,
    handleShare,
    handleDoubleTap
  };
};
