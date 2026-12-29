import AsyncStorage from "@react-native-async-storage/async-storage";

import useStore from "@/store/useStore";

import { queryClient } from "./queryClient";
import { clearLocalSession, startLocalSession } from "./session";
import { getRunSync } from "../runs/runsSync";

jest.mock("expo-haptics", () => ({
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: "Success" }
}));

const initialState = useStore.getState();

// Konto A am Gerät: Profil, Post-Entwurf, offenes Onboarding (Konto) und Geräteeinstellung (Insta-Track-Modal).
// Fortschritt, Journal, laufende Tasks, Quests und eigene Posts liegen nur im Query-Cache
// (GET /me, GET /runs, GET /quests, GET /feed), nicht im Store.
const seedAccount = () => {
  useStore.setState({
    isAuthenticated: true,
    needsOnboarding: true,
    showInstaTrackingModal: false,
    profile: {
      ...initialState.profile,
      name: "Mira",
      username: "mira.lp",
      avatar: "file:///mira.jpg",
      description: "Läuft gern"
    },
    postDraft: { media: { uri: "file:///post.jpg" }, taskId: "task-1", caption: "Heute 5 km" },
    trackError: { title: "Bed Boost" }
  });
};

// Startprofil: nach dem Logout bleibt nichts vom Konto im Profil
const emptyProfile = initialState.profile;

const readPersisted = async () => JSON.parse(await AsyncStorage.getItem("lifepoints-storage")).state;

describe("clearLocalSession", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useStore.setState(initialState, true);
    queryClient.clear();
  });

  // Deckt ab: Query-Cache und Login-Status werden verworfen
  // Ablauf: Cache befüllen, eingeloggt, clearLocalSession, Cache leer und ausgeloggt
  it("clears the query cache and the login state", () => {
    seedAccount();
    queryClient.setQueryData(["profile", "me"], { username: "mira.lp" });
    queryClient.setQueryData(["runs"], [{ id: "run-1" }]);
    queryClient.setQueryData(["quests"], [{ id: "q_daily_01", collected: true }]);
    queryClient.setQueryData(["posts", "feed"], { pages: [{ posts: [{ id: "post-1" }] }] });

    clearLocalSession();

    expect(queryClient.getQueryData(["profile", "me"])).toBeUndefined();
    expect(queryClient.getQueryData(["runs"])).toBeUndefined();
    expect(queryClient.getQueryData(["quests"])).toBeUndefined();
    expect(queryClient.getQueryData(["posts", "feed"])).toBeUndefined();
    expect(useStore.getState().isAuthenticated).toBe(false);
  });

  // Deckt ab: kein Datenleck beim Kontowechsel, alle Kontodaten sind nach dem Logout weg
  // Ablauf: Konto A befüllen, clearLocalSession, Store entspricht dem Startzustand
  it("drops all account data from the store", () => {
    seedAccount();

    clearLocalSession();

    const state = useStore.getState();
    expect(state.profile).toEqual(emptyProfile);
    expect(state.postDraft).toEqual(initialState.postDraft);
    expect(state.trackError).toBeNull();
  });

  // Deckt ab: offene Starts und Abschlüsse des alten Kontos steuern in der nächsten Session nichts mehr
  // Ablauf: Start und Abschluss vormerken, clearLocalSession, frischer Abgleich ohne Einträge
  it("drops pending starts and completions of the old account", () => {
    const sync = getRunSync(queryClient);
    sync.pendingStarts.set("task-1", Promise.resolve("run-1"));
    sync.completing.add("task-2");

    clearLocalSession();

    const next = getRunSync(queryClient);
    expect(next).not.toBe(sync);
    expect(next.pendingStarts.size).toBe(0);
    expect(next.completing.size).toBe(0);
  });

  // Deckt ab: Logout ist ein einziges Store-Update, kein Zwischenstand (eingeloggt ohne Daten) wird gerendert
  // Ablauf: Konto A befüllen, Listener anmelden, clearLocalSession, genau ein Update: ausgeloggt und ohne Kontodaten
  it("logs out and resets the account data in a single store update", () => {
    seedAccount();
    const updates = [];
    const unsubscribe = useStore.subscribe((state) => updates.push(state));

    clearLocalSession();
    unsubscribe();

    expect(updates).toHaveLength(1);
    expect(updates[0].isAuthenticated).toBe(false);
    expect(updates[0].profile).toEqual(emptyProfile);
    expect(updates[0].postDraft).toEqual(initialState.postDraft);
  });

  // Deckt ab: die Geräteeinstellung (Insta-Track-Modal) übersteht den Logout
  // Ablauf: Einstellungen setzen, clearLocalSession, Einstellungen unverändert
  it("keeps device settings", () => {
    seedAccount();

    clearLocalSession();

    const state = useStore.getState();
    expect(state.showInstaTrackingModal).toBe(false);
  });

  // Deckt ab: der Reset landet im Speicher, ein Neustart lädt keine alten Kontodaten
  // Ablauf: Konto A befüllen, clearLocalSession, gespeicherten Stand aus AsyncStorage lesen
  it("persists the reset so a restart does not bring the old account back", async () => {
    seedAccount();
    // persist schreibt asynchron; rehydrate liest den Speicher und wartet so, bis der Stand von Konto A dort liegt
    await useStore.persist.rehydrate();
    expect((await readPersisted()).profile.username).toBe("mira.lp");

    clearLocalSession();

    const persisted = await readPersisted();
    expect(persisted.profile).toEqual(emptyProfile);
    // Journal, laufende Tasks, Quests und eigene Posts werden gar nicht mehr gespeichert
    expect(persisted).not.toHaveProperty("activities");
    expect(persisted).not.toHaveProperty("activeTaskIds");
    expect(persisted).not.toHaveProperty("trackedTasks");
    expect(persisted).not.toHaveProperty("questProgress");
    expect(persisted).not.toHaveProperty("questPeriods");
    expect(persisted).not.toHaveProperty("myPosts");
    expect(persisted.isAuthenticated).toBe(false);
    // Onboarding-Status gehört zum Konto: nach dem Logout offen für niemanden
    expect(persisted.needsOnboarding).toBe(false);
    expect(persisted).not.toHaveProperty("hasCompletedOnboarding");
    expect(persisted.showInstaTrackingModal).toBe(false);
  });
});

// Deckt ab: Ein gespeicherter Stand einer älteren App-Version (Journal und laufende Tasks im Store) bringt diese
// Felder nicht zurück in den Speicher; logout() setzt sie nicht mehr zurück, weil es sie nicht mehr gibt.
describe("store migration", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    useStore.setState(initialState, true);
  });

  it("drops journal and tracked tasks from an old persisted state", async () => {
    await AsyncStorage.setItem(
      "lifepoints-storage",
      JSON.stringify({
        version: 0,
        state: {
          showInstaTrackingModal: false,
          activities: [{ id: "act-1", title: "Bed Boost" }],
          activeTaskIds: ["task-1"],
          completedTaskIds: ["task-2"],
          trackedTasks: { "task-1": { id: "task-1" } },
          questProgress: { "quest-1": { progress: 2, isCollected: false } },
          questPeriods: { daily: "2026-12-10", weekly: "2026-12-07" },
          myPosts: [{ id: "post-1" }]
        }
      })
    );

    await useStore.persist.rehydrate();

    const state = useStore.getState();
    expect(state).not.toHaveProperty("activities");
    expect(state).not.toHaveProperty("activeTaskIds");
    expect(state).not.toHaveProperty("completedTaskIds");
    expect(state).not.toHaveProperty("trackedTasks");
    expect(state).not.toHaveProperty("questProgress");
    expect(state).not.toHaveProperty("questPeriods");
    expect(state).not.toHaveProperty("myPosts");
    expect(state.showInstaTrackingModal).toBe(false);
  });

  // Deckt ab: Version 2 ersetzt den Onboarding-Status pro Gerät durch den Status am Konto
  // Ablauf: gespeicherter Stand Version 1 mit hasCompletedOnboarding laden, Feld weg, Login-Status bleibt
  it.each([true, false])("drops the device onboarding flag (hasCompletedOnboarding: %s)", async (value) => {
    await AsyncStorage.setItem(
      "lifepoints-storage",
      JSON.stringify({
        version: 1,
        state: { hasCompletedOnboarding: value, isAuthenticated: true, showInstaTrackingModal: false }
      })
    );

    await useStore.persist.rehydrate();

    const state = useStore.getState();
    expect(state).not.toHaveProperty("hasCompletedOnboarding");
    expect(state.isAuthenticated).toBe(true);
    // Bestehende Installation: kein Onboarding, bis der Session-Check beim Start etwas anderes meldet
    expect(state.needsOnboarding).toBe(false);
  });
});

// Deckt ab: Onboarding nur für neue Konten (onboardingCompletedAt === null aus better-auth)
describe("startLocalSession", () => {
  beforeEach(() => {
    useStore.setState(initialState, true);
  });

  it.each([
    ["neues Konto", true, { onboardingCompletedAt: null }],
    ["Onboarding erledigt", false, { onboardingCompletedAt: "2026-12-01T10:00:00.000Z" }],
    ["Feld fehlt", false, {}],
    ["kein User", false, undefined]
  ])("%s → needsOnboarding %s", (_label, expected, user) => {
    startLocalSession(user);

    const state = useStore.getState();
    expect(state.isAuthenticated).toBe(true);
    expect(state.needsOnboarding).toBe(expected);
  });
});
