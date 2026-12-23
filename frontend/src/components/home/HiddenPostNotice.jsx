import React, { memo, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { router } from "expo-router";

import { useDeletePost } from "@/api/posts/usePosts";
import FormError from "@/components/auth/FormError";
import AppButton from "@/components/ui/AppButton";
import AppText from "@/components/ui/AppText";
import { Radius } from "@/constants/Radius";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import useStore from "@/store/useStore";
import { addOpacity } from "@/utils/colorHelpers";
import { isWithinPostWindow } from "@/utils/postHelpers";

// Hinweis am eigenen Post, den die Prüfung abgelehnt hat (status "hidden"). Der Post belegt den Durchlauf, bis er
// gelöscht ist; darum löscht ihn auch „Neu posten“, bevor „Post erstellen“ mit Task und Text aufgeht.
// Der Grund (kaputtes Bild, falsches Format, Moderation) steht nicht im PostDto, darum ein neutraler Text.
const HiddenPostNotice = memo((props) => {
  const { postId, taskId, taskRunId, taskTitle, taskIcon, taskPoints, taskCompletedAt, caption, now } = props;
  const MyTheme = useAppTheme();
  const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
  const { t } = useTranslation("home");
  const { mutateAsync: deletePost } = useDeletePost();
  const startRepostDraft = useStore((state) => state.startRepostDraft);

  const [isConfirming, setIsConfirming] = useState(false);
  const [pendingAction, setPendingAction] = useState(null); // null | "repost" | "delete"
  const [error, setError] = useState(null);

  const canRepost = isWithinPostWindow(taskCompletedAt, now);

  // true, wenn der Post weg ist. Danach verschwindet er aus dem Feed und mit ihm dieser Hinweis.
  const removePost = useCallback(
    async (action) => {
      setError(null);
      setPendingAction(action);
      try {
        await deletePost(postId);
        return true;
      } catch (err) {
        console.error("Post konnte nicht gelöscht werden:", err?.code || err?.message);
        setError(t("The post could not be deleted. Please try again."));
        setPendingAction(null);
        return false;
      }
    },
    [deletePost, postId, t]
  );

  const handleRepost = useCallback(async () => {
    // `now` ist der Stand beim letzten Fokus: vor dem Löschen prüfen, ob die 24 h inzwischen um sind
    if (!isWithinPostWindow(taskCompletedAt)) {
      setError(t("This task was completed more than 24 hours ago and can no longer be posted."));
      return;
    }
    if (!(await removePost("repost"))) return;
    // Genau der freigegebene Durchlauf: ein neuerer desselben Tasks kann schon gepostet sein
    startRepostDraft(
      { taskId, runId: taskRunId, title: taskTitle, icon: taskIcon, points: taskPoints, time: taskCompletedAt },
      caption
    );
    router.push("/post/create");
  }, [caption, removePost, startRepostDraft, t, taskCompletedAt, taskIcon, taskId, taskPoints, taskRunId, taskTitle]);

  if (isConfirming) {
    return (
      <View style={[styles.container, styles.confirmBox]}>
        <AppText bold accessibilityLiveRegion="polite">
          {t("Delete this post?")}
        </AppText>
        <FormError message={error} />
        <View style={styles.buttons}>
          <AppButton
            title={t("Cancel")}
            variant="ghost"
            size="sm"
            style={styles.button}
            disabled={pendingAction !== null}
            onPress={() => {
              setIsConfirming(false);
              setError(null);
            }}
          />
          <AppButton
            title={t("Delete")}
            variant="danger"
            size="sm"
            style={styles.button}
            loading={pendingAction === "delete"}
            onPress={() => removePost("delete")}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <AppText type="caption" style={styles.hint}>
        {canRepost
          ? t("Your post could not be published. Only you can see it. Try again with a different image or caption.")
          : t("Your post could not be published. Only you can see it.")}
      </AppText>
      <FormError message={error} />
      <View style={styles.buttons}>
        <AppButton
          title={t("Delete post")}
          variant="danger"
          size="sm"
          style={styles.button}
          disabled={pendingAction !== null}
          onPress={() => {
            setError(null);
            setIsConfirming(true);
          }}
        />
        {canRepost && (
          <AppButton
            title={t("Post again")}
            variant="outline"
            size="sm"
            style={styles.button}
            loading={pendingAction === "repost"}
            onPress={handleRepost}
          />
        )}
      </View>
    </View>
  );
});
HiddenPostNotice.displayName = "HiddenPostNotice";

const getStyles = (theme) =>
  StyleSheet.create({
    container: {
      marginHorizontal: Spacing.md,
      marginTop: Spacing.sm,
      gap: Spacing.sm
    },
    confirmBox: {
      borderWidth: 1,
      borderColor: addOpacity(theme.error, 0.6),
      borderRadius: Radius.md,
      padding: Spacing.md
    },
    hint: {
      color: theme.textMuted
    },
    buttons: {
      flexDirection: "row",
      gap: Spacing.sm
    },
    button: {
      flex: 1
    }
  });

export default HiddenPostNotice;
