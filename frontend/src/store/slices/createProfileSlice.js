const initialUserState = {
  name: "New User",
  username: "newuser",
  description: "",
  // Nur eine URL vom Backend (GET /me) oder null, nie ein lokaler Dateipfad
  avatar: null
  // LP, Level und XP stehen nicht im Store: einzige Quelle ist GET /me (progress).
  // Wem ich folge, steht nur auf dem Server (src/api/users).
};

// Profil komplett auf den Startzustand (auch Felder, die nicht in initialUserState stehen)
export const getProfileResetState = () => ({
  profile: initialUserState,
  showLevelUpModal: false
});

export const createProfileSlice = (set) => ({
  profile: initialUserState,

  showInstaTrackingModal: true,

  showLevelUpModal: false,
  setShowLevelUpModal: (visible) => set({ showLevelUpModal: visible }),

  updateProfile: (newData) =>
    set((state) => ({
      profile: { ...state.profile, ...newData }
    })),

  disableInstaTrackingModal: () => set({ showInstaTrackingModal: false })
});
