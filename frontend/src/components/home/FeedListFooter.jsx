import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import FormError from "@/components/auth/FormError";
import AppButton from "@/components/ui/AppButton";
import AppLoadingSpinner from "@/components/ui/AppLoadingSpinner";
import { Spacing } from "@/constants/Spacing";

// Ende einer Post-Liste (Home, fremdes Profil): lädt die nächste Seite oder bietet sie nach einem Fehler erneut an
export default function FeedListFooter({ isFetchingNextPage, isNextPageError, onRetry }) {
  const { t } = useTranslation("home");

  return (
    <View style={styles.footer}>
      {isFetchingNextPage ? (
        <AppLoadingSpinner />
      ) : isNextPageError ? (
        <>
          <FormError message={t("More posts could not be loaded.")} />
          <AppButton size="sm" variant="outline" title={t("Try again")} onPress={onRetry} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    minHeight: Spacing.xl,
    alignItems: "center",
    gap: Spacing.sm,
    paddingVertical: Spacing.md
  }
});
