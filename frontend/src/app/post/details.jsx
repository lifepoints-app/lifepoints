import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// expo-image statt Image aus react-native: nur expo-image lädt auf iOS Mediathek-URLs (ph://)
import { Image } from "expo-image";
import { useRouter } from "expo-router";

import { useCreatePost } from "@/api/posts/usePosts";
import { useJournal } from "@/api/runs/useRuns";
import FormError from "@/components/auth/FormError";
import { Icon } from "@/components/icons/Icon";
import ScreenWrapper from "@/components/layout/ScreenWrapper";
import AppBadge from "@/components/ui/AppBadge";
import AppButton from "@/components/ui/AppButton";
import AppIconButton from "@/components/ui/AppIconButton";
import AppText from "@/components/ui/AppText";
import Avatar from "@/components/ui/Avatar";
import { Radius } from "@/constants/Radius";
import { Spacing } from "@/constants/Spacing";
import { Typography } from "@/constants/Typography";
import { useAppTheme } from "@/hooks/useAppTheme";
import { useKeyboardVisible } from "@/hooks/useKeyboardVisible";
import useStore from "@/store/useStore";
import { formatClockTime } from "@/utils/dateHelpers";
import { CAPTION_MAX_LENGTH, getCompletedLabelKey, getRecentlyCompletedTasks } from "@/utils/postHelpers";
import { resolvePostImage } from "@/utils/postImage";

const IMAGE_CARD_SHARE = 0.4;
const COMPACT_IMAGE_SIZE = 64;
const SHARE_BAR_HEIGHT = 64;
const SHARE_BAR_OFFSET = 12;

// Fehlercodes von POST /media/uploads, dem Direkt-Upload (uploadImage) und POST /posts → Text
const POST_ERRORS = {
  run_too_old: "This task was completed more than 24 hours ago. Choose a more recent one.",
  run_already_posted: "You have already posted this task.",
  run_not_found: "This task cannot be posted. Choose another one.",
  run_not_done: "This task cannot be posted. Choose another one.",
  unsupported_image_type: "This image format is not supported. Please use JPG, PNG or WebP.",
  image_too_large: "The image is too large (max. 10 MB).",
  upload_failed: "The image could not be uploaded. Please try again.",
  media_not_uploaded: "The image could not be uploaded. Please try again.",
  media_not_found: "The image could not be uploaded. Please try again.",
  media_already_used: "The image could not be uploaded. Please try again."
};

// Screen 2 von „Post erstellen“: Beschreibung schreiben und teilen. Jeder Post ist öffentlich (kein Schalter):
// Bild hochladen, dann POST /posts mit dem erledigten Durchlauf; der Post erscheint danach oben im Feed.
export default function PostDetailsScreen() {
  const router = useRouter();
  const MyTheme = useAppTheme();
  const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
  const { t } = useTranslation("post");
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const isKeyboardVisible = useKeyboardVisible();

  const postDraft = useStore((state) => state.postDraft);
  const profile = useStore((state) => state.profile);
  const setPostDraftCaption = useStore((state) => state.setPostDraftCaption);
  const clearPostDraft = useStore((state) => state.clearPostDraft);

  // Erledigte Durchläufe aus GET /runs?status=done
  const { entries: doneRuns, isLoading: isJournalLoading } = useJournal();
  const { mutateAsync: createPost } = useCreatePost();

  // true ab dem Tippen auf „Teilen“ bis zum Fehler; nach Erfolg bleibt es true (Entwurf leer, Screen schließt)
  const [isSharing, setIsSharing] = useState(false);
  const [error, setError] = useState(null);

  // Gewählter Task muss weiterhin in den letzten 24 h erledigt sein (runId für POST /posts)
  const task = useMemo(
    () =>
      getRecentlyCompletedTasks(doneRuns, undefined, postDraft.repostRun).find(
        (entry) => String(entry.id) === String(postDraft.taskId)
      ) ?? null,
    [doneRuns, postDraft.repostRun, postDraft.taskId]
  );
  const isDraftValid = Boolean(postDraft.media?.uri) && task !== null;

  useEffect(() => {
    // Direkt geöffnet (Deep Link, Neustart) oder Task inzwischen zu alt: zurück zur Auswahl
    if (!isDraftValid && !isSharing && !isJournalLoading) router.replace("/post/create");
  }, [isDraftValid, isJournalLoading, isSharing, router]);

  // Weiter nach dem Posten über das Promise (mutateAsync), nicht über mutate-Callbacks
  const handleShare = useCallback(async () => {
    if (isSharing || !task) return;
    setError(null);
    setIsSharing(true);
    try {
      const image = await resolvePostImage(postDraft.media);
      await createPost({ image, taskRunId: task.runId, caption: postDraft.caption });
      clearPostDraft();
      router.dismissAll();
      router.replace("/home");
    } catch (err) {
      console.error("Post konnte nicht erstellt werden:", err?.code || err?.message);
      setError(t(POST_ERRORS[err?.code] || "Your post could not be published. Please try again."));
      setIsSharing(false);
    }
  }, [clearPostDraft, createPost, isSharing, postDraft.caption, postDraft.media, router, t, task]);

  if (!isDraftValid) return null;

  const chip = (
    <View style={styles.chip}>
      <Icon name={task.icon || "tasks"} size={18} color={MyTheme.accent} />
      <View style={styles.chipText}>
        <AppText bold numberOfLines={1}>
          {task.title}
        </AppText>
        <AppText type="caption" style={styles.muted}>
          {`${t(getCompletedLabelKey(task.completedAt))}, ${formatClockTime(task.completedAt)}`}
        </AppText>
      </View>
      <AppBadge label={`+${task.points} LP`} variant="glass" style={styles.points} />
    </View>
  );

  return (
    <ScreenWrapper variant="plain" scrollable={false}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.topBar}>
          <View style={styles.topTitle} pointerEvents="none">
            <AppText bold>{t("New post")}</AppText>
          </View>
          <AppIconButton icon="back" accessibilityLabel={t("Back")} onPress={() => router.back()} />
        </View>

        {!isKeyboardVisible && (
          <View style={[styles.imageCard, { height: height * IMAGE_CARD_SHARE }]}>
            <Image testID="post-image" source={{ uri: postDraft.media.uri }} style={styles.image} contentFit="cover" />
            <View style={styles.chipOverlay}>{chip}</View>
          </View>
        )}

        <View style={[styles.captionCard, isKeyboardVisible && styles.captionCardCompact]}>
          <View style={styles.author}>
            <Avatar source={profile?.avatar || undefined} name={profile?.name || profile?.username} size="small" />
            <AppText bold>{profile?.username}</AppText>
          </View>
          <View style={styles.captionRow}>
            {isKeyboardVisible && (
              <Image
                testID="post-image-compact"
                source={{ uri: postDraft.media.uri }}
                style={styles.compactImage}
                contentFit="cover"
              />
            )}
            <TextInput
              value={postDraft.caption}
              onChangeText={setPostDraftCaption}
              placeholder={t("Write a caption...")}
              placeholderTextColor={MyTheme.textMuted}
              multiline
              maxLength={CAPTION_MAX_LENGTH}
              style={[styles.input, { color: MyTheme.text }]}
              accessibilityLabel={t("Caption")}
            />
          </View>
          <AppText type="caption" style={styles.counter}>
            {`${postDraft.caption.length} / ${CAPTION_MAX_LENGTH}`}
          </AppText>
          <FormError message={error} />
        </View>

        <AppButton
          title={t("Share")}
          icon={<Icon name="globe" size={20} color={isSharing ? MyTheme.textMuted : MyTheme.textOnAccent} />}
          variant="primary"
          size="lg"
          loading={isSharing}
          disabled={isSharing}
          onPress={handleShare}
          style={[styles.shareBar, { marginBottom: isKeyboardVisible ? Spacing.sm : SHARE_BAR_OFFSET + insets.bottom }]}
        />
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    flex: {
      flex: 1,
      gap: Spacing.md
    },
    topBar: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: Spacing.sm
    },
    // Titel über die ganze Breite zentriert, unabhängig von der Breite des Zurück-Buttons
    topTitle: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: "center",
      justifyContent: "center"
    },
    imageCard: {
      borderRadius: Radius.lg,
      overflow: "hidden",
      backgroundColor: theme.surface
    },
    image: {
      ...StyleSheet.absoluteFill
    },
    chipOverlay: {
      position: "absolute",
      left: Spacing.sm,
      right: Spacing.sm,
      bottom: Spacing.sm
    },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: Spacing.sm,
      padding: Spacing.sm,
      borderRadius: Radius.lg,
      backgroundColor: theme.background,
      borderWidth: 1,
      borderColor: theme.border
    },
    chipText: {
      flex: 1
    },
    points: {
      alignSelf: "center"
    },
    muted: {
      color: theme.textMuted
    },
    captionCard: {
      flex: 1,
      minHeight: 120,
      padding: Spacing.md,
      gap: Spacing.sm,
      borderRadius: Radius.lg,
      backgroundColor: theme.glass,
      borderWidth: 1,
      borderColor: theme.borderStrong
    },
    captionCardCompact: {
      minHeight: 0
    },
    author: {
      flexDirection: "row",
      alignItems: "center",
      gap: Spacing.sm
    },
    captionRow: {
      flex: 1,
      flexDirection: "row",
      gap: Spacing.sm
    },
    compactImage: {
      width: COMPACT_IMAGE_SIZE,
      height: COMPACT_IMAGE_SIZE,
      borderRadius: Radius.sm
    },
    input: {
      flex: 1,
      ...Typography.body,
      textAlignVertical: "top"
    },
    counter: {
      alignSelf: "flex-end",
      color: theme.textMuted
    },
    shareBar: {
      height: SHARE_BAR_HEIGHT
    }
  });
