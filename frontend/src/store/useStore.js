import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { createPostDraftSlice, getPostDraftResetState } from "./slices/createPostDraftSlice";
import { createProfileSlice, getProfileResetState } from "./slices/createProfileSlice";
import { createUISlice } from "./slices/createUISlice";

const logger = (config) => (set, get, api) =>
  config(
    (args, replace, actionName) => {
      const prevState = get();
      set(args, replace);
      const nextState = get();

      const isTestEnvironment = process.env.NODE_ENV === "test" || typeof jest !== "undefined";

      if (__DEV__ && !isTestEnvironment) {
        let label = actionName;

        if (!label) {
          const changedKeys = Object.keys(nextState).filter((key) => prevState[key] !== nextState[key]);
          label = changedKeys.length > 0 ? `UPDATE: ${changedKeys.join(", ")}` : "STATE_UPDATE";
        }

        console.groupCollapsed(`🚀 Zustand ➔ [${label}] Changes:`, args);
        console.log("✅ Aktueller Zustand:", nextState);
        console.groupEnd();
      }
    },
    get,
    api
  );

// Gespeichertes Profilbild beim Laden älterer Stände: nur eine http(s)-URL vom Backend bleibt, sonst null
export const toBackendAvatar = (avatar) => (typeof avatar === "string" && /^https?:\/\//i.test(avatar) ? avatar : null);

// Startzustand aller Kontodaten, damit ein anderes Konto am selben Gerät leer startet.
// Geräteeinstellung bleibt erhalten: Insta-Track-Modal.
// Ohne Login-Status, damit der Reset auch ohne Abmelden nutzbar ist (z. B. beim Login eines anderen Kontos).
export const getAccountResetState = () => ({
  trackError: null,
  ...getProfileResetState(),
  ...getPostDraftResetState()
});

const useStore = create(
  logger(
    persist(
      (set, get, api) => ({
        ...createUISlice(set, get, api),
        ...createProfileSlice(set, get, api),
        // Entwurf „Post erstellen“: absichtlich nicht in partialize (nicht gespeichert)
        ...createPostDraftSlice(set, get, api),

        // Abmelden und alle Kontodaten verwerfen in einem einzigen set: kein Zwischenstand
        // (eingeloggt ohne Daten) wird gerendert oder gespeichert. Aufruf nur über clearLocalSession().
        logout: () => set({ ...getAccountResetState(), isAuthenticated: false, needsOnboarding: false })
      }),
      {
        name: "lifepoints-storage",
        storage: createJSONStorage(() => AsyncStorage),
        // Version 1: Journal, laufende Tasks, Quests und eigene Posts liegen auf dem Server, nicht mehr im Store.
        // Version 2: Onboarding-Status pro Gerät (hasCompletedOnboarding) ersetzt durch needsOnboarding am Konto.
        // Version 3: Profilbild nur noch als URL vom Backend; lokal gewählte Bilder (file://, blob:, data:) fallen weg.
        // Version 4: Profil ohne Trophäen, Customizables (Rahmen), Push-Felder und ungenutzte Onboarding-/Liga-Felder.
        // Version 5: Folgen liegt auf dem Server; die lokale Liste friends fällt weg.
        // Gespeicherte Stände älterer App-Versionen verlieren diese Felder beim Laden.
        version: 5,
        migrate: (persistedState) => {
          const {
            hasCompletedOnboarding,
            activities,
            activeTaskIds,
            completedTaskIds,
            trackedTasks,
            questProgress,
            questPeriods,
            myPosts,
            ...rest
          } = persistedState || {};
          if (!rest.profile) return rest;
          const {
            eventStats,
            unlockedTrophies,
            justUnlockedTrophies,
            popupQueue,
            activeFrame,
            unlockedCustomizables,
            justUnlockedCustomizables,
            surveyAnswers,
            leagueIndex,
            rankIndex,
            hasSeenNotificationPrompt,
            pushToken,
            friends,
            ...profile
          } = rest.profile;
          return { ...rest, profile: { ...profile, avatar: toBackendAvatar(profile.avatar) } };
        },
        // Bei einem Fehler meldet zustand die Hydration nie als fertig; ohne dieses Flag bliebe die App
        // auf dem Splash-Screen hängen. Die App startet dann mit den Standardwerten.
        onRehydrateStorage: () => (_state, error) => {
          if (error) {
            console.error("Gespeicherter Zustand konnte nicht geladen werden:", error);
            useStore.setState({ hydrationFailed: true });
          }
        },
        partialize: (state) => ({
          profile: state.profile,
          needsOnboarding: state.needsOnboarding,
          isAuthenticated: state.isAuthenticated,
          showInstaTrackingModal: state.showInstaTrackingModal
        })
      }
    )
  )
);

export default useStore;
