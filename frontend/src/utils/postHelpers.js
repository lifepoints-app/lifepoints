// Logik für „Post erstellen“ (Screen 1: Bild und Task, Screen 2: Beschreiben und teilen)

// Wie CreatePostBody.caption im Backend
export const CAPTION_MAX_LENGTH = 500;

// Posten ist nur mit einem eigenen, in den letzten 24 Stunden erledigten Task möglich
export const POST_TASK_WINDOW_MS = 24 * 60 * 60 * 1000;

export const isWithinPostWindow = (completedAt, now = Date.now()) => {
  if (!completedAt) return false;
  const age = now - new Date(completedAt).getTime();
  return age >= 0 && age <= POST_TASK_WINDOW_MS;
};

// Maße aus dem Ticket (Referenz iPhone 14); alles Weitere ergibt sich aus Bildschirm und Safe-Area
const PREVIEW_ASPECT = 5 / 4; // Höhe zu Breite (Feed-Format 4:5)
const PREVIEW_MAX_SHARE = 0.55;
const GALLERY_COLUMNS = 4;
const GALLERY_GAP = 2;
const GALLERY_HEADER_HEIGHT = 36;
const ACTION_BAR_HEIGHT = 64;
const ACTION_BAR_OFFSET = 12;

// Zuletzt erledigte Tasks aus dem Journal (GET /runs?status=done, Form von mapDoneRun): ein Eintrag pro Task
// (neuester Durchlauf, dessen runId POST /posts braucht), neueste zuerst.
// repostRun („Neu posten“) geht für seinen Task vor: Der neueste Durchlauf kann schon gepostet sein, und der
// freigegebene kann auf einer noch nicht geladenen Journal-Seite liegen.
export const getRecentlyCompletedTasks = (entries, now = Date.now(), repostRun = null) => {
  const runs = isWithinPostWindow(repostRun?.time, now)
    ? [repostRun, ...(entries ?? []).filter((entry) => String(entry?.taskId) !== String(repostRun.taskId))]
    : (entries ?? []);
  const byTask = new Map();

  for (const entry of runs) {
    if (entry?.taskId === undefined || entry?.taskId === null) continue;
    if (!isWithinPostWindow(entry.time, now)) continue;
    const completedAt = new Date(entry.time).getTime();

    const key = String(entry.taskId);
    const known = byTask.get(key);
    if (known && new Date(known.completedAt).getTime() >= completedAt) continue;

    byTask.set(key, {
      id: entry.taskId,
      runId: entry.runId,
      title: entry.title,
      icon: entry.icon,
      points: entry.points,
      completedAt: entry.time
    });
  }

  return [...byTask.values()].sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
};

// Abschnitte des Task-Menüs: erledigte Tasks wählbar, der übrige Katalog ausgegraut
export const buildTaskMenuSections = ({ entries, catalog, now = Date.now(), repostRun = null }) => {
  const recent = getRecentlyCompletedTasks(entries, now, repostRun).map((task) => ({ ...task, disabled: false }));
  const recentIds = new Set(recent.map((task) => String(task.id)));

  const all = (catalog ?? [])
    .filter((task) => !recentIds.has(String(task.id)))
    .map((task) => ({ id: task.id, title: task.title, icon: task.icon, points: task.lp, disabled: true }));

  return { recent, all };
};

export const filterTasksByQuery = (tasks, query) => {
  const needle = (query ?? "").trim().toLocaleLowerCase();
  if (!needle) return tasks;
  return tasks.filter((task) => (task.title ?? "").toLocaleLowerCase().includes(needle));
};

// Beschriftung des Task-Chips auf Screen 2: das 24-h-Fenster reicht über Mitternacht, daher „heute“ oder „gestern“
export const getCompletedLabelKey = (completedAt, now = Date.now()) => {
  const completed = new Date(completedAt);
  const today = new Date(now);
  const isToday =
    completed.getFullYear() === today.getFullYear() &&
    completed.getMonth() === today.getMonth() &&
    completed.getDate() === today.getDate();
  return isToday ? "Completed today" : "Completed yesterday";
};

export const canContinueToDetails = ({ media, taskId } = {}) =>
  Boolean(media?.uri) && taskId !== undefined && taskId !== null;

// Layout von Screen 1: Vorschau 4:5 (höchstens 55 % der Höhe), 4 Galerie-Spalten, schwebende Leiste
export const getCreatePostLayout = ({ width, height, insets }) => ({
  previewHeight: Math.min(width * PREVIEW_ASPECT, height * PREVIEW_MAX_SHARE),
  tileSize: (width - (GALLERY_COLUMNS - 1) * GALLERY_GAP) / GALLERY_COLUMNS,
  galleryGap: GALLERY_GAP,
  galleryColumns: GALLERY_COLUMNS,
  galleryHeaderHeight: GALLERY_HEADER_HEIGHT,
  actionBarHeight: ACTION_BAR_HEIGHT,
  actionBarOffset: ACTION_BAR_OFFSET + (insets?.bottom ?? 0),
  galleryBottomPadding: ACTION_BAR_HEIGHT + ACTION_BAR_OFFSET + (insets?.bottom ?? 0)
});
