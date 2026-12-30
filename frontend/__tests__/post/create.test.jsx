import { AppState, Linking, Platform } from "react-native";

import { act, fireEvent, render, screen, userEvent, waitFor, within } from "@testing-library/react-native";
import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library/legacy";
import { router } from "expo-router";

import CreatePostScreen from "@/app/post/create";
import useStore from "@/store/useStore";

jest.mock("expo-media-library/legacy", () => ({
  MediaType: { photo: "photo" },
  SortBy: { creationTime: "creationTime" },
  requestPermissionsAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  getAssetsAsync: jest.fn()
}));

jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(() => Promise.resolve({ status: "granted", granted: true })),
  launchImageLibraryAsync: jest.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" }
}));

const mockCatalog = [
  { id: "t-1", title: "Joggen", icon: "fitnessCat", lp: 15 },
  { id: "t-2", title: "Müll sammeln", icon: "trash", lp: 40 },
  { id: "t-3", title: "Fahrrad statt Auto", icon: "bicycle", lp: 30 }
];
jest.mock("@/api/tasks/useTasks", () => ({
  useTasks: () => ({ data: mockCatalog, isLoading: false, isError: false })
}));

// Journal aus GET /runs?status=done (Form von mapDoneRun)
let mockJournal = [];
jest.mock("@/api/runs/useRuns", () => ({
  useJournal: () => ({ entries: mockJournal, isLoading: false })
}));

const EMPTY_DRAFT = { media: null, taskId: null, caption: "", repostRun: null };
const hoursAgo = (h) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();

const asset = (id) => ({ id, uri: `file://photos/${id}.jpg`, width: 1080, height: 1350, creationTime: 0 });
const PAGE_1 = { assets: [asset("p1"), asset("p2"), asset("p3")], endCursor: "c1", hasNextPage: true };
const PAGE_2 = { assets: [asset("p4")], endCursor: "c2", hasNextPage: false };

const grantAccess = () => {
  MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "granted", granted: true });
  MediaLibrary.requestPermissionsAsync.mockResolvedValue({ status: "granted", granted: true });
};

const openTaskMenu = async () => {
  await fireEvent.press(screen.getByRole("button", { name: "Select task" }));
  return screen.findByTestId("task-picker-header");
};

// Ticket Screen 1 „Bild und Task wählen“ (src/app/post/create.jsx). Galerie und Katalog sind gemockt, der Store ist echt.
describe("CreatePostScreen (Bild und Task wählen)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    MediaLibrary.getAssetsAsync.mockReset();
    MediaLibrary.getAssetsAsync.mockResolvedValueOnce(PAGE_1).mockResolvedValueOnce(PAGE_2);
    useStore.setState({ postDraft: EMPTY_DRAFT });
    mockJournal = [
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
        time: hoursAgo(30)
      }
    ];
  });

  // Platform.OS (Web-Test) und Spies nach jedem Test zurücksetzen
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Ticket „Galerie“: Fotos aus expo-media-library, neuestes zuerst, seitenweise, Berechtigung.
  describe("gallery", () => {
    // Deckt ab: „Beim Öffnen ist das neueste Foto vorausgewählt“ (Fotos neuestes zuerst).
    // Ablauf: Berechtigung erteilt → erstes Foto der ersten Seite landet im Entwurf und ist als gewählt markiert, das zweite nicht.
    it("loads photos and preselects the newest one", async () => {
      grantAccess();
      await render(<CreatePostScreen />);

      await waitFor(() => expect(useStore.getState().postDraft.media?.uri).toBe("file://photos/p1.jpg"));
      // Die Reihenfolge bestimmt die Mediathek: false = absteigend, also neuestes Foto zuerst
      expect(MediaLibrary.getAssetsAsync).toHaveBeenCalledWith(
        expect.objectContaining({ mediaType: "photo", sortBy: [["creationTime", false]] })
      );
      expect(screen.getByTestId("gallery-tile-p1")).toBeSelected();
      expect(screen.getByTestId("gallery-tile-p2")).not.toBeSelected();
    });

    // Deckt ab: Tippen auf ein Foto zeigt es in der Vorschau / wählt es.
    // Ablauf: Tippen auf p3 → Entwurf enthält p3 mit Maßen; p3 markiert, p1 nicht mehr.
    it("selects another photo when it is tapped", async () => {
      // Wie in der App dasselbe t bei jedem Rendern. Der globale Mock liefert jedes Mal ein neues, dadurch zeichnet die
      // Galerie immer neu und eine vergessene Abhängigkeit (Markierung wandert nicht mit) fiele nicht auf
      const translation = { t: (key) => key, i18n: {} };
      jest.spyOn(jest.requireMock("react-i18next"), "useTranslation").mockReturnValue(translation);
      grantAccess();
      await render(<CreatePostScreen />);
      await screen.findByTestId("gallery-tile-p3");

      // userEvent löst nur am nativen Element aus, fireEvent fände den Handler auch in den Props von AppPressable
      await userEvent.press(screen.getByTestId("gallery-tile-p3"));

      expect(useStore.getState().postDraft.media).toEqual(
        expect.objectContaining({ uri: "file://photos/p3.jpg", width: 1080, height: 1350 })
      );
      expect(screen.getByTestId("gallery-tile-p3")).toBeSelected();
      expect(screen.getByTestId("gallery-tile-p1")).not.toBeSelected();
    });

    // Deckt ab: „Fotos werden seitenweise nachgeladen.“
    // Ablauf: Ende der Liste erreicht → zweite Seite mit Cursor c1 geladen, p4 erscheint hinter den Fotos der ersten Seite.
    it("loads the next page when scrolled to the end", async () => {
      grantAccess();
      await render(<CreatePostScreen />);
      await screen.findByTestId("gallery-tile-p3");

      await act(async () => {
        fireEvent(screen.getByTestId("gallery-grid"), "onEndReached");
      });

      expect(await screen.findByTestId("gallery-tile-p4")).toBeTruthy();
      expect(screen.getAllByTestId(/^gallery-tile-/).map((tile) => tile.props.testID)).toEqual([
        "gallery-tile-p1",
        "gallery-tile-p2",
        "gallery-tile-p3",
        "gallery-tile-p4"
      ]);
      expect(MediaLibrary.getAssetsAsync).toHaveBeenLastCalledWith(expect.objectContaining({ after: "c1" }));
    });

    // Deckt ab: Zurück von Screen 2: gewähltes Bild bleibt (keine erneute Vorauswahl).
    // Ablauf: Entwurf hat schon p2 → nach dem Laden bleibt p2 gewählt.
    it("keeps an image the user already picked instead of preselecting the newest", async () => {
      grantAccess();
      useStore.setState({ postDraft: { ...EMPTY_DRAFT, media: { uri: "file://photos/p2.jpg" } } });
      await render(<CreatePostScreen />);
      await screen.findByTestId("gallery-tile-p2");

      expect(useStore.getState().postDraft.media.uri).toBe("file://photos/p2.jpg");
      expect(screen.getByTestId("gallery-tile-p2")).toBeSelected();
    });

    // Deckt ab: „Fehlt die Berechtigung, steht hier ein Hinweis mit Button ‚Zugriff erlauben‘.“
    // Ablauf: Berechtigung verweigert → Hinweis, keine Fotos geladen; nach „Allow access“ mit Erlaubnis erscheinen die Fotos.
    it("asks for access when the gallery permission is missing", async () => {
      MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: true });
      MediaLibrary.requestPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: true });
      await render(<CreatePostScreen />);

      // Erwartung: Hinweis statt Galerie, keine Fotos abgefragt
      expect(await screen.findByText("Allow access to your photos to choose an image.")).toBeTruthy();
      expect(MediaLibrary.getAssetsAsync).not.toHaveBeenCalled();

      // Aktion: User erlaubt den Zugriff → Galerie lädt
      MediaLibrary.requestPermissionsAsync.mockResolvedValue({ status: "granted", granted: true });
      await fireEvent.press(screen.getByRole("button", { name: "Allow access" }));

      expect(await screen.findByTestId("gallery-tile-p1")).toBeTruthy();
    });

    // Deckt ab: Review PR #15, Punkt 1: Fragt das System nicht mehr, führt der Button in die Einstellungen.
    // Ablauf: verweigert mit canAskAgain false → Hinweis + „Open settings“ öffnet die Einstellungen, kein neuer Dialog.
    it("opens the settings when the system no longer asks for photo access", async () => {
      MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: false });
      MediaLibrary.requestPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: false });
      const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
      await render(<CreatePostScreen />);

      expect(
        await screen.findByText("Photo access is turned off. Allow it in your settings or choose a single image.")
      ).toBeTruthy();
      MediaLibrary.requestPermissionsAsync.mockClear();

      await fireEvent.press(screen.getByRole("button", { name: "Open settings" }));

      await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
      expect(MediaLibrary.requestPermissionsAsync).not.toHaveBeenCalled();
      openSettings.mockRestore();
    });

    // Deckt ab: Review PR #15 (2. Review), Punkt 2: Android 13+ soll nur nach Fotos fragen, nicht nach Videos und Audio.
    it("requests photo access only", async () => {
      MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: true });
      MediaLibrary.requestPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: true });
      await render(<CreatePostScreen />);

      await waitFor(() => expect(MediaLibrary.requestPermissionsAsync).toHaveBeenCalled());
      expect(MediaLibrary.getPermissionsAsync).toHaveBeenCalledWith(false, ["photo"]);
      expect(MediaLibrary.requestPermissionsAsync).toHaveBeenCalledWith(false, ["photo"]);
    });

    // Deckt ab: Review PR #15 (2. Review), Punkt 4: Wer den Zugriff in den Einstellungen erlaubt und zurückkommt,
    // sieht die Galerie, ohne den Screen neu zu öffnen.
    // Ablauf: verweigert → App geht in den Hintergrund → Zugriff erlaubt → App wieder aktiv → Galerie lädt.
    it("loads the gallery when access was allowed in the settings meanwhile", async () => {
      MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: false });
      MediaLibrary.requestPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: false });
      await render(<CreatePostScreen />);
      await screen.findByText("Photo access is turned off. Allow it in your settings or choose a single image.");
      expect(MediaLibrary.getAssetsAsync).not.toHaveBeenCalled();

      MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "granted", granted: true });
      // AppState ist im React-Native-Jest-Setup ein Mock: zuletzt registrierten Listener holen
      const onChange = AppState.addEventListener.mock.calls.filter(([type]) => type === "change").at(-1)[1];
      await act(async () => {
        await onChange("background");
        await onChange("active");
      });

      expect(await screen.findByTestId("gallery-tile-p1")).toBeTruthy();
    });

    // Deckt ab: Review PR #15, Punkt 1: Ohne Galerie-Zugriff bleibt der System-Dateidialog als Ausweg.
    // Ablauf: verweigert → „Choose image“ öffnet den Picker, Ergebnis landet im Entwurf.
    it("lets the user pick a single image without gallery access", async () => {
      MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: false });
      MediaLibrary.requestPermissionsAsync.mockResolvedValue({ status: "denied", granted: false, canAskAgain: false });
      ImagePicker.launchImageLibraryAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: "file://picked.jpg", width: 800, height: 1000 }]
      });
      await render(<CreatePostScreen />);

      await fireEvent.press(await screen.findByRole("button", { name: "Choose image" }));

      await waitFor(() => expect(useStore.getState().postDraft.media?.uri).toBe("file://picked.jpg"));
    });

    // Deckt ab: Entscheidung: Im Web gibt es keine Mediathek, stattdessen „Bild auswählen“ über expo-image-picker.
    // Ablauf: Platform web → Button „Choose image“ öffnet den Picker, Ergebnis landet im Entwurf, Mediathek wird nicht abgefragt.
    it("uses the system picker on the web, where there is no photo library", async () => {
      jest.replaceProperty(Platform, "OS", "web");
      // Mit Zugriff würde die Galerie ohne die Web-Sperre laden (wie in „loads photos and preselects the newest one“)
      grantAccess();
      ImagePicker.launchImageLibraryAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: "blob:web-image", width: 800, height: 1000, mimeType: "image/png", fileSize: 1234 }]
      });
      await render(<CreatePostScreen />);

      await fireEvent.press(screen.getByRole("button", { name: "Choose image" }));

      await waitFor(() => expect(useStore.getState().postDraft.media?.uri).toBe("blob:web-image"));
      expect(MediaLibrary.getAssetsAsync).not.toHaveBeenCalled();
      // Upload braucht Typ und Größe; iOS soll HEIC als JPEG liefern
      expect(useStore.getState().postDraft.media).toEqual(
        expect.objectContaining({ mimeType: "image/png", fileSize: 1234 })
      );
      expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
        expect.objectContaining({ preferredAssetRepresentationMode: "compatible" })
      );
    });
  });

  // Ticket „Aktionsleiste“ und „Task-Menü“ im Zusammenspiel.
  describe("task and continue", () => {
    // Deckt ab: „→“ deaktiviert, solange der Task fehlt.
    // Ablauf: Bild vorausgewählt, kein Task → „Continue“ deaktiviert.
    it("keeps the arrow disabled until a task is chosen", async () => {
      grantAccess();
      await render(<CreatePostScreen />);
      await waitFor(() => expect(useStore.getState().postDraft.media).not.toBeNull());

      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    });

    // Deckt ab: Kompletter Weg: Menü öffnen, erledigten Task wählen, aus dem Sheet weiter zu Screen 2.
    // Ablauf: Menü öffnen, „Joggen“ wählen → Entwurf hat t-1; „Continue“ im Sheet-Kopf aktiv und führt zu /post/details;
    // das Menü schließt sich (es läge sonst als Modal über Screen 2).
    it("chooses a completed task in the menu and continues to the description", async () => {
      grantAccess();
      await render(<CreatePostScreen />);
      await waitFor(() => expect(useStore.getState().postDraft.media).not.toBeNull());

      // Aktion: Menü öffnen und einen erledigten Task wählen (userEvent löst nur an nativen Elementen aus)
      const user = userEvent.setup();
      await user.press(screen.getByRole("button", { name: "Select task" }));
      await waitFor(() => expect(screen.queryByTestId("task-picker-header")).toBeTruthy());
      const header = screen.getByTestId("task-picker-header");
      await user.press(screen.getByRole("button", { name: "Joggen" }));

      // Erwartung: Task im Entwurf, Pfeil im Sheet-Kopf aktiv
      expect(useStore.getState().postDraft.taskId).toBe("t-1");
      const arrow = within(header).getByRole("button", { name: "Continue" });
      expect(arrow).toBeEnabled();

      // Aktion + Erwartung: weiter zu Screen 2
      await user.press(arrow);
      expect(router.push).toHaveBeenCalledWith("/post/details");
      await waitFor(() => expect(screen.queryByTestId("task-picker-header")).toBeNull());
    });

    // Deckt ab: „Neu posten“: der Task ist gewählt, auch wenn das geladene Journal ihn nicht enthält.
    it("keeps the task of a rejected post selected when the journal does not contain it", async () => {
      grantAccess();
      mockJournal = [];
      const repostRun = { taskId: "t-3", runId: "r0", title: "Fahrrad statt Auto", points: 30, time: hoursAgo(5) };
      useStore.setState({ postDraft: { ...EMPTY_DRAFT, taskId: "t-3", repostRun } });
      await render(<CreatePostScreen />);
      await waitFor(() => expect(useStore.getState().postDraft.media).not.toBeNull());

      expect(screen.getByText("Fahrrad statt Auto")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });

    // Deckt ab: Nur in 24 h erledigte Tasks sind wählbar.
    // Ablauf: „Müll sammeln“ (30 h alt) und „Fahrrad statt Auto“ (nie erledigt) sind deaktiviert; Tippen setzt keinen Task.
    it("shows tasks that were not completed in the last 24 h only as disabled", async () => {
      grantAccess();
      await render(<CreatePostScreen />);
      await openTaskMenu();

      // t-2 liegt 30 h zurück, t-3 wurde nie erledigt
      for (const title of ["Müll sammeln", "Fahrrad statt Auto"]) {
        const row = screen.getByRole("button", { name: title });
        expect(row).toBeDisabled();
        await fireEvent.press(row);
      }
      expect(useStore.getState().postDraft.taskId).toBeNull();
    });

    // Deckt ab: Leerer Zustand mit Link zum Katalog.
    // Ablauf: Leeres Journal → „Go to catalog“ navigiert zu /tasks; das Menü schließt sich (es läge sonst als Modal
    // über dem Katalog).
    it("leads to the catalog when nothing was completed", async () => {
      grantAccess();
      mockJournal = [];
      await render(<CreatePostScreen />);
      await openTaskMenu();

      await fireEvent.press(screen.getByRole("button", { name: "Go to catalog" }));

      expect(router.push.mock.calls).toEqual([["/tasks"]]);
      await waitFor(() => expect(screen.queryByTestId("task-picker-header")).toBeNull());
    });

    // Deckt ab: Edge-Case: leere Galerie, Task schon gewählt.
    // Ablauf: Keine Fotos → „Continue“ bleibt deaktiviert.
    it("does not continue without an image", async () => {
      MediaLibrary.getPermissionsAsync.mockResolvedValue({ status: "granted", granted: true });
      MediaLibrary.getAssetsAsync.mockReset();
      MediaLibrary.getAssetsAsync.mockResolvedValue({ assets: [], endCursor: null, hasNextPage: false });
      useStore.setState({ postDraft: { ...EMPTY_DRAFT, taskId: "t-1" } });
      await render(<CreatePostScreen />);

      await waitFor(() => expect(MediaLibrary.getAssetsAsync).toHaveBeenCalled());
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    });
  });

  // Ticket Topbar: „X“ zum Abbrechen, bei vorhandener Auswahl nachfragen (Entscheidung: Auswahl = gewählter Task).
  describe("cancel", () => {
    // Deckt ab: Abbrechen ohne Auswahl: keine Rückfrage.
    // Ablauf: Nur vorausgewähltes Bild → „Close“ schließt sofort, Entwurf ist leer.
    it("closes right away and clears the draft when no task was chosen", async () => {
      grantAccess();
      await render(<CreatePostScreen />);
      await waitFor(() => expect(useStore.getState().postDraft.media).not.toBeNull());

      await fireEvent.press(screen.getByRole("button", { name: "Close" }));

      expect(router.back).toHaveBeenCalledTimes(1);
      expect(useStore.getState().postDraft).toEqual(EMPTY_DRAFT);
    });

    // Deckt ab: Abbrechen mit Auswahl: Rückfrage, weiter bearbeiten oder verwerfen.
    // Ablauf: Task gewählt → „Close“ zeigt Rückfrage; „Keep editing“ behält alles; erneut „Close“ + „Discard“ schließt und leert den Entwurf.
    it("asks before discarding a post with a chosen task", async () => {
      grantAccess();
      useStore.setState({ postDraft: { ...EMPTY_DRAFT, taskId: "t-1" } });
      await render(<CreatePostScreen />);
      await waitFor(() => expect(useStore.getState().postDraft.media).not.toBeNull());

      // Aktion: Schließen → Rückfrage statt sofortigem Schließen
      await fireEvent.press(screen.getByRole("button", { name: "Close" }));
      expect(screen.getByText("Discard post?")).toBeTruthy();
      expect(router.back).not.toHaveBeenCalled();

      // Aktion: weiter bearbeiten → Rückfrage weg, Auswahl bleibt
      await fireEvent.press(screen.getByRole("button", { name: "Keep editing" }));
      expect(screen.queryByText("Discard post?")).toBeNull();
      expect(useStore.getState().postDraft.taskId).toBe("t-1");

      // Aktion: erneut schließen und verwerfen → Screen zu, Entwurf leer
      await fireEvent.press(screen.getByRole("button", { name: "Close" }));
      await fireEvent.press(screen.getByRole("button", { name: "Discard" }));
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(useStore.getState().postDraft).toEqual(EMPTY_DRAFT);
    });
  });
});
