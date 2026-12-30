import { fireEvent, render, screen, userEvent, waitFor, within } from "@testing-library/react-native";
import { ImageManipulator } from "expo-image-manipulator";
import * as MediaLibrary from "expo-media-library/legacy";
import { router } from "expo-router";

import PostDetailsScreen from "@/app/post/details";
import { Radius } from "@/constants/Radius";
import { useKeyboardVisible } from "@/hooks/useKeyboardVisible";
import useStore from "@/store/useStore";

jest.mock("@/hooks/useKeyboardVisible", () => ({ useKeyboardVisible: jest.fn(() => false) }));

jest.mock("expo-media-library/legacy", () => ({ getAssetInfoAsync: jest.fn() }));

// Galerie-Fotos werden vor dem Upload als JPEG neu gespeichert (resolvePostImage, Ticket 259)
const mockManipulatorContext = {
  renderAsync: jest.fn(() =>
    Promise.resolve({
      saveAsync: jest.fn(() => Promise.resolve({ uri: "file:///cache/IMG_0001.jpg", width: 1536, height: 2048 })),
      release: jest.fn()
    })
  ),
  release: jest.fn()
};
jest.mock("expo-image-manipulator", () => ({
  ImageManipulator: { manipulate: jest.fn(() => mockManipulatorContext) },
  SaveFormat: { JPEG: "jpeg" }
}));

// POST /media/uploads + POST /posts (useCreatePost); Screen nutzt mutateAsync
const mockCreatePost = jest.fn();
jest.mock("@/api/posts/usePosts", () => ({
  useCreatePost: () => ({ mutateAsync: mockCreatePost })
}));

// Journal aus GET /runs?status=done (Form von mapDoneRun)
let mockJournal = [];
let mockJournalLoading = false;
jest.mock("@/api/runs/useRuns", () => ({
  useJournal: () => ({ entries: mockJournal, isLoading: mockJournalLoading })
}));

const EMPTY_DRAFT = { media: null, taskId: null, caption: "", repostRun: null };
const hoursAgo = (h) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();

// Bild aus dem System-Dateidialog (ohne Galerie-id)
const DRAFT = {
  media: { uri: "file://photos/p1.jpg", width: 1080, height: 1350, mimeType: "image/jpeg", fileSize: 2048 },
  taskId: "t-2",
  caption: ""
};
const JOURNAL = [
  {
    id: "r1",
    runId: "r1",
    taskId: "t-1",
    title: "Joggen",
    points: 15,
    type: "earn",
    icon: "fitnessCat",
    time: hoursAgo(1)
  },
  {
    id: "r2",
    runId: "r2",
    taskId: "t-2",
    title: "Müll sammeln",
    points: 40,
    type: "earn",
    icon: "trash",
    time: hoursAgo(3)
  }
];

// Ticket Screen 2 „Beschreiben und teilen“ (src/app/post/details.jsx). Jeder Post ist öffentlich und geht an POST /posts.
describe("PostDetailsScreen (Beschreiben und teilen)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreatePost.mockReset();
    mockCreatePost.mockResolvedValue({ id: "post-1" });
    useKeyboardVisible.mockReturnValue(false);
    mockJournal = JOURNAL;
    mockJournalLoading = false;
    useStore.setState({
      postDraft: DRAFT,
      profile: { ...useStore.getState().profile, username: "mira.lp", name: "Mira" }
    });
  });

  // Deckt ab: Bildkarte mit Task-Chip (Titel, +LP) und Beschreibungskarte mit Benutzername.
  // Ablauf: Entwurf mit t-2 → Bild, „Müll sammeln“, „+40 LP“ und „mira.lp“ sichtbar, der andere Task nicht.
  it("shows the image with a chip for the chosen task", async () => {
    await render(<PostDetailsScreen />);

    // Das Foto aus dem Entwurf, nicht nur eine leere Bildkarte
    expect(screen.getByTestId("post-image")).toHaveProp("source", [{ uri: DRAFT.media.uri }]);
    expect(screen.getByText("Müll sammeln")).toBeTruthy();
    expect(screen.getByText("+40 LP")).toBeTruthy();
    expect(screen.queryByText("Joggen")).toBeNull();
    expect(screen.getByText("mira.lp")).toBeTruthy();
  });

  // Deckt ab: Zähler „x / 500“, höchstens 500 Zeichen.
  // Ablauf: Start „0 / 500“; „Hallo“ tippen → „5 / 500“, Text im Entwurf, Eingabefeld mit maxLength 500.
  it("counts the caption characters up to 500", async () => {
    await render(<PostDetailsScreen />);
    expect(screen.getByText("0 / 500")).toBeTruthy();

    await fireEvent.changeText(screen.getByPlaceholderText("Write a caption..."), "Hallo");

    expect(screen.getByText("5 / 500")).toBeTruthy();
    expect(useStore.getState().postDraft.caption).toBe("Hallo");
    expect(screen.getByPlaceholderText("Write a caption...")).toHaveProp("maxLength", 500);
  });

  // Deckt ab: Zurück und wieder vor: Beschreibung bleibt.
  // Ablauf: Entwurf mit Text → Feld zeigt ihn, Zähler „8 / 500“.
  it("keeps a caption that was already written", async () => {
    useStore.setState({ postDraft: { ...DRAFT, caption: "Schon da" } });
    await render(<PostDetailsScreen />);

    expect(screen.getByDisplayValue("Schon da")).toBeTruthy();
    expect(screen.getByText("8 / 500")).toBeTruthy();
  });

  // Deckt ab: „Teilen“ lädt das Bild hoch und postet mit dem Durchlauf des Tasks; danach zurück zum Feed (/home).
  // Ablauf: Beschreibung mit Leerzeichen → createPost mit Bild, runId r2 und Beschreibung; Entwurf leer; Stack geschlossen und /home.
  it("shares the post with the run of the chosen task and goes back to the feed", async () => {
    useStore.setState({ postDraft: { ...DRAFT, caption: "  5 kg Müll gesammelt  " } });
    await render(<PostDetailsScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Share" }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/home"));
    expect(mockCreatePost).toHaveBeenCalledTimes(1);
    expect(mockCreatePost).toHaveBeenCalledWith({
      image: DRAFT.media,
      taskRunId: "r2",
      caption: "  5 kg Müll gesammelt  "
    });
    expect(useStore.getState().postDraft).toEqual(EMPTY_DRAFT);
    expect(router.dismissAll).toHaveBeenCalled();
    expect(MediaLibrary.getAssetInfoAsync).not.toHaveBeenCalled();
  });

  // Deckt ab: „Neu posten“: derselbe Task wurde später noch einmal erledigt (und evtl. schon gepostet).
  // Ablauf: Journal enthält nur r1 (neuer), Entwurf den freigegebenen Durchlauf r0 → gepostet wird r0.
  it("reposts with the run of the rejected post, not with a newer run of the task", async () => {
    const repostRun = {
      taskId: "t-1",
      runId: "r0",
      title: "Joggen",
      icon: "fitnessCat",
      points: 15,
      time: hoursAgo(5)
    };
    useStore.setState({ postDraft: { ...DRAFT, taskId: "t-1", repostRun } });
    await render(<PostDetailsScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Share" }));

    await waitFor(() => expect(mockCreatePost).toHaveBeenCalled());
    expect(mockCreatePost.mock.calls[0][0].taskRunId).toBe("r0");
  });

  // Deckt ab: Galerie-Fotos (iOS: ph://-URI ohne Endung, oft HEIC) werden vor dem Upload in die lokale Datei
  // aufgelöst und als JPEG neu gespeichert (Ticket 259).
  // Ablauf: Entwurf mit Galerie-id → getAssetInfoAsync("p1"), lokale Datei umwandeln, Upload mit der JPEG-Datei.
  it("uploads a gallery photo converted to JPEG", async () => {
    MediaLibrary.getAssetInfoAsync.mockResolvedValue({ localUri: "file:///var/mobile/IMG_0001.HEIC" });
    useStore.setState({
      postDraft: { ...DRAFT, media: { id: "p1", uri: "ph://p1", width: 3024, height: 4032, mimeType: "image/heic" } }
    });
    await render(<PostDetailsScreen />);

    // userEvent löst nur am nativen Element aus, fireEvent fände den Handler auch in den Props von AppButton
    await userEvent.press(screen.getByRole("button", { name: "Share" }));

    await waitFor(() => expect(mockCreatePost).toHaveBeenCalled());
    expect(MediaLibrary.getAssetInfoAsync).toHaveBeenCalledWith("p1");
    // Umgewandelt wird die lokale Datei, nicht die ph://-URI
    expect(ImageManipulator.manipulate).toHaveBeenCalledWith("file:///var/mobile/IMG_0001.HEIC", expect.any(Object));
    expect(mockCreatePost.mock.calls[0][0].image).toEqual(
      expect.objectContaining({ id: "p1", uri: "file:///cache/IMG_0001.jpg", mimeType: "image/jpeg" })
    );
  });

  // Deckt ab: Beschreibung ist optional.
  // Ablauf: Ohne Text „Share“ → createPost mit leerer Beschreibung.
  it("allows posting without a caption", async () => {
    await render(<PostDetailsScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Share" }));

    await waitFor(() => expect(mockCreatePost).toHaveBeenCalled());
    expect(mockCreatePost.mock.calls[0][0].caption).toBe("");
  });

  // Deckt ab: Fehler vom Server werden per Code übersetzt; Entwurf bleibt, kein Wechsel zum Feed, erneut teilbar.
  // Ablauf: createPost wirft run_already_posted → Text sichtbar, Entwurf unverändert, Button wieder aktiv.
  it.each([
    ["run_already_posted", "You have already posted this task."],
    ["unsupported_image_type", "This image format is not supported. Please use JPG, PNG or WebP."],
    ["something_else", "Your post could not be published. Please try again."]
  ])("shows the error for %s and keeps the draft", async (code, message) => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    // Wie apiRequest: Der Code steht in err.code, err.message ist ein anderer Text
    mockCreatePost.mockRejectedValue(Object.assign(new Error(`API error: 422 (${code})`), { status: 422, code }));
    await render(<PostDetailsScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Share" }));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(useStore.getState().postDraft).toEqual(DRAFT);
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Share" })).not.toBeDisabled();
    console.error.mockRestore();
  });

  // Deckt ab: Topbar „←“: zurück zu Screen 1, Bild und Task bleiben gewählt.
  // Ablauf: „Back“ → router.back, Entwurf unverändert, kein Post.
  it("goes back to the image selection and keeps image, task and caption", async () => {
    useStore.setState({ postDraft: { ...DRAFT, caption: "Entwurf" } });
    await render(<PostDetailsScreen />);

    await fireEvent.press(screen.getByRole("button", { name: "Back" }));

    expect(router.back).toHaveBeenCalledTimes(1);
    expect(useStore.getState().postDraft).toEqual({ ...DRAFT, caption: "Entwurf" });
    expect(mockCreatePost).not.toHaveBeenCalled();
  });

  // Deckt ab: Tastatur offen: Bild schrumpft zur kleinen Vorschau, die Buttons bleiben sichtbar.
  // Ablauf: useKeyboardVisible true → kompaktes Bild statt großem, „Share“ bleibt da.
  it("shrinks the image next to the text while the keyboard is open and keeps the share button", async () => {
    useKeyboardVisible.mockReturnValue(true);
    await render(<PostDetailsScreen />);

    // Kleines Vorschaubild des gewählten Fotos: 64 × 64 pt
    const image = screen.getByTestId("post-image-compact");
    expect(image).toHaveStyle({ width: 64, height: 64, borderRadius: Radius.sm });
    expect(image).toHaveProp("source", [{ uri: DRAFT.media.uri }]);
    expect(screen.queryByTestId("post-image")).toBeNull();
    expect(within(screen.getByRole("button", { name: "Share" })).getByText("Share")).toBeTruthy();
  });

  // Deckt ab: Edge-Case: Screen 2 ohne vollständigen Entwurf (z. B. Deep Link, App-Neustart).
  // Ablauf: Ohne Bild bzw. ohne Task → zurück zu /post/create, keine Buttons.
  it.each([
    ["without an image", { ...DRAFT, media: null }],
    ["without a task", { ...DRAFT, taskId: null }]
  ])("sends the user back to the selection when opened %s", async (_, draft) => {
    useStore.setState({ postDraft: draft });
    await render(<PostDetailsScreen />);

    expect(router.replace).toHaveBeenCalledWith("/post/create");
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });

  // Deckt ab: Edge-Case: Journal lädt noch (z. B. nach Neustart des Caches) → nicht vorschnell zurückschicken.
  // Ablauf: isLoading true, keine Einträge → kein Redirect.
  it("waits for the journal before sending the user back", async () => {
    mockJournal = [];
    mockJournalLoading = true;
    await render(<PostDetailsScreen />);

    expect(router.replace).not.toHaveBeenCalled();
  });

  // Deckt ab: Edge-Case: Task ist beim Schreiben älter als 24 h geworden (Backend würde ablehnen).
  // Ablauf: Erledigung 25 h alt → zurück zu /post/create, kein Post.
  it("does not post a task that is no longer within the last 24 h", async () => {
    mockJournal = [{ ...JOURNAL[1], time: hoursAgo(25) }];
    await render(<PostDetailsScreen />);

    expect(router.replace).toHaveBeenCalledWith("/post/create");
    expect(mockCreatePost).not.toHaveBeenCalled();
  });
});
