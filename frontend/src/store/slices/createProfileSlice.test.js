import { createStore } from "zustand/vanilla";

import { createProfileSlice, getProfileResetState } from "./createProfileSlice";

describe("createProfileSlice", () => {
  let store;

  beforeEach(() => {
    jest.clearAllMocks();
    store = createStore((set, get) => ({
      ...createProfileSlice(set, get)
    }));
  });

  describe("Initialization & Basic Management", () => {
    // Deckt ab: LP, Level und XP liegen nicht im Store (einzige Quelle ist GET /me)
    it("keeps no local progress (LP, level, XP) in the store", () => {
      const state = store.getState();

      expect(state.profile).not.toHaveProperty("profileLp");
      expect(state.profile).not.toHaveProperty("profileXp");
      expect(state.profile).not.toHaveProperty("level");
      expect(state.addLp).toBeUndefined();
      expect(state.addExperience).toBeUndefined();
    });

    // Deckt ab: das Profil hält nur Stammdaten und friends, keine V1.1-Felder (Trophäen, Rahmen, Push)
    it("should initialise store with initial profile data", () => {
      const state = store.getState();

      expect(state.profile).toEqual({
        name: "New User",
        username: "newuser",
        description: "",
        avatar: null,
        friends: []
      });
      expect(state.showInstaTrackingModal).toBe(true);
    });

    it("should update specific profile data via updateProfile", () => {
      store.getState().updateProfile({ description: "Hallo", avatar: "https://cdn.test/a.webp", friends: ["user-2"] });

      store.getState().updateProfile({ name: "TestName", username: "test_user" });

      // Nur die übergebenen Felder ändern sich, alle anderen bleiben erhalten
      expect(store.getState().profile).toEqual({
        name: "TestName",
        username: "test_user",
        description: "Hallo",
        avatar: "https://cdn.test/a.webp",
        friends: ["user-2"]
      });
    });

    // Deckt ab: der Logout-Reset ersetzt das Profil komplett, auch Felder außerhalb des Startzustands
    // Ablauf: Profil mit Zusatzfeld, Level-Up-Modal offen, getProfileResetState, Startzustand
    it("replaces the whole profile on reset and closes the level-up modal", () => {
      const initialProfile = store.getState().profile;
      store.getState().updateProfile({ name: "ChangedName", friends: ["user-2"], extraField: "x" });
      store.getState().setShowLevelUpModal(true);

      const reset = getProfileResetState();

      expect(reset.profile).toEqual(initialProfile);
      expect(reset.showLevelUpModal).toBe(false);
    });
  });

  describe("Level-up modal", () => {
    it("should toggle the visibility of the level up modal via setShowLevelUpModal", () => {
      store.getState().setShowLevelUpModal(true);
      expect(store.getState().showLevelUpModal).toBe(true);

      store.getState().setShowLevelUpModal(false);
      expect(store.getState().showLevelUpModal).toBe(false);
    });
  });

  describe("Social", () => {
    it("should add a friend to the friends list and prevent duplicate entries", () => {
      store.getState().addFriend("user_123");
      expect(store.getState().profile.friends).toEqual(["user_123"]);

      store.getState().addFriend("user_123");
      expect(store.getState().profile.friends).toEqual(["user_123"]);
    });

    it("should remove a friend from the friends list", () => {
      store.getState().addFriend("user_1");
      store.getState().addFriend("user_2");

      store.getState().removeFriend("user_1");
      expect(store.getState().profile.friends).toEqual(["user_2"]);
    });
  });

  describe("Settings", () => {
    it("should disable the insta tracking modal via disableInstaTrackingModal", () => {
      store.getState().disableInstaTrackingModal();
      expect(store.getState().showInstaTrackingModal).toBe(false);
    });
  });
});
