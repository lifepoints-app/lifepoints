import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { createStore } from "zustand/vanilla";

import { profileKeys } from "@/api/profile/profileOptions";
import { useSyncProfile } from "@/hooks/useSyncProfile";
import { createProfileSlice } from "@/store/slices/createProfileSlice";
import useStore from "@/store/useStore";
import { advanceInSteps } from "@/test/advanceInSteps";

// Echtes useMyProfile, nur die Anfrage ist gemockt: So zählt, wie oft GET /me wirklich geladen wird
const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({ apiRequest: (...args) => mockApiRequest(...args) }));

// Auszug aus der Antwort von GET /me (MeDto): nur die Felder, die hier zählen
const me = {
  id: "user-1",
  name: "Tom",
  username: "tom_h",
  bio: "Hi",
  image: null,
  avatarStatus: null,
  progress: { lifepoints: 120, totalEarnedLifepoints: 150, level: 3, currentXp: 40, nextLevelXp: 100, streak: 2 }
};

let queryClient;
const wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
const renderSync = () => renderHook(() => useSyncProfile(), { wrapper });

const mockUpdateProfile = jest.fn();

jest.mock("@/store/useStore", () => {
  const { create } = require("zustand");

  return {
    __esModule: true,
    default: create(() => ({
      updateProfile: (...args) => mockUpdateProfile(...args)
    }))
  };
});

describe("useSyncProfile", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateProfile.mockReset();
    mockApiRequest.mockReset();
    mockApiRequest.mockResolvedValue(me);
    queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  });

  afterEach(() => {
    jest.useRealTimers();
    queryClient.clear();
  });

  it("does nothing while /me has not loaded", async () => {
    mockApiRequest.mockReturnValue(new Promise(() => {}));

    await renderSync();

    expect(mockApiRequest).toHaveBeenCalledWith("/me");
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it("writes ID, name, username and bio from /me into the store", async () => {
    await renderSync();

    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled());
    expect(mockUpdateProfile).toHaveBeenCalledWith({
      id: "user-1",
      name: "Tom",
      username: "tom_h",
      description: "Hi",
      avatar: null
    });
    expect(useStore.getState().updateProfile).toBeDefined();
  });

  it("takes over the avatar from the backend", async () => {
    // bio ist laut MeDto immer ein String; null prüft nur die Absicherung im Hook (leerer Text statt null im Store)
    mockApiRequest.mockResolvedValue({ ...me, bio: null, image: "https://cdn/a.png" });

    await renderSync();

    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled());
    expect(mockUpdateProfile).toHaveBeenCalledWith({
      id: "user-1",
      name: "Tom",
      username: "tom_h",
      description: "",
      avatar: "https://cdn/a.png"
    });
  });

  it("overwrites an old avatar with null when the backend has none", async () => {
    // Echter Profil-Slice mit altem Bild: Es zählt, was danach im Store steht
    const store = createStore(createProfileSlice);
    store.getState().updateProfile({ avatar: "https://cdn/alt.webp" });
    mockUpdateProfile.mockImplementation(store.getState().updateProfile);

    await renderSync();

    await waitFor(() => expect(mockUpdateProfile).toHaveBeenCalled());
    expect(store.getState().profile).toMatchObject({ username: "tom_h", avatar: null });
  });

  it("refetches GET /me only while a new avatar is being processed", async () => {
    jest.useFakeTimers();
    mockApiRequest.mockResolvedValue({ ...me, image: "https://cdn/alt.webp" });
    await renderSync();
    // Ohne laufende Verarbeitung bleibt es beim ersten Laden
    await advanceInSteps(10 * 1000);
    expect(mockApiRequest.mock.calls).toEqual([["/me"]]);

    await act(async () => {
      queryClient.setQueryData(profileKeys.avatarUpload, {
        uri: "file://neu.jpg",
        previousAvatar: "https://cdn/alt.webp",
        startedAt: Date.now()
      });
    });

    // Alle 3 Sekunden, solange das alte Bild kommt (je 100 ms Spielraum)
    await advanceInSteps(2900);
    expect(mockApiRequest).toHaveBeenCalledTimes(1);
    await advanceInSteps(200);
    expect(mockApiRequest).toHaveBeenCalledTimes(2);

    // Neue URL vom Backend: noch dieses eine Laden, dann fertig
    mockApiRequest.mockResolvedValue({ ...me, image: "https://cdn/neu.webp" });
    await advanceInSteps(3000);
    expect(mockApiRequest).toHaveBeenCalledTimes(3);
    await advanceInSteps(10 * 1000);
    expect(mockApiRequest.mock.calls).toEqual([["/me"], ["/me"], ["/me"]]);
  });

  it("drops the preview after the maximum processing time", async () => {
    jest.useFakeTimers();
    queryClient.setQueryData(profileKeys.avatarUpload, {
      uri: "file://neu.jpg",
      previousAvatar: null,
      startedAt: Date.now()
    });

    await renderSync();
    // Höchstdauer: 2 Minuten. Eine Millisekunde vorher steht die Vorschau noch
    await act(async () => {
      jest.advanceTimersByTime(2 * 60 * 1000 - 1);
    });
    expect(queryClient.getQueryData(profileKeys.avatarUpload)).toMatchObject({ uri: "file://neu.jpg" });

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    expect(queryClient.getQueryData(profileKeys.avatarUpload)).toBeNull();
  });
});
