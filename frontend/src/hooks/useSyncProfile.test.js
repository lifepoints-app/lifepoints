import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { createStore } from "zustand/vanilla";

import { AVATAR_REFETCH_MS, profileKeys } from "@/api/profile/profileOptions";
import { useSyncProfile } from "@/hooks/useSyncProfile";
import { createProfileSlice } from "@/store/slices/createProfileSlice";
import useStore from "@/store/useStore";

let mockProfileData;
const mockUseMyProfile = jest.fn();

jest.mock("@/api/profile/useMyProfile", () => ({
  useMyProfile: (options) => {
    mockUseMyProfile(options);
    return { data: mockProfileData };
  }
}));

let queryClient;
const wrapper = ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
const renderSync = () => renderHook(() => useSyncProfile(), { wrapper });
// refetchInterval des GET /me-Beobachters für den aktuellen Stand der Query
const refetchIntervalFor = (data) => mockUseMyProfile.mock.lastCall[0].refetchInterval({ state: { data } });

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
    mockProfileData = undefined;
    queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  });

  afterEach(() => {
    jest.useRealTimers();
    queryClient.clear();
  });

  it("does nothing while /me has not loaded", async () => {
    await renderSync();

    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it("writes ID, name, username and bio from /me into the store", async () => {
    mockProfileData = { id: "user-1", name: "Tom", username: "tom_h", description: "Hi", avatar: null };

    await renderSync();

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
    mockProfileData = { name: "Tom", username: "tom_h", description: null, avatar: "https://cdn/a.png" };

    await renderSync();

    expect(mockUpdateProfile).toHaveBeenCalledWith({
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
    mockProfileData = { name: "Tom", username: "tom_h", description: "", avatar: null };

    await renderSync();

    expect(store.getState().profile).toMatchObject({ username: "tom_h", avatar: null });
  });

  it("refetches GET /me only while a new avatar is being processed", async () => {
    mockProfileData = { name: "Tom", username: "tom_h", avatar: "https://cdn/alt.webp" };
    await renderSync();
    expect(refetchIntervalFor(mockProfileData)).toBe(false);

    await act(async () => {
      queryClient.setQueryData(profileKeys.avatarUpload, {
        uri: "file://neu.jpg",
        previousAvatar: "https://cdn/alt.webp",
        startedAt: Date.now()
      });
    });

    await waitFor(() => expect(refetchIntervalFor(mockProfileData)).toBe(AVATAR_REFETCH_MS));
    // Neue URL vom Backend: fertig
    expect(refetchIntervalFor({ ...mockProfileData, avatar: "https://cdn/neu.webp" })).toBe(false);
  });

  it("drops the preview after the maximum processing time", async () => {
    jest.useFakeTimers();
    mockProfileData = { name: "Tom", username: "tom_h", avatar: null };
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
