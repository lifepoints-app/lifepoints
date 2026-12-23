import { createStore } from "zustand/vanilla";

import useStore from "@/store/useStore";

import { createPostDraftSlice } from "./createPostDraftSlice";

const EMPTY_DRAFT = { media: null, taskId: null, caption: "", repostRun: null };

// Technischer Hinweis im Ticket: Bild, Task und Beschreibung werden über einen kleinen Store-Slice zwischen Screen 1 und 2 übergeben.
describe("createPostDraftSlice", () => {
  let store;

  beforeEach(() => {
    store = createStore((set, get) => ({ ...createPostDraftSlice(set, get) }));
  });

  // Deckt ab: Ausgangszustand des Entwurfs.
  // Ablauf: Neuer Store → media null, taskId null, caption leer.
  it("starts with an empty draft", () => {
    expect(store.getState().postDraft).toEqual(EMPTY_DRAFT);
  });

  // Deckt ab: „←“ zurück zu Screen 1: Bild und Task bleiben gewählt.
  // Ablauf: Alle drei Felder setzen; danach Bild wechseln → Task und Beschreibung bleiben erhalten.
  it("keeps image, task and caption independently", () => {
    store.getState().setPostDraftMedia({ uri: "file://a.jpg", width: 1080, height: 1350 });
    store.getState().setPostDraftTask("t-1");
    store.getState().setPostDraftCaption("Heute 5 km gelaufen");

    expect(store.getState().postDraft).toEqual({
      media: { uri: "file://a.jpg", width: 1080, height: 1350 },
      taskId: "t-1",
      caption: "Heute 5 km gelaufen",
      repostRun: null
    });

    store.getState().setPostDraftMedia({ uri: "file://b.jpg" });
    expect(store.getState().postDraft.taskId).toBe("t-1");
    expect(store.getState().postDraft.caption).toBe("Heute 5 km gelaufen");
  });

  // Deckt ab: Beschreibung höchstens 500 Zeichen.
  // Ablauf: 520 Zeichen → auf 500 gekürzt; genau 500 bleiben unverändert.
  it("cuts the caption at 500 characters", () => {
    store.getState().setPostDraftCaption("a".repeat(520));
    expect(store.getState().postDraft.caption).toHaveLength(500);

    store.getState().setPostDraftCaption("b".repeat(500));
    expect(store.getState().postDraft.caption).toBe("b".repeat(500));
  });

  // Deckt ab: „Neu posten“ ersetzt einen alten Entwurf; clearPostDraft entfernt auch den Durchlauf.
  it("starts a repost draft with the run of the rejected post", () => {
    const run = { taskId: "t-1", runId: "r1", title: "Joggen", time: "2026-12-10T09:00:00.000Z" };
    store.getState().setPostDraftMedia({ uri: "file://alt.jpg" });
    store.getState().setPostDraftTask("t-9");

    store.getState().startRepostDraft(run, "a".repeat(520));

    expect(store.getState().postDraft).toEqual({
      media: null,
      taskId: "t-1",
      caption: "a".repeat(500),
      repostRun: run
    });

    store.getState().clearPostDraft();
    expect(store.getState().postDraft).toEqual(EMPTY_DRAFT);
  });

  // Deckt ab: Nach dem Posten bzw. Verwerfen ist der Entwurf leer.
  // Ablauf: Alles setzen, clearPostDraft → wieder Ausgangszustand.
  it("clears the whole draft", () => {
    store.getState().setPostDraftMedia({ uri: "file://a.jpg" });
    store.getState().setPostDraftTask("t-1");
    store.getState().setPostDraftCaption("Text");

    store.getState().clearPostDraft();

    expect(store.getState().postDraft).toEqual(EMPTY_DRAFT);
  });
});

describe("useStore post draft", () => {
  // Deckt ab: Entwurf ist im App-Store verfügbar, überlebt aber keinen App-Neustart.
  // Ablauf: postDraft existiert im echten Store und fehlt in den gespeicherten Daten (partialize).
  it("is part of the app store but not persisted", () => {
    expect(useStore.getState().postDraft).toEqual(EMPTY_DRAFT);

    const persisted = useStore.persist.getOptions().partialize(useStore.getState());
    expect(persisted).not.toHaveProperty("postDraft");
  });

  // Deckt ab: Der Entwurf gehört zum Konto und wird beim Abmelden verworfen.
  // Ablauf: Entwurf füllen, logout() aufrufen, Entwurf ist wieder leer.
  it("is cleared on logout", () => {
    useStore.getState().setPostDraftTask("t-1");
    useStore.getState().setPostDraftCaption("Hallo");

    useStore.getState().logout();

    expect(useStore.getState().postDraft).toEqual(EMPTY_DRAFT);
  });
});
