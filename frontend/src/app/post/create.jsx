import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Linking, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// expo-image statt Image aus react-native: nur expo-image lädt auf iOS Mediathek-URLs (ph://)
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
// Bisherige API, ab SDK 56 unter /legacy (Umstieg auf die neue API: eigenes Ticket)
import * as MediaLibrary from "expo-media-library/legacy";
import { useRouter } from "expo-router";

import { useJournal } from "@/api/runs/useRuns";
import { useTasks } from "@/api/tasks/useTasks";
import ScreenWrapper from "@/components/layout/ScreenWrapper";
import GalleryGrid from "@/components/post/GalleryGrid";
import PostActionBar from "@/components/post/PostActionBar";
import TaskPickerSheet from "@/components/post/TaskPickerSheet";
import AppButton from "@/components/ui/AppButton";
import AppIconButton from "@/components/ui/AppIconButton";
import AppText from "@/components/ui/AppText";
import { Radius } from "@/constants/Radius";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import useStore from "@/store/useStore";
import { buildTaskMenuSections, canContinueToDetails, getCreatePostLayout } from "@/utils/postHelpers";

const PAGE_SIZE = 60;

// Nur Fotos: ohne Angabe fragt expo-media-library auf Android 13+ auch nach Videos und Audio.
// Muss zu granularPermissions des Plugins in app.json passen.
const MEDIA_PERMISSIONS = ["photo"];

const toMedia = (asset) => ({ id: asset.id, uri: asset.uri, width: asset.width, height: asset.height, type: "image" });

// Screen 1 von „Post erstellen“: Bild aus der Galerie und Task wählen
export default function CreatePostScreen() {
  const router = useRouter();
  const MyTheme = useAppTheme();
  const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
  const { t } = useTranslation("post");
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const layout = useMemo(() => getCreatePostLayout({ width, height, insets }), [width, height, insets]);
  const isWeb = Platform.OS === "web";

  const postDraft = useStore((state) => state.postDraft);
  const setPostDraftMedia = useStore((state) => state.setPostDraftMedia);
  const setPostDraftTask = useStore((state) => state.setPostDraftTask);
  const clearPostDraft = useStore((state) => state.clearPostDraft);
  const { data: catalog } = useTasks();
  // Erledigte Durchläufe aus GET /runs?status=done (Form von mapDoneRun)
  const { entries: doneRuns } = useJournal();

  const [assets, setAssets] = useState([]);
  const [permission, setPermission] = useState("unknown"); // unknown | granted | denied
  // false: das System zeigt den Berechtigungsdialog nicht mehr, Zugriff nur noch über die Einstellungen
  const [canAskAgain, setCanAskAgain] = useState(true);
  const [isTaskMenuOpen, setIsTaskMenuOpen] = useState(false);
  // Sheet erst beim ersten Öffnen einhängen: BaseBottomSheet startet sonst mit einer Schließ-Animation,
  // deren Ende ein schnelles erstes Öffnen wieder ausblendet
  const [hasOpenedTaskMenu, setHasOpenedTaskMenu] = useState(false);
  const [isConfirmingDiscard, setIsConfirmingDiscard] = useState(false);
  const pageRef = useRef({ endCursor: undefined, hasNextPage: true, isLoading: false });

  const { recent, all } = useMemo(
    () => buildTaskMenuSections({ entries: doneRuns, catalog, repostRun: postDraft.repostRun }),
    [doneRuns, catalog, postDraft.repostRun]
  );
  const selectedTask = recent.find((task) => String(task.id) === String(postDraft.taskId)) ?? null;
  const canContinue = canContinueToDetails({ media: postDraft.media, taskId: selectedTask?.id ?? null });

  // Fotos seitenweise laden (neueste zuerst); beim ersten Laden das neueste vorauswählen
  const loadPage = useCallback(async () => {
    const page = pageRef.current;
    if (page.isLoading || !page.hasNextPage) return;
    page.isLoading = true;
    try {
      const result = await MediaLibrary.getAssetsAsync({
        first: PAGE_SIZE,
        after: page.endCursor,
        mediaType: MediaLibrary.MediaType.photo,
        sortBy: [[MediaLibrary.SortBy.creationTime, false]]
      });
      const isFirstPage = page.endCursor === undefined;
      page.endCursor = result.endCursor;
      page.hasNextPage = Boolean(result.hasNextPage);
      setAssets((current) => (isFirstPage ? result.assets : [...current, ...result.assets]));
      if (isFirstPage && result.assets.length > 0 && !useStore.getState().postDraft.media) {
        setPostDraftMedia(toMedia(result.assets[0]));
      }
    } catch (error) {
      console.error("Galerie laden fehlgeschlagen:", error);
    } finally {
      page.isLoading = false;
    }
  }, [setPostDraftMedia]);

  const requestAccess = useCallback(async () => {
    const result = await MediaLibrary.requestPermissionsAsync(false, MEDIA_PERMISSIONS);
    if (result?.granted) {
      setPermission("granted");
      await loadPage();
    } else {
      setPermission("denied");
      setCanAskAgain(result?.canAskAgain !== false);
    }
  }, [loadPage]);

  // Button im Hinweis: erneut fragen oder, wenn das System nicht mehr fragt, die Einstellungen öffnen
  const handleAllowAccess = useCallback(async () => {
    try {
      if (canAskAgain) {
        await requestAccess();
      } else {
        await Linking.openSettings();
      }
    } catch (error) {
      console.error("Galerie-Zugriff anfragen fehlgeschlagen:", error);
    }
  }, [canAskAgain, requestAccess]);

  useEffect(() => {
    if (isWeb) return;
    let isActive = true;
    (async () => {
      try {
        const current = await MediaLibrary.getPermissionsAsync(false, MEDIA_PERMISSIONS);
        if (!isActive) return;
        if (current?.granted) {
          setPermission("granted");
          await loadPage();
        } else {
          await requestAccess();
        }
      } catch (error) {
        console.error("Galerie-Berechtigung fehlgeschlagen:", error);
        if (isActive) setPermission("denied");
      }
    })();
    return () => {
      isActive = false;
    };
    // Nur beim Öffnen des Screens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Zugriff in den Einstellungen erlaubt: beim Zurückkehren in die App erneut prüfen und die Galerie laden
  useEffect(() => {
    if (isWeb || permission !== "denied") return undefined;
    let previousState = AppState.currentState;
    const subscription = AppState.addEventListener("change", async (nextState) => {
      const isReturning = previousState !== "active" && nextState === "active";
      previousState = nextState;
      if (!isReturning) return;
      try {
        const current = await MediaLibrary.getPermissionsAsync(false, MEDIA_PERMISSIONS);
        if (!current?.granted) {
          setCanAskAgain(current?.canAskAgain !== false);
          return;
        }
        setPermission("granted");
        await loadPage();
      } catch (error) {
        console.error("Galerie-Berechtigung prüfen fehlgeschlagen:", error);
      }
    });
    return () => subscription.remove();
  }, [isWeb, loadPage, permission]);

  // Web und ohne Galerie-Zugriff: System-Dateidialog (braucht keine Fotoberechtigung)
  const pickWithSystemPicker = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.8,
        // iOS: HEIC-Fotos als JPEG liefern; das Backend nimmt nur JPG, PNG und WebP an
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible
      });
      if (result?.canceled || !result?.assets?.[0]) return;
      const asset = result.assets[0];
      // mimeType und fileSize braucht der Upload (Content-Type, Größenlimit)
      setPostDraftMedia({
        uri: asset.uri,
        width: asset.width,
        height: asset.height,
        mimeType: asset.mimeType,
        fileSize: asset.fileSize,
        type: "image"
      });
    } catch (error) {
      console.error("Bild auswählen fehlgeschlagen:", error);
    }
  }, [setPostDraftMedia]);

  const handleSelectAsset = useCallback((asset) => setPostDraftMedia(toMedia(asset)), [setPostDraftMedia]);

  const handleContinue = useCallback(() => {
    if (!canContinue) return;
    setIsTaskMenuOpen(false);
    router.push("/post/details");
  }, [canContinue, router]);

  const handleBrowseCatalog = useCallback(() => {
    setIsTaskMenuOpen(false);
    router.push("/tasks");
  }, [router]);

  const discard = useCallback(() => {
    setIsConfirmingDiscard(false);
    clearPostDraft();
    router.back();
  }, [clearPostDraft, router]);

  // Nur das X verwirft den Entwurf. Wer per Geste oder Android-Zurück geht (z. B. zum Katalog),
  // findet beim nächsten Öffnen Bild und Task wieder (gewollt, Review PR #15).
  // Bei gewähltem Task nachfragen, sonst direkt schließen
  const handleClose = useCallback(() => {
    if (postDraft.taskId !== null && postDraft.taskId !== undefined) {
      setIsConfirmingDiscard(true);
      return;
    }
    discard();
  }, [discard, postDraft.taskId]);

  return (
    <ScreenWrapper variant="immersive" scrollable={false} style={styles.wrapper}>
      <View style={[styles.preview, { height: layout.previewHeight + insets.top }]}>
        {postDraft.media?.uri ? (
          <Image source={{ uri: postDraft.media.uri }} style={styles.previewImage} contentFit="cover" />
        ) : (
          <View style={styles.previewEmpty}>
            <AppText style={styles.muted}>{t("No image selected")}</AppText>
          </View>
        )}
        <View style={[styles.topBar, { paddingTop: insets.top + Spacing.sm }]}>
          <View style={[styles.topTitle, { top: insets.top + Spacing.sm }]} pointerEvents="none">
            <AppText bold>{t("New post")}</AppText>
          </View>
          <AppIconButton icon="close" accessibilityLabel={t("Close")} onPress={handleClose} withBackground />
        </View>
      </View>

      <View style={styles.gallery}>
        <View style={[styles.galleryHeader, { height: layout.galleryHeaderHeight }]}>
          <AppText bold>{t("Gallery")}</AppText>
        </View>

        {isWeb ? (
          <View style={styles.centered}>
            <AppButton title={t("Choose image")} variant="outline" onPress={pickWithSystemPicker} />
          </View>
        ) : permission === "denied" ? (
          <View style={styles.centered}>
            <AppText style={styles.muted}>
              {canAskAgain
                ? t("Allow access to your photos to choose an image.")
                : t("Photo access is turned off. Allow it in your settings or choose a single image.")}
            </AppText>
            <AppButton
              title={canAskAgain ? t("Allow access") : t("Open settings")}
              variant="outline"
              onPress={handleAllowAccess}
            />
            <AppButton title={t("Choose image")} variant="ghost" onPress={pickWithSystemPicker} />
          </View>
        ) : (
          <GalleryGrid
            assets={assets}
            selectedUri={postDraft.media?.uri}
            onSelect={handleSelectAsset}
            onEndReached={loadPage}
            tileSize={layout.tileSize}
            gap={layout.galleryGap}
            columns={layout.galleryColumns}
            contentPaddingBottom={layout.galleryBottomPadding}
          />
        )}
      </View>

      {!isTaskMenuOpen && (
        <PostActionBar
          taskTitle={selectedTask?.title}
          taskIcon={selectedTask?.icon}
          canContinue={canContinue}
          onPressTask={() => {
            setHasOpenedTaskMenu(true);
            setIsTaskMenuOpen(true);
          }}
          onContinue={handleContinue}
          floating
          style={[styles.actionBar, { bottom: layout.actionBarOffset }]}
        />
      )}

      {hasOpenedTaskMenu && (
        <TaskPickerSheet
          isVisible={isTaskMenuOpen}
          onClose={() => setIsTaskMenuOpen(false)}
          recent={recent}
          all={all}
          selectedTaskId={postDraft.taskId}
          onSelectTask={setPostDraftTask}
          canContinue={canContinue}
          onContinue={handleContinue}
          onBrowseCatalog={handleBrowseCatalog}
        />
      )}

      {isConfirmingDiscard && (
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmBox} accessibilityViewIsModal>
            <AppText bold accessibilityLiveRegion="polite">
              {t("Discard post?")}
            </AppText>
            <View style={styles.confirmButtons}>
              <AppButton
                title={t("Keep editing")}
                variant="ghost"
                style={styles.confirmButton}
                onPress={() => setIsConfirmingDiscard(false)}
              />
              <AppButton title={t("Discard")} variant="outline" style={styles.confirmButton} onPress={discard} />
            </View>
          </View>
        </View>
      )}
    </ScreenWrapper>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    wrapper: {
      flex: 1,
      paddingTop: 0,
      paddingBottom: 0
    },
    preview: {
      width: "100%",
      backgroundColor: theme.surface
    },
    previewImage: {
      ...StyleSheet.absoluteFill
    },
    previewEmpty: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center"
    },
    topBar: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: Spacing.md
    },
    // Titel über die ganze Breite zentriert, unabhängig von der Breite des Schließen-Buttons
    topTitle: {
      position: "absolute",
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: "center",
      justifyContent: "center"
    },
    gallery: {
      flex: 1
    },
    galleryHeader: {
      justifyContent: "center",
      paddingHorizontal: Spacing.md
    },
    centered: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: Spacing.md,
      padding: Spacing.lg
    },
    muted: {
      color: theme.textMuted,
      textAlign: "center"
    },
    actionBar: {
      position: "absolute",
      left: Spacing.md,
      right: Spacing.md
    },
    confirmOverlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: theme.scrim,
      justifyContent: "center",
      padding: Spacing.lg
    },
    confirmBox: {
      backgroundColor: theme.background,
      borderRadius: Radius.lg,
      padding: Spacing.lg,
      gap: Spacing.md
    },
    confirmButtons: {
      flexDirection: "row",
      gap: Spacing.sm
    },
    confirmButton: {
      flex: 1
    }
  });
