import { CAPTION_MAX_LENGTH } from "@/utils/postHelpers";

// Entwurf für „Post erstellen“: verbindet Screen 1 (Bild und Task) mit Screen 2 (Beschreiben und teilen).
// Wird bewusst nicht gespeichert (fehlt in partialize), ein App-Neustart beginnt mit leerem Entwurf.
// repostRun: Durchlauf eines abgelehnten Posts („Neu posten“, Form von mapDoneRun), sonst null
const EMPTY_DRAFT = { media: null, taskId: null, caption: "", repostRun: null };

const cutCaption = (caption) => (caption ?? "").slice(0, CAPTION_MAX_LENGTH);

// Beim Abmelden verwerfen (getAccountResetState): der Entwurf gehört zum Konto
export const getPostDraftResetState = () => ({ postDraft: EMPTY_DRAFT });

export const createPostDraftSlice = (set) => ({
  postDraft: EMPTY_DRAFT,
  setPostDraftMedia: (media) => set((state) => ({ postDraft: { ...state.postDraft, media } })),
  setPostDraftTask: (taskId) => set((state) => ({ postDraft: { ...state.postDraft, taskId } })),
  setPostDraftCaption: (caption) =>
    set((state) => ({ postDraft: { ...state.postDraft, caption: cutCaption(caption) } })),
  // „Neu posten“: neuer Entwurf mit Task, Durchlauf und Text des gelöschten Posts
  startRepostDraft: (run, caption) =>
    set({ postDraft: { ...EMPTY_DRAFT, taskId: run.taskId, caption: cutCaption(caption), repostRun: run } }),
  clearPostDraft: () => set({ postDraft: EMPTY_DRAFT })
});
