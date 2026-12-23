import React, { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { useLocalSearchParams, useRouter } from "expo-router";

import { useCompletionReward } from "@/api/runs/useCompletionReward";
import FormError from "@/components/auth/FormError";
import { Icon } from "@/components/icons/Icon";
import ScreenFooter from "@/components/layout/ScreenFooter";
import AnimatedLpReward from "@/components/ui/AnimatedLpReward";
import AppButton from "@/components/ui/AppButton";
import AppSkeleton from "@/components/ui/AppSkeleton";
import AppText from "@/components/ui/AppText";
import BaseBottomSheet from "@/components/ui/BaseBottomSheet";
import { Radius } from "@/constants/Radius";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import { addOpacity } from "@/utils/colorHelpers";

// Abgelehnter Abschluss (POST /runs bzw. /runs/:id/complete) → Text. Ohne Hinweis sähe der Nutzer
// „Aufgabe erledigt!“ ohne Punkte und wüsste nicht, warum. Limits: backend/src/modules/runs/rules.ts
const COMPLETION_ERRORS = {
  daily_task_limit_reached: "You have already completed this task 3 times today. It will count again tomorrow.",
  daily_limit_reached: "You have reached today's limit of 30 completed tasks. It will count again tomorrow."
};
const FALLBACK_COMPLETION_ERROR = "Your completion could not be saved. Please try again.";

export default function TaskCompletedScreen() {
  const router = useRouter();
  const MyTheme = useAppTheme();
  const { t } = useTranslation();

  const { title = t("Task Complete!"), completionRef, redirectUrl = "/(tabs)/tasks" } = useLocalSearchParams();
  // Gutgeschriebene LP aus der Antwort des Servers (inkl. Bonus beim ersten Abschluss), nicht die Basispunkte
  const reward = useCompletionReward(completionRef);
  const isRejected = reward?.status === "error";

  const [isSheetVisible, setIsSheetVisible] = useState(true);

  const handleCloseIntent = () => {
    setIsSheetVisible(false);
  };

  // Zurück dorthin, wo der Abschluss begann (Katalog, Today, Feed). Ohne Verlauf (Neuladen im Web, Deep-Link)
  // auf redirectUrl. Nur einmal: Das Sheet meldet sich mehrfach, wenn während des Schließens neu gerendert wird
  // (z. B. Belohnung trifft ein), und ein zweites back() verließe auch den Ausgangs-Screen.
  const hasLeft = useRef(false);
  const handleAnimationComplete = () => {
    if (hasLeft.current) return;
    hasLeft.current = true;
    if (router.canGoBack()) router.back();
    else router.replace(redirectUrl);
  };

  return (
    <BaseBottomSheet
      isVisible={isSheetVisible}
      onClose={handleCloseIntent}
      onAnimationComplete={handleAnimationComplete}
    >
      <View style={styles.container}>
        <View style={styles.content}>
          {/* Abgelehnt: kein grüner Haken und kein „Aufgabe erledigt!“, der Server hat nichts gutgeschrieben */}
          <View
            style={[
              styles.iconWrapper,
              { backgroundColor: addOpacity(isRejected ? MyTheme.error : MyTheme.success, 0.15) }
            ]}
          >
            <Icon
              name={isRejected ? "infoCircle" : "checkmark"}
              size={40}
              color={isRejected ? MyTheme.error : MyTheme.success}
            />
          </View>

          <AppText type="h1" style={styles.title}>
            {isRejected ? t("Not counted") : t("Task Complete!")}
          </AppText>

          <AppText type="title" style={styles.title}>
            {title}
          </AppText>
          {/* Server antwortet noch: Platzhalter. Fehler: keine Punkte, stattdessen der Grund. */}
          {reward?.status === "pending" && (
            <View testID="reward-skeleton" style={styles.rewardSkeleton}>
              <AppSkeleton width={96} height={35} />
            </View>
          )}
          {reward?.status === "success" && reward.lifepoints != null && <AnimatedLpReward points={reward.lifepoints} />}
          {isRejected && (
            <View style={styles.errorMessage}>
              <FormError message={t(COMPLETION_ERRORS[reward.errorCode] || FALLBACK_COMPLETION_ERROR)} />
            </View>
          )}
        </View>
        <ScreenFooter>
          <AppButton title={t("Continue")} onPress={handleCloseIntent} />
        </ScreenFooter>
      </View>
    </BaseBottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "space-between"
  },
  content: {
    alignItems: "center",
    justifyContent: "center",
    marginVertical: Spacing.md
  },
  iconWrapper: {
    width: 80,
    height: 80,
    borderRadius: Radius.full,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: Spacing.md
  },
  title: {
    textAlign: "center",
    marginBottom: Spacing.sm
  },
  rewardSkeleton: {
    alignItems: "center"
  },
  errorMessage: {
    alignItems: "center",
    paddingHorizontal: Spacing.md
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.full,
    borderWidth: 1
  }
  // footer: {
  //   width: "100%",
  //   marginTop: Spacing.md
  // },
  // button: {
  //   width: "100%"
  // }
});
