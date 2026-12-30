import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { uploadImage } from "@/api/media/uploadImage";

import { profileKeys } from "./profileOptions";
import { useUpdateProfile } from "./useUpdateProfile";
import { postsKeys } from "../posts/postsOptions";
import { usersKeys } from "../users/usersOptions";

const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));
jest.mock("@/api/media/uploadImage", () => ({ uploadImage: jest.fn() }));

const progress = { lifepoints: 0, totalEarnedLifepoints: 0, level: 1, currentXp: 0, nextLevelXp: 1000, streak: 0 };
const meDto = (image) => ({
  id: "user-1",
  email: "anna@example.com",
  name: "Anna",
  username: "anna",
  image,
  bio: "Hallo",
  progress,
  counts: { followers: 0, following: 0, posts: 0, completedTasks: 0 }
});
const form = { name: " Anna ", username: "anna", description: "Hallo" };
const image = { uri: "file://bild.jpg", mimeType: "image/jpeg", fileSize: 1000 };

describe("useUpdateProfile", () => {
  let queryClient;
  let wrapper;

  beforeEach(() => {
    jest.clearAllMocks();
    // gcTime Infinity: keine Aufräum-Timer, die Jest nach den Tests offen halten
    queryClient = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity }, mutations: { gcTime: Infinity } }
    });
    wrapper = ({ children }) => React.createElement(QueryClientProvider, { client: queryClient }, children);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    queryClient.clear();
  });

  it("saves name, username and bio without an upload when the picture is unchanged", async () => {
    mockApiRequest.mockResolvedValueOnce(meDto(null));
    const { result } = await renderHook(() => useUpdateProfile(), { wrapper });

    await act(() => result.current.mutateAsync({ ...form, avatarImage: null }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(uploadImage).not.toHaveBeenCalled();
    expect(mockApiRequest).toHaveBeenCalledWith("/me", {
      method: "PATCH",
      body: JSON.stringify({ name: "Anna", username: "anna", bio: "Hallo" })
    });
    expect(queryClient.getQueryData(profileKeys.me)).toMatchObject({ username: "anna", avatar: null });
    expect(queryClient.getQueryData(profileKeys.avatarUpload)).toBeUndefined();
  });

  it("marks posts and the own public profile as outdated, they still show the old name", async () => {
    queryClient.setQueryData(postsKeys.feed, { pages: [], pageParams: [] });
    queryClient.setQueryData(usersKeys.profile("anna"), { id: "user-1" });
    mockApiRequest.mockResolvedValueOnce(meDto(null));
    const { result } = await renderHook(() => useUpdateProfile(), { wrapper });

    await act(() => result.current.mutateAsync({ ...form, avatarImage: null }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryClient.getQueryState(postsKeys.feed).isInvalidated).toBe(true);
    expect(queryClient.getQueryState(usersKeys.profile("anna")).isInvalidated).toBe(true);
  });

  // Deckt ab: genau ein Upload und ein PATCH mit allen Feldern; startedAt in Millisekunden, sonst gilt der Upload
  // sofort als zu alt und die Vorschau erscheint nie
  it("uploads a new picture first and sends its mediaId in the same PATCH", async () => {
    const now = Date.parse("2026-12-10T08:00:00.000Z");
    jest.spyOn(Date, "now").mockReturnValue(now);
    queryClient.setQueryData(profileKeys.me, { avatar: "https://cdn/alt.webp" });
    uploadImage.mockResolvedValueOnce("media-1");
    // Der worker ist noch nicht fertig: PATCH /me liefert noch das alte Bild
    mockApiRequest.mockResolvedValueOnce(meDto("https://cdn/alt.webp"));
    const { result } = await renderHook(() => useUpdateProfile(), { wrapper });

    await act(() => result.current.mutateAsync({ ...form, avatarImage: image }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(uploadImage.mock.calls).toEqual([[image, "avatar"]]);
    expect(mockApiRequest.mock.calls).toEqual([["/me", { method: "PATCH", body: expect.any(String) }]]);
    expect(JSON.parse(mockApiRequest.mock.calls[0][1].body)).toEqual({
      name: "Anna",
      username: "anna",
      bio: "Hallo",
      avatarMediaId: "media-1"
    });
    // Vorschau nur im Query-Cache, das Profil selbst behält die Backend-URL
    expect(queryClient.getQueryData(profileKeys.me).avatar).toBe("https://cdn/alt.webp");
    expect(queryClient.getQueryData(profileKeys.avatarUpload)).toEqual({
      uri: "file://bild.jpg",
      previousAvatar: "https://cdn/alt.webp",
      startedAt: now
    });
  });

  it("keeps a cached empty picture as the previous one even if PATCH already returns the new URL", async () => {
    queryClient.setQueryData(profileKeys.me, { avatar: null });
    uploadImage.mockResolvedValueOnce("media-1");
    // Der worker war schneller als die Antwort: PATCH /me liefert schon das neue Bild
    mockApiRequest.mockResolvedValueOnce(meDto("https://cdn/neu.webp"));
    const { result } = await renderHook(() => useUpdateProfile(), { wrapper });

    await act(() => result.current.mutateAsync({ ...form, avatarImage: image }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryClient.getQueryData(profileKeys.avatarUpload).previousAvatar).toBeNull();
  });

  it("uses the PATCH response as the previous picture when the profile was never loaded", async () => {
    uploadImage.mockResolvedValueOnce("media-1");
    mockApiRequest.mockResolvedValueOnce(meDto("https://cdn/alt.webp"));
    const { result } = await renderHook(() => useUpdateProfile(), { wrapper });

    await act(() => result.current.mutateAsync({ ...form, avatarImage: image }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryClient.getQueryData(profileKeys.avatarUpload).previousAvatar).toBe("https://cdn/alt.webp");
  });

  it("replaces a cached rejected status with the processing status of the new upload", async () => {
    queryClient.setQueryData(profileKeys.me, { avatar: "https://cdn/alt.webp", avatarStatus: "rejected" });
    uploadImage.mockResolvedValueOnce("media-2");
    mockApiRequest.mockResolvedValueOnce({ ...meDto("https://cdn/alt.webp"), avatarStatus: "processing" });
    const { result } = await renderHook(() => useUpdateProfile(), { wrapper });

    await act(() => result.current.mutateAsync({ ...form, avatarImage: image }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryClient.getQueryData(profileKeys.me).avatarStatus).toBe("processing");
    // Ab jetzt darf AvatarRejectedNotice bei einer Ablehnung erscheinen
    expect(queryClient.getQueryData(profileKeys.avatarAttempt)).toBe(true);
  });

  it("does not save the profile when the upload fails", async () => {
    uploadImage.mockRejectedValueOnce(Object.assign(new Error("upload_failed"), { code: "upload_failed" }));
    const { result } = await renderHook(() => useUpdateProfile(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync({ ...form, avatarImage: image })).rejects.toMatchObject({
        code: "upload_failed"
      });
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(mockApiRequest).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(profileKeys.avatarUpload)).toBeUndefined();
  });
});
