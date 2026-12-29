import {
  buildTaskMenuSections,
  canContinueToDetails,
  CAPTION_MAX_LENGTH,
  filterTasksByQuery,
  getCompletedLabelKey,
  getCreatePostLayout,
  getRecentlyCompletedTasks
} from "./postHelpers";

const NOW = new Date("2026-12-04T12:00:00.000Z").getTime();
const hoursAgo = (h) => new Date(NOW - h * 60 * 60 * 1000).toISOString();

// Journal-Eintrag wie mapDoneRun (GET /runs?status=done)
const activity = (taskId, title, h, extra = {}) => ({
  id: `run-${taskId}-${h}`,
  runId: `run-${taskId}-${h}`,
  taskId,
  title,
  points: 20,
  type: "earn",
  icon: "leaf",
  time: hoursAgo(h),
  ...extra
});

// Ticket „Task-Menü“: Welche Tasks darf man posten? Nur eigene, in den letzten 24 h erledigte (Backend: taskRunId).
describe("getRecentlyCompletedTasks", () => {
  // Deckt ab: „Zuletzt erledigt · 24 h“ steht oben, mit Zeitpunkt und verdienten LP.
  // Ablauf: Drei Activities (30 h, 5 h, 1 h alt) → nur die zwei jüngeren kommen zurück, neueste zuerst, mit allen Feldern.
  it("returns tasks completed in the last 24 h, newest first, with completion time and points", () => {
    const activities = [
      activity("t-old", "Gestern", 30),
      activity("t-2", "Müll sammeln", 5, { points: 40 }),
      activity("t-1", "Joggen", 1, { points: 15 })
    ];

    expect(getRecentlyCompletedTasks(activities, NOW)).toEqual([
      { id: "t-1", runId: "run-t-1-1", title: "Joggen", icon: "leaf", points: 15, completedAt: hoursAgo(1) },
      { id: "t-2", runId: "run-t-2-5", title: "Müll sammeln", icon: "leaf", points: 40, completedAt: hoursAgo(5) }
    ]);
  });

  // Deckt ab: Grenzwerte des 24-h-Fensters.
  // Ablauf: Genau 24 h alt ist drin, 24 h + 1 min ist raus, ein Zeitpunkt in der Zukunft (Uhrzeit verstellt) ist raus.
  it("includes the 24 h boundary and excludes anything older or in the future", () => {
    const activities = [
      activity("t-edge", "Genau 24 h", 24),
      activity("t-over", "24 h + 1 min", 24 + 1 / 60),
      activity("t-future", "Zukunft", -1)
    ];

    expect(getRecentlyCompletedTasks(activities, NOW).map((task) => task.id)).toEqual(["t-edge"]);
  });

  // Deckt ab: Edge-Case: derselbe Task zweimal erledigt.
  // Ablauf: Zwei Activities desselben Tasks → ein Eintrag mit dem neueren Zeitpunkt.
  it("lists a task completed twice only once, with its newest completion and run", () => {
    const activities = [activity("t-1", "Joggen", 2, { points: 15 }), activity("t-1", "Joggen", 8, { points: 15 })];

    const result = getRecentlyCompletedTasks(activities, NOW);

    expect(result).toHaveLength(1);
    expect(result[0].completedAt).toBe(hoursAgo(2));
    // POST /posts braucht den neuesten Durchlauf
    expect(result[0].runId).toBe("run-t-1-2");
  });

  // Deckt ab: „Neu posten“: der freigegebene Durchlauf geht vor, auch wenn ein neuerer existiert.
  it("prefers the run of a rejected post over a newer run of the same task", () => {
    const rejected = activity("t-1", "Joggen", 8);
    const entries = [activity("t-1", "Joggen", 2), activity("t-2", "Müll sammeln", 3), rejected];

    const result = getRecentlyCompletedTasks(entries, NOW, { ...rejected });

    expect(result.map((task) => task.runId)).toEqual(["run-t-2-3", "run-t-1-8"]);
  });

  // Deckt ab: Durchlauf liegt auf einer noch nicht geladenen Journal-Seite.
  it("lists the run of a rejected post even when the journal does not contain it", () => {
    const result = getRecentlyCompletedTasks([], NOW, activity("t-1", "Joggen", 8));

    expect(result.map((task) => task.runId)).toEqual(["run-t-1-8"]);
  });

  // Deckt ab: Nach Ablauf der 24 h zählt wieder der neueste Durchlauf.
  it("ignores the run of a rejected post after 24 h", () => {
    const result = getRecentlyCompletedTasks([activity("t-1", "Joggen", 2)], NOW, activity("t-1", "Joggen", 25));

    expect(result.map((task) => task.runId)).toEqual(["run-t-1-2"]);
  });

  // Deckt ab: Edge-Case: lokale Katalog-IDs sind Zahlen, Backend-IDs Strings.
  // Ablauf: Task 7 und "7" werden als derselbe Task erkannt.
  it("treats numeric and string task ids as the same task", () => {
    const activities = [activity(7, "Lokaler Task", 1), activity("7", "Lokaler Task", 3)];

    expect(getRecentlyCompletedTasks(activities, NOW)).toHaveLength(1);
  });

  // Deckt ab: Edge-Case: Activities ohne Task (z. B. Bonus-LP).
  // Ablauf: Eintrag ohne taskId wird übersprungen, der echte Task bleibt.
  it("ignores entries without a task", () => {
    const activities = [{ id: "bonus", type: "gain", points: 50, time: hoursAgo(1) }, activity("t-1", "Joggen", 1)];

    expect(getRecentlyCompletedTasks(activities, NOW).map((task) => task.id)).toEqual(["t-1"]);
  });

  // Deckt ab: Edge-Case: neuer User ohne Historie.
  // Ablauf: Leere Liste und undefined ergeben beide [].
  it("returns an empty list for no activities", () => {
    expect(getRecentlyCompletedTasks([], NOW)).toEqual([]);
    expect(getRecentlyCompletedTasks(undefined, NOW)).toEqual([]);
  });
});

// Ticket „Task-Menü“ + Entscheidung: „Alle Tasks“ zeigt den Katalog, nicht erledigte Tasks ausgegraut.
describe("buildTaskMenuSections", () => {
  const catalog = [
    { id: "t-1", title: "Joggen", icon: "fitnessCat", lp: 15 },
    { id: "t-3", title: "Fahrrad statt Auto", icon: "bicycle", lp: 30 },
    { id: "t-4", title: "Pflanze gießen", icon: "leaf", lp: 5 }
  ];

  // Deckt ab: Aufteilung des Menüs in „Zuletzt erledigt“ und „Alle Tasks“.
  // Ablauf: t-1 erledigt → steht in recent (wählbar); der restliche Katalog steht in all, ohne t-1, alle deaktiviert, LP aus lp.
  it("puts completed tasks on top and the rest of the catalog below as disabled", () => {
    const { recent, all } = buildTaskMenuSections({
      entries: [activity("t-1", "Joggen", 1)],
      catalog,
      now: NOW
    });

    expect(recent.map((task) => task.id)).toEqual(["t-1"]);
    expect(recent[0].disabled).toBe(false);
    expect(all).toEqual([
      { id: "t-3", title: "Fahrrad statt Auto", icon: "bicycle", points: 30, disabled: true },
      { id: "t-4", title: "Pflanze gießen", icon: "leaf", points: 5, disabled: true }
    ]);
  });

  // Deckt ab: Leerer Zustand: nichts in 24 h erledigt.
  // Ablauf: Erledigung 30 h alt → recent leer, kompletter Katalog deaktiviert.
  it("shows the whole catalog as disabled when nothing was completed in the last 24 h", () => {
    const { recent, all } = buildTaskMenuSections({
      entries: [activity("t-1", "Joggen", 30)],
      catalog,
      now: NOW
    });

    expect(recent).toEqual([]);
    expect(all.map((task) => task.id)).toEqual(["t-1", "t-3", "t-4"]);
    expect(all.every((task) => task.disabled)).toBe(true);
  });

  // Deckt ab: Edge-Case: Katalog noch nicht geladen oder Task nicht im Katalog.
  // Ablauf: catalog undefined → erledigter Task bleibt in recent, all ist leer.
  it("keeps completed tasks that are not in the catalog (e.g. catalog not loaded yet)", () => {
    const { recent, all } = buildTaskMenuSections({
      entries: [activity("t-9", "Offline-Task", 2)],
      catalog: undefined,
      now: NOW
    });

    expect(recent.map((task) => task.id)).toEqual(["t-9"]);
    expect(all).toEqual([]);
  });
});

// Ticket „Task-Menü“: Suchfeld.
describe("filterTasksByQuery", () => {
  const tasks = [
    { id: "a", title: "Joggen im Park" },
    { id: "b", title: "Müll sammeln" },
    { id: "c", title: "JOGA am Morgen" }
  ];

  // Deckt ab: Suche nach Titel.
  // Ablauf: Groß-/Kleinschreibung, Umlaute und Leerzeichen am Rand spielen keine Rolle; Teilwort trifft mehrere Tasks.
  it("matches the title case-insensitively and ignores surrounding spaces", () => {
    expect(filterTasksByQuery(tasks, "  jogg ").map((task) => task.id)).toEqual(["a"]);
    expect(filterTasksByQuery(tasks, "MÜLL").map((task) => task.id)).toEqual(["b"]);
    expect(filterTasksByQuery(tasks, "jo").map((task) => task.id)).toEqual(["a", "c"]);
  });

  // Deckt ab: Leere Suche und Suche ohne Treffer.
  // Ablauf: Leerer bzw. nur aus Leerzeichen bestehender Begriff → alle Tasks; unbekannter Begriff → keine.
  it("returns all tasks for an empty query and none for no match", () => {
    expect(filterTasksByQuery(tasks, "")).toEqual(tasks);
    expect(filterTasksByQuery(tasks, "   ")).toEqual(tasks);
    expect(filterTasksByQuery(tasks, "schwimmen")).toEqual([]);
  });
});

// Ticket „Aktionsleiste“: „→“ erst mit Bild und Task aktiv.
describe("canContinueToDetails", () => {
  // Deckt ab: Freischaltung von „→“.
  // Ablauf: Alle Kombinationen: beides gesetzt (auch Zahl-ID) → true; Bild fehlt, Task fehlt, leere URI, leeres Objekt → false.
  it("needs both an image and a task", () => {
    expect(canContinueToDetails({ media: { uri: "file://a.jpg" }, taskId: "t-1" })).toBe(true);
    expect(canContinueToDetails({ media: { uri: "file://a.jpg" }, taskId: 7 })).toBe(true);
    expect(canContinueToDetails({ media: null, taskId: "t-1" })).toBe(false);
    expect(canContinueToDetails({ media: { uri: "file://a.jpg" }, taskId: null })).toBe(false);
    expect(canContinueToDetails({ media: { uri: "" }, taskId: "t-1" })).toBe(false);
    expect(canContinueToDetails({})).toBe(false);
  });
});

describe("CAPTION_MAX_LENGTH", () => {
  // Deckt ab: Beschreibung höchstens 500 Zeichen (CreatePostBody.caption).
  // Ablauf: Konstante ist 500.
  it("matches the backend limit of CreatePostBody.caption", () => {
    expect(CAPTION_MAX_LENGTH).toBe(500);
  });
});

// Ticket „Zur Aufteilung“ / Screen 1: Maße aus Bildschirmgröße und Safe-Area, keine festen Werte pro Gerät.
describe("getCreatePostLayout", () => {
  const devices = {
    "iPhone SE": { width: 375, height: 667, insets: { top: 20, bottom: 0 } },
    "iPhone 14": { width: 390, height: 844, insets: { top: 47, bottom: 34 } },
    "Pixel 7": { width: 412, height: 915, insets: { top: 24, bottom: 24 } }
  };

  // Deckt ab: Vorschau im Format 4:5, höchstens 55 % der Höhe.
  // Ablauf: iPhone 14 und SE werden auf 55 % begrenzt; schmales, hohes Gerät bekommt echte 4:5-Höhe (Breite × 1,25).
  it("uses a 4:5 preview, capped at 55 % of the screen height", () => {
    expect(getCreatePostLayout(devices["iPhone 14"]).previewHeight).toBeCloseTo(844 * 0.55);
    expect(getCreatePostLayout(devices["iPhone SE"]).previewHeight).toBeCloseTo(667 * 0.55);
    // Breites, sehr hohes Gerät: 4:5 der Breite ist kleiner als 55 % der Höhe
    expect(getCreatePostLayout({ width: 300, height: 1000, insets: { top: 0, bottom: 0 } }).previewHeight).toBeCloseTo(
      375
    );
  });

  // Deckt ab: Galerie mit 4 Spalten und 2 pt Abstand.
  // Ablauf: Kachelgröße = (Breite − 3 × 2) / 4 auf zwei Geräten.
  it("splits the width into 4 square tiles with 2 pt gaps", () => {
    expect(getCreatePostLayout(devices["iPhone 14"]).tileSize).toBeCloseTo((390 - 3 * 2) / 4);
    expect(getCreatePostLayout(devices["iPhone SE"]).tileSize).toBeCloseTo((375 - 3 * 2) / 4);
    expect(getCreatePostLayout(devices["iPhone 14"])).toMatchObject({ galleryGap: 2, galleryColumns: 4 });
  });

  // Deckt ab: Schwebende Leiste 64 pt; Galerie-Innenabstand, damit die letzten Bilder erreichbar sind.
  // Ablauf: Leiste 64 hoch, 12 + Safe-Area über dem Rand; Abstand unten reicht genau bis zu ihrer Oberkante
  // (mit und ohne Home-Indicator).
  it("has a 64 pt action bar and pads the gallery so the last row clears it", () => {
    const layout = getCreatePostLayout(devices["iPhone 14"]);
    expect(layout.actionBarHeight).toBe(64);
    expect(layout.actionBarOffset).toBe(12 + 34);
    expect(layout.galleryBottomPadding).toBe(64 + 12 + 34);
    const withoutHomeIndicator = getCreatePostLayout(devices["iPhone SE"]);
    expect(withoutHomeIndicator.actionBarOffset).toBe(12);
    expect(withoutHomeIndicator.galleryBottomPadding).toBe(64 + 12);
  });

  // Deckt ab: „2 Reihen sind komplett sichtbar“ über der Leiste.
  // Ablauf: Vorschau + Galerie-Kopf (36) + 2 Kacheln + Abstand muss über die Leiste passen, auf SE und iPhone 14.
  // Noch ohne die Safe-Area oben, um die create.jsx die Vorschau erhöht: Mit ihr passt es auf beiden Geräten nicht.
  it.each(["iPhone SE", "iPhone 14"])("keeps two full gallery rows visible above the action bar on %s", (name) => {
    const device = devices[name];
    const { previewHeight, tileSize, galleryHeaderHeight, galleryBottomPadding } = getCreatePostLayout(device);

    const twoRowsBottom = previewHeight + galleryHeaderHeight + 2 * tileSize + 2;
    expect(galleryHeaderHeight).toBe(36);
    expect(twoRowsBottom).toBeLessThanOrEqual(device.height - galleryBottomPadding);
  });

  // Wie oben, aber mit der Safe-Area oben und gegen die Position der Leiste gerechnet
  it("keeps two full gallery rows visible above the action bar on Pixel 7", () => {
    const { height, insets } = devices["Pixel 7"];
    const layout = getCreatePostLayout(devices["Pixel 7"]);

    // create.jsx: Vorschau = previewHeight + insets.top
    const twoRowsBottom =
      insets.top + layout.previewHeight + layout.galleryHeaderHeight + 2 * layout.tileSize + layout.galleryGap;
    expect(layout.galleryHeaderHeight).toBe(36);
    expect(twoRowsBottom).toBeLessThanOrEqual(height - layout.actionBarOffset - layout.actionBarHeight);
  });
});

describe("getCompletedLabelKey", () => {
  // Deckt ab: Chip-Text „heute“/„gestern“ nach Kalendertag (Berlin), nicht nach 24 h.
  const now = new Date("2026-12-10T09:00:00+01:00").getTime();

  it("returns today for a completion earlier the same day", () => {
    expect(getCompletedLabelKey("2026-12-10T00:30:00+01:00", now)).toBe("Completed today");
  });

  it("returns yesterday for a completion before midnight", () => {
    expect(getCompletedLabelKey("2026-12-09T22:00:00+01:00", now)).toBe("Completed yesterday");
  });
});
