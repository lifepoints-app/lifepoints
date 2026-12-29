import React, { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";

import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";

import { getImageError } from "@/api/media/uploadImage";
import { useUpdateProfile } from "@/api/profile/useUpdateProfile";
import FormError from "@/components/auth/FormError";
import { Icon } from "@/components/icons/Icon";
import ScreenFooter from "@/components/layout/ScreenFooter";
import ScreenWrapper from "@/components/layout/ScreenWrapper";
import AvatarRejectedNotice from "@/components/profile/AvatarRejectedNotice";
import EditProfileSkeleton from "@/components/settings/edit-profile-skeleton";
import AppButton from "@/components/ui/AppButton";
import AppInput from "@/components/ui/AppInput";
import AppPressable from "@/components/ui/AppPressable";
import AppText from "@/components/ui/AppText";
import Avatar from "@/components/ui/Avatar";
import ScreenTitle from "@/components/ui/ScreenTitle";
import { Radius } from "@/constants/Radius";
import { Spacing } from "@/constants/Spacing";
import { useAppTheme } from "@/hooks/useAppTheme";
import { useProfileView } from "@/hooks/useProfileView";
import { addOpacity } from "@/utils/colorHelpers";
import { triggerHaptic } from "@/utils/haptics";

// Fehlercodes von PATCH /me → Übersetzungsschlüssel (Namespace settings)
const PROFILE_ERRORS = {
  username_taken: "This username is already taken.",
  invalid_username: "Username: 3–30 characters, letters, numbers, dot and underscore.",
  content_flagged: "Name or bio contains content that is not allowed.",
  // Profilbild: POST /media/uploads, Direkt-Upload (uploadImage) und PATCH /me mit avatarMediaId
  unsupported_image_type: "This image format is not supported. Please use JPG, PNG or WebP.",
  image_too_large: "The image is too large (max. 10 MB).",
  image_unreadable: "This image could not be read. Please choose a different one.",
  upload_failed: "The profile picture could not be uploaded. Please try again.",
  media_not_uploaded: "The profile picture could not be uploaded. Please try again.",
  media_not_found: "The profile picture could not be uploaded. Please try again.",
  media_already_used: "The profile picture could not be uploaded. Please try again."
};
// Diese Fehler gehören zum Benutzernamen und stehen direkt unter dem Feld, alle anderen über dem Speichern-Button
const USERNAME_ERRORS = new Set(["username_taken", "invalid_username"]);

export default function EditProfileScreen() {
  const MyTheme = useAppTheme();
  const styles = useMemo(() => getStyles(MyTheme), [MyTheme]);
  const router = useRouter();
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const { data: profileData, isLoading } = useProfileView();
  const { mutateAsync: updateProfile, isPending } = useUpdateProfile();

  const initialData = useMemo(
    () => ({
      name: profileData?.name || "",
      username: profileData?.username || "",
      description: profileData?.description || ""
    }),
    [profileData]
  );

  // Nur die Felder, die die Person angefasst hat. Alle anderen Werte kommen immer aktuell aus profileData:
  // So bleibt getippter Text stehen, wenn GET /me nachlädt (z. B. nach einem neuen Profilbild).
  const [edits, setEdits] = useState({});
  const formData = useMemo(() => ({ ...initialData, ...edits }), [initialData, edits]);
  // Neu gewähltes Bild aus dem ImagePicker ({ uri, mimeType, fileSize }); wird erst beim Speichern hochgeladen
  const [avatarImage, setAvatarImage] = useState(null);
  // { field: "username" | null, message }
  const [saveError, setSaveError] = useState(null);
  const [avatarError, setAvatarError] = useState(null);

  const hasChanges = useMemo(
    () => avatarImage !== null || Object.keys(edits).some((field) => edits[field] !== initialData[field]),
    [avatarImage, edits, initialData]
  );

  // Eingabe ändert sich: alte Fehlermeldung zum Speichern passt nicht mehr
  const updateField = useCallback((field, value) => {
    setSaveError(null);
    setEdits((prev) => ({ ...prev, [field]: value }));
  }, []);

  // Neues Profilbild hochladen, dann PATCH /me; den Store gleicht useSyncProfile mit der Antwort ab.
  // Fehler inline anzeigen (ein nativer Dialog erscheint im Web nicht), der Screen bleibt dabei offen.
  const handleSave = useCallback(async () => {
    triggerHaptic();
    setSaveError(null);
    try {
      await updateProfile({ ...formData, avatarImage });
      router.back();
    } catch (err) {
      const knownError = PROFILE_ERRORS[err?.code];
      // Bekannte Fehlercodes sind erwartete Eingabefehler, nur unbekannte Fehler loggen
      if (!knownError) console.error("Profil speichern fehlgeschlagen:", err);
      setSaveError({
        field: USERNAME_ERRORS.has(err?.code) ? "username" : null,
        message: t(knownError || "Profile could not be saved.")
      });
    }
  }, [avatarImage, formData, router, updateProfile, t]);

  const handleChangeAvatar = useCallback(async () => {
    setAvatarError(null);
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (status !== "granted") {
      setAvatarError(t("We need access to your photos to change your profile picture."));
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7
    });

    if (!result.canceled) {
      const { uri, mimeType, fileSize } = result.assets[0];
      // Typ und Größe gleich prüfen: ein ungeeignetes Bild wird gar nicht erst übernommen (das Backend prüft trotzdem)
      const imageError = getImageError({ uri, mimeType, fileSize });
      if (imageError) {
        setAvatarError(t(PROFILE_ERRORS[imageError]));
        return;
      }
      setSaveError(null);
      setAvatarImage({ uri, mimeType, fileSize });
    }
  }, [t]);

  // Das gewählte Bild lässt sich nicht anzeigen (beschädigte Datei): verwerfen, statt es hochzuladen
  const handleAvatarImageError = useCallback(() => {
    if (avatarImage === null) return;
    setAvatarImage(null);
    setAvatarError(t(PROFILE_ERRORS.image_unreadable));
  }, [avatarImage, t]);

  // Ohne eigenes Bild zeigt Avatar die Initiale des Displaynamens
  const avatarSource = useMemo(() => {
    const uri = avatarImage?.uri || profileData?.avatar;
    return uri ? { uri } : null;
  }, [avatarImage?.uri, profileData?.avatar]);
  const avatarName = formData.name || profileData?.name || profileData?.username;

  return (
    <ScreenWrapper variant="stack" scrollable={false}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <ScreenTitle title={t("Edit Profile")} />
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.avatarSection}>
            <AppPressable
              onPress={handleChangeAvatar}
              style={styles.avatarContainer}
              accessibilityRole="button"
              accessibilityLabel={tc("Change profile picture")}
            >
              <Avatar
                source={avatarSource}
                name={avatarName}
                size={"big"}
                style={styles.avatar}
                onImageError={handleAvatarImageError}
              />
              {/* Reine Deko im Stil des primären AppButton: das ganze Avatar-Feld ist der Button.
                  Ein eigener Button hier wäre im Web ein <button> im <button>. */}
              <View style={styles.editBadge}>
                <LinearGradient
                  colors={[addOpacity(MyTheme.accent, 1), addOpacity(MyTheme.accent, 0.75)]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.editBadgeFill}
                >
                  <Icon name="camera" size={18} color={MyTheme.textOnAccent} />
                </LinearGradient>
              </View>
            </AppPressable>
            <AppText type="caption" style={styles.avatarHint}>
              {!isLoading && t("Tap to change")}
            </AppText>
            <FormError message={avatarError} />
            <AvatarRejectedNotice hidden={avatarImage !== null} />
          </View>

          <View style={styles.formSection}>
            {isLoading ? (
              <EditProfileSkeleton styles={styles} />
            ) : (
              <>
                <AppInput
                  label={t("Name")}
                  placeholder={t("Your Name")}
                  value={formData.name}
                  onChangeText={(text) => updateField("name", text)}
                  icon="profile"
                />
                <View style={{ height: Spacing.md }} />
                <AppInput
                  label={t("Username")}
                  placeholder={t("Username")}
                  value={formData.username}
                  onChangeText={(text) => updateField("username", text)}
                  icon="at"
                  autoCapitalize="none"
                  error={saveError?.field === "username" ? saveError.message : undefined}
                />
                <View style={{ height: Spacing.md }} />
                <AppInput
                  label={t("About me")}
                  placeholder={t("MyDescription")}
                  value={formData.description}
                  onChangeText={(text) => updateField("description", text)}
                  multiline
                  numberOfLines={4}
                  style={{ textAlignVertical: "top" }}
                  showCharCount
                  maxLength={200}
                />
              </>
            )}
          </View>
        </ScrollView>

        <ScreenFooter breakOut style={styles.footer}>
          <FormError message={saveError?.field ? null : saveError?.message} />
          <AppButton
            title={isPending ? t("Saving...") : t("Save changes")}
            size={"lg"}
            onPress={handleSave}
            disabled={!hasChanges || isPending || isLoading}
          />
        </ScreenFooter>
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
}

const getStyles = (theme) =>
  StyleSheet.create({
    scrollContent: {
      paddingBottom: Spacing.xl
    },
    avatarSection: {
      alignItems: "center",
      paddingBottom: Spacing.xl
    },
    avatarContainer: {
      position: "relative"
    },
    avatar: {
      borderWidth: 1,
      borderColor: theme.surfaceRaised
    },
    editBadge: {
      position: "absolute",
      bottom: 0,
      right: 0,
      borderRadius: Radius.full,
      borderWidth: 3,
      borderColor: theme.background,
      overflow: "hidden"
    },
    editBadgeFill: {
      width: 32,
      height: 32,
      justifyContent: "center",
      alignItems: "center"
    },
    avatarHint: {
      marginTop: Spacing.sm,
      color: theme.textMuted
    },
    footer: {
      gap: Spacing.sm
    },
    formSection: {
      marginBottom: Spacing.xl
    },
    inputSkeleton: {
      marginBottom: Spacing.md
    }
  });
