// Guard-Tests für das Root-Layout (Ticket GBKeO6vT, Variante C): Stack.Protected statt Türsteher-Effect.
// Gerendert wird das echte src/app/_layout.jsx mit der echten Dateistruktur aus src/app/.
// Screens sind Platzhalter (zeigen "Screen:<datei>"), außer index.jsx und den Screens der Statuswechsel-Tests.
import { Text } from "react-native";

import { Stack, Tabs } from "expo-router";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import * as SplashScreen from "expo-splash-screen";
import fs from "fs";
import path from "path";

import { authClient } from "@/api/client/authClient";
import { clearLocalSession } from "@/api/client/session";
import useStore from "@/store/useStore";

// Echter Router; Safe-Area über den globalen Mock (__mocks__/react-native-safe-area-context.js, enthält die
// Kontexte, die die Navigatoren von expo-router brauchen)
jest.unmock("expo-router");

// Der erste Test lädt und übersetzt alle Routen unter src/app/: ohne Jest-Cache lokal knapp 60 s, in der CI
// (frischer Checkout, 3 Test-Dateien parallel) auch über 60 s; das Standardlimit von 5 s würde immer greifen
jest.setTimeout(180_000);

jest.mock("expo-splash-screen", () => ({
  preventAutoHideAsync: jest.fn(),
  hideAsync: jest.fn()
}));

// Ergebnis von useFonts: [geladen, Fehler]
const mockFonts = jest.fn();
jest.mock("@expo-google-fonts/inter", () => ({
  ...jest.requireActual("@expo-google-fonts/inter"),
  useFonts: () => mockFonts()
}));

// App-Endpunkte (hier nur POST /me/onboarding aus dem echten Onboarding-Screen): Antwort wie GET /me
const mockApiRequest = jest.fn();
jest.mock("@/api/client/api", () => ({
  apiRequest: (...args) => mockApiRequest(...args)
}));
const ME = {
  id: "user-1",
  email: "test@test.test",
  name: "Test",
  username: "test",
  image: null,
  bio: "",
  onboardingCompletedAt: "2026-12-01T10:00:00.000Z",
  progress: { lifepoints: 0, totalEarnedLifepoints: 0, level: 1, currentXp: 0, nextLevelXp: 1000, streak: 0 },
  counts: { followers: 0, following: 0, posts: 0, completedTasks: 0 }
};

// Onboarding mit nur einer Folie: der Button zeigt sofort "Let's go"
jest.mock("@/constants/OnboardingContent", () => ({
  onboardingSlides: [{ id: "1", title: "Slide", description: "Text", icon: "🌍" }]
}));

const APP_DIR = path.resolve(__dirname, "../../src/app");

// Alle Routen-Dateien unter src/app/ (ohne Endung, relativ, mit "/")
const listRouteFiles = (dir = APP_DIR, prefix = "") =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return listRouteFiles(path.join(dir, entry.name), rel);
    return /\.jsx?$/.test(entry.name) ? [rel.replace(/\.jsx?$/, "")] : [];
  });

const ROUTE_FILES = listRouteFiles();
// Sonderrouten mit "+" (z. B. +not-found) haben keine eigene URL und werden nicht wie normale Screens geprüft.
// +not-found steht trotzdem im Guard der Eingeloggten (src/app/_layout.jsx); die Tests "unbekannte URL" sichern das ab.
const isSpecialRoute = (file) => file.split("/").pop().startsWith("+");
const SCREEN_FILES = ROUTE_FILES.filter((file) => !file.endsWith("_layout") && !isSpecialRoute(file));

// Datei → URL: Gruppen "(…)" fallen weg, "index" ist die Ordner-URL, dynamische Segmente bekommen einen Beispielwert
const toUrl = (file) => {
  const parts = file
    .split("/")
    .filter((part) => !/^\(.*\)$/.test(part))
    .map((part) => (/^\[.*\]$/.test(part) ? "beispiel" : part));
  if (parts[parts.length - 1] === "index") parts.pop();
  return `/${parts.join("/")}`;
};

const isAuthScreen = (file) => file.startsWith("auth/");
const isOnboardingScreen = (file) => file === "onboarding";
// Ticket 263: der Link aus der Passwort-Mail ist mit und ohne Login erreichbar (eigener Guard am Ende)
const RESET_SCREEN = "auth/reset-password";
const PROTECTED_SCREENS = SCREEN_FILES.filter((f) => !isAuthScreen(f) && !isOnboardingScreen(f) && f !== "index");
const AUTH_SCREENS = SCREEN_FILES.filter(isAuthScreen);
// Nur für Ausgeloggte: alle Auth-Screens außer dem Reset-Screen
const LOGGED_OUT_ONLY_SCREENS = AUTH_SCREENS.filter((f) => f !== RESET_SCREEN);

// Mount-Protokoll: jeder Platzhalter trägt sich beim Rendern ein. So fällt auch ein Screen auf,
// der nur kurz vor der Umleitung gerendert wurde (Fehlerbild des alten Türsteher-Effects).
let renderedScreens = [];

const placeholder = (file) => {
  const Placeholder = () => {
    renderedScreens.push(file);
    return <Text>{`Screen:${file}`}</Text>;
  };
  Placeholder.displayName = `Placeholder(${file})`;
  return Placeholder;
};

// Screens direkt im Ordner eines verschachtelten Layouts (Name relativ zum Ordner, z. B. "home" für "(tabs)/home")
const childScreens = (layoutFile) => {
  const dir = layoutFile.slice(0, -"/_layout".length);
  return SCREEN_FILES.filter((f) => f.startsWith(`${dir}/`) && !f.slice(dir.length + 1).includes("/")).map((f) =>
    f.slice(dir.length + 1)
  );
};

// Kontext für renderRouter aus der echten Dateistruktur. "real" nennt Screens, die echt gerendert werden.
// Layout, index und Sonderrouten (+not-found) sind immer echt: sie leiten nur um.
const buildRoutes = (real = []) =>
  Object.fromEntries(
    ROUTE_FILES.map((file) => {
      if (file === "_layout" || file === "index" || isSpecialRoute(file) || real.includes(file)) {
        return [file, require(path.join(APP_DIR, file)).default];
      }
      // Tab-Leiste als echter Tabs-Navigator (ohne Navbar und Profil-Sync), damit URLs darunter wie in der App aufgelöst werden.
      // Ab expo-router 58 rendert ein Navigator nur deklarierte Screens: deshalb jeden Screen des Ordners deklarieren
      if (file === "(tabs)/_layout") {
        const TabsLayout = () => (
          <Tabs screenOptions={{ headerShown: false }}>
            {childScreens(file).map((name) => (
              <Tabs.Screen key={name} name={name} />
            ))}
          </Tabs>
        );
        return [file, TabsLayout];
      }
      if (file.endsWith("_layout")) {
        const NestedLayout = () => (
          <Stack screenOptions={{ headerShown: false }}>
            {childScreens(file).map((name) => (
              <Stack.Screen key={name} name={name} />
            ))}
          </Stack>
        );
        return [file, NestedLayout];
      }
      return [file, placeholder(file)];
    })
  );

// Ausstehende Navigations-Updates und Promises abarbeiten (renderRouter nutzt Fake-Timer)
const flush = () => act(async () => jest.runAllTimers());

// Ab expo-router 58 ist renderRouter selbst async und liefert getPathname erst nach dem await
const renderAt = async (initialUrl, { real } = {}) => {
  const result = await renderRouter(buildRoutes(real), { initialUrl });
  await flush();
  return { getPathname: result.getPathname, getSearchParams: result.getSearchParams };
};

// Onboarding hängt am Konto (needsOnboarding), nicht am Gerät: ausgeloggt gibt es kein Onboarding
const LOGGED_IN = { isAuthenticated: true, needsOnboarding: false };
const LOGGED_OUT = { isAuthenticated: false, needsOnboarding: false };
const NEW_ACCOUNT = { isAuthenticated: true, needsOnboarding: true };

const setStatus = (status) => useStore.setState({ hydrationFailed: false, ...status });

describe("Root-Layout mit Stack.Protected", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    renderedScreens = [];
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockFonts.mockReturnValue([true, null]);
    // Gespeicherter Zustand ist geladen
    jest.spyOn(useStore.persist, "hasHydrated").mockReturnValue(true);
    // Session-Check: Serverfehler, der gespeicherte Login-Status bleibt unverändert
    authClient.getSession.mockReset();
    authClient.getSession.mockResolvedValue({ data: null, error: { status: 500 } });
    mockApiRequest.mockReset();
    mockApiRequest.mockResolvedValue(ME);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Ticket: Akzeptanzkriterium "eingeloggt: /, /auth/login, /onboarding → Home (/home)"
  describe("eingeloggt", () => {
    // Deckt ab: Eingeloggte sehen Startseite, Login, Register und Onboarding nie, sondern landen auf Home
    // Ablauf: Status eingeloggt, Start auf der jeweiligen URL, Pfad /home, nur der Home-Screen wurde je gerendert
    it.each(["/", "/auth/login", "/onboarding", "/auth/register"])("%s landet auf /home", async (url) => {
      setStatus(LOGGED_IN);
      const router = await renderAt(url);

      expect(router).toHavePathname("/home");
      expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
      expect([...new Set(renderedScreens)]).toEqual(["(tabs)/home"]);
    });

    // Deckt ab: Jeder Auth-Screen außer dem Reset-Link ist für Eingeloggte gesperrt
    // Ablauf: für jede Datei unter src/app/auth/ (ohne reset-password) deren URL aufrufen, Ergebnis /home, Screen nie gerendert
    it.each(LOGGED_OUT_ONLY_SCREENS.map((file) => [file, toUrl(file)]))("%s (%s) ist gesperrt", async (file, url) => {
      setStatus(LOGGED_IN);
      const router = await renderAt(url);

      expect(router).toHavePathname("/home");
      expect(renderedScreens).not.toContain(file);
    });

    // Deckt ab: Geschützte Routen sind für Eingeloggte direkt erreichbar (inkl. task/[id], user/[username], task-completed)
    // Ablauf: für jede geschützte Datei unter src/app/ deren URL aufrufen, Pfad bleibt, Screen sichtbar
    it.each(PROTECTED_SCREENS.map((file) => [file, toUrl(file)]))("%s (%s) ist erreichbar", async (file, url) => {
      setStatus(LOGGED_IN);
      const router = await renderAt(url);

      expect(router).toHavePathname(url);
      expect(screen.getByText(`Screen:${file}`)).toBeTruthy();
    });
  });

  // Ticket: Akzeptanzkriterium "ausgeloggt: /, /home, /setting → Login (/auth/login)", auf jedem Gerät
  describe("ausgeloggt", () => {
    // Deckt ab: Startseite, Home, Einstellungen und Onboarding führen Ausgeloggte zum Login, mit URL /auth/login
    // Ablauf: Status ausgeloggt, Start auf der URL, Pfad /auth/login, nur der Login-Screen wurde je gerendert
    it.each(["/", "/home", "/setting", "/onboarding"])("%s landet auf /auth/login", async (url) => {
      setStatus(LOGGED_OUT);
      const router = await renderAt(url);

      expect(router).toHavePathname("/auth/login");
      expect(screen.getByText("Screen:auth/login")).toBeTruthy();
      expect([...new Set(renderedScreens)]).toEqual(["auth/login"]);
    });

    // Deckt ab: Jede geschützte Route steht in einem Guard (keine ungeschützte Datei unter src/app/)
    // Ablauf: für jede geschützte Datei deren URL ausgeloggt aufrufen, Ergebnis /auth/login, Screen nie gerendert
    it.each(PROTECTED_SCREENS.map((file) => [file, toUrl(file)]))("%s (%s) ist gesperrt", async (file, url) => {
      setStatus(LOGGED_OUT);
      const router = await renderAt(url);

      expect(router).toHavePathname("/auth/login");
      expect(renderedScreens).not.toContain(file);
    });

    // Deckt ab: Akzeptanzkriterium "ausgeloggt: /auth/register, /auth/forgot-password, /auth/reset-password?token=x zeigen genau diesen Screen"
    // Ablauf: Status ausgeloggt, Start auf dem Auth-Screen, Pfad bleibt, genau dieser Screen sichtbar
    it.each([
      ["/auth/register", "auth/register"],
      ["/auth/forgot-password", "auth/forgot-password"],
      ["/auth/email-verification", "auth/email-verification"],
      ["/auth/login", "auth/login"]
    ])("%s zeigt genau diesen Screen", async (url, file) => {
      setStatus(LOGGED_OUT);
      const router = await renderAt(url);

      expect(router).toHavePathname(url);
      expect(screen.getByText(`Screen:${file}`)).toBeTruthy();
      expect([...new Set(renderedScreens)]).toEqual([file]);
    });

    // Deckt ab: Reset-Link aus der Mail behält den Token-Parameter (Ticket osC1u9UE: auch auf einem Gerät,
    // auf dem die App nie lief; es gibt keinen Geräte-Status mehr, der davor ein Onboarding schiebt)
    // Ablauf: ausgeloggt /auth/reset-password?token=<wert> aufrufen, Pfad und Token bleiben, Onboarding nie gerendert
    it.each(["x", "abc123"])("/auth/reset-password?token=%s bleibt mit Token", async (token) => {
      setStatus(LOGGED_OUT);
      const router = await renderAt(`/auth/reset-password?token=${token}`);

      expect(router).toHavePathname("/auth/reset-password");
      expect(router.getSearchParams()).toEqual(expect.objectContaining({ token }));
      expect(screen.getByText("Screen:auth/reset-password")).toBeTruthy();
      expect(renderedScreens).not.toContain("onboarding");
    });

    // Deckt ab: Ticket osC1u9UE: jeder Auth-Screen ist für Ausgeloggte direkt erreichbar (alle Dateien unter auth/)
    // Ablauf: für jede Datei unter src/app/auth/ deren URL aufrufen, Pfad bleibt, nur dieser Screen wurde gerendert
    it.each(AUTH_SCREENS.map((file) => [file, toUrl(file)]))("%s (%s) ist erreichbar", async (file, url) => {
      setStatus(LOGGED_OUT);
      const router = await renderAt(url);

      expect(router).toHavePathname(url);
      expect([...new Set(renderedScreens)]).toEqual([file]);
    });
  });

  // Ticket osC1u9UE: Onboarding nur für neue Konten nach dem ersten Login
  describe("neues Konto, Onboarding offen", () => {
    // Deckt ab: Eingeloggt mit offenem Onboarding führt jede URL (App, Auth) ins Onboarding unter /onboarding
    // Ablauf: Status neues Konto, Start auf der URL, Pfad /onboarding, nur das Onboarding wurde je gerendert
    it.each(["/", "/home", "/setting", "/journal", "/auth/login"])("%s landet auf /onboarding", async (url) => {
      setStatus(NEW_ACCOUNT);
      const router = await renderAt(url);

      expect(router).toHavePathname("/onboarding");
      expect(screen.getByText("Screen:onboarding")).toBeTruthy();
      expect([...new Set(renderedScreens)]).toEqual(["onboarding"]);
    });
  });

  // Ticket 263: Link aus der Passwort-Mail funktioniert auch, wenn man noch eingeloggt ist
  describe("Reset-Link in jedem Status", () => {
    // Deckt ab: Akzeptanzkriterien "eingeloggt: Reset-Screen mit erhaltenem Token, keine Umleitung" und "ausgeloggt wie bisher"
    // Ablauf: Status setzen, /auth/reset-password?token=abc aufrufen, Pfad und Token bleiben, nur der Reset-Screen wurde gerendert
    it.each([
      ["eingeloggt", LOGGED_IN],
      ["neues Konto", NEW_ACCOUNT],
      ["ausgeloggt", LOGGED_OUT]
    ])("%s: /auth/reset-password?token=abc zeigt den Reset-Screen", async (_label, status) => {
      setStatus(status);
      const router = await renderAt("/auth/reset-password?token=abc");

      expect(router).toHavePathname("/auth/reset-password");
      expect(router.getSearchParams()).toEqual(expect.objectContaining({ token: "abc" }));
      expect(screen.getByText(`Screen:${RESET_SCREEN}`)).toBeTruthy();
      expect([...new Set(renderedScreens)]).toEqual([RESET_SCREEN]);
    });

    // Deckt ab: Akzeptanzkriterium "nach erfolgreichem Reset im eingeloggten Zustand ist die lokale Session verworfen,
    // die App zeigt den Login"; der Reset-Screen bleibt dabei stehen und zeigt den Erfolg
    // Ablauf: eingeloggt auf dem echten Reset-Screen, Passwort setzen, signOut + ausgeloggt, Erfolg sichtbar,
    // "Back to login" führt zu /auth/login
    it("erfolgreicher Reset im eingeloggten Zustand meldet ab und führt zum Login", async () => {
      // Vorbereitung
      setStatus(LOGGED_IN);
      const router = await renderAt("/auth/reset-password?token=abc", { real: [RESET_SCREEN] });
      const [passwordInput, repeatInput] = screen.getAllByPlaceholderText(/password/i);

      // Aktion
      await fireEvent.changeText(passwordInput, "Password123!");
      await fireEvent.changeText(repeatInput, "Password123!");
      await fireEvent.press(screen.getByRole("button", { name: /save password/i }));
      await flush();

      // Erwartung: abgemeldet, Screen bleibt mit Erfolgsmeldung
      expect(authClient.resetPassword).toHaveBeenCalledWith({ newPassword: "Password123!", token: "abc" });
      expect(authClient.signOut).toHaveBeenCalled();
      expect(useStore.getState().isAuthenticated).toBe(false);
      expect(router).toHavePathname("/auth/reset-password");
      expect(screen.getByText("You can now log in with your new password.")).toBeTruthy();

      // Aktion: zurück zum Login
      await fireEvent.press(screen.getByRole("button", { name: /back to login/i }));
      await flush();

      expect(router).toHavePathname("/auth/login");
      expect(screen.getByText("Screen:auth/login")).toBeTruthy();
    });

    // Deckt ab: Der Reset-Screen wird nie Ziel einer Umleitung (Gruppe steht am Ende), auch nicht beim Logout
    // Ablauf: Status setzen, Start auf / bzw. /home, Reset-Screen nie gerendert
    it.each([
      ["eingeloggt", LOGGED_IN, "/", "/home"],
      ["ausgeloggt", LOGGED_OUT, "/", "/auth/login"],
      ["neues Konto", NEW_ACCOUNT, "/", "/onboarding"],
      ["ausgeloggt", LOGGED_OUT, "/home", "/auth/login"]
    ])("%s: %s führt nicht auf den Reset-Screen", async (_label, status, url, target) => {
      setStatus(status);
      const router = await renderAt(url);

      expect(router).toHavePathname(target);
      expect(renderedScreens).not.toContain(RESET_SCREEN);
    });
  });

  // Ticket 249: Unbekannte URLs zeigen nie Expo Routers "Unmatched Route", sondern landen wie "/" beim Guard-Ziel
  describe("unbekannte URL", () => {
    const UNKNOWN_URLS = ["/login", "/gibt-es-nicht/123", "/home/gibt-es-nicht"];

    // Deckt ab: Akzeptanzkriterium "eingeloggt → /home, ausgeloggt → /auth/login, neues Konto → /onboarding", ohne Zwischen-Screen
    // Ablauf: Status setzen, Start auf der unbekannten URL, Pfad = Guard-Ziel, nur der Ziel-Screen wurde je gerendert
    it.each(
      [
        ["eingeloggt", LOGGED_IN, "/home", "(tabs)/home"],
        ["ausgeloggt", LOGGED_OUT, "/auth/login", "auth/login"],
        ["neues Konto", NEW_ACCOUNT, "/onboarding", "onboarding"]
      ].flatMap(([label, status, target, file]) => UNKNOWN_URLS.map((url) => [label, url, status, target, file]))
    )("%s: %s landet auf dem Guard-Ziel", async (_label, url, status, target, file) => {
      setStatus(status);
      const router = await renderAt(url);

      expect(router).toHavePathname(target);
      expect(screen.getByText(`Screen:${file}`)).toBeTruthy();
      expect(screen.queryByText(/Unmatched Route/i)).toBeNull();
      expect([...new Set(renderedScreens)]).toEqual([file]);
    });
  });

  // Ticket: Splash und Fallback bei kaputtem Speicher (hydrationFailed) bleiben erhalten
  describe("Hydration und Splash", () => {
    // Deckt ab: Solange der gespeicherte Zustand nicht geladen ist, rendert die App keinen Screen und der Splash bleibt
    // Ablauf: hasHydrated false, kein hydrationFailed, Start auf / und /home, kein Screen, hideAsync nie aufgerufen
    it.each(["/", "/home"])("vor der Hydration (%s): kein Screen, Splash bleibt", async (url) => {
      useStore.persist.hasHydrated.mockReturnValue(false);
      setStatus(LOGGED_IN);
      await renderAt(url);

      expect(renderedScreens).toEqual([]);
      expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    });

    // Deckt ab: Kaputter Speicher (hydrationFailed) blockiert die App nicht, sie startet mit Standardwerten (ausgeloggt)
    // Ablauf: hasHydrated false, hydrationFailed true, Standardstatus, Start auf / und /home, Login sichtbar, Splash ausgeblendet
    it.each(["/", "/home"])("kaputter Speicher (%s): Login statt leerer Seite", async (url) => {
      useStore.persist.hasHydrated.mockReturnValue(false);
      useStore.setState({ ...LOGGED_OUT, hydrationFailed: true });
      const router = await renderAt(url);

      expect(router).toHavePathname("/auth/login");
      expect(screen.getByText("Screen:auth/login")).toBeTruthy();
      expect([...new Set(renderedScreens)]).toEqual(["auth/login"]);
      expect(SplashScreen.hideAsync).toHaveBeenCalled();
    });

    // Deckt ab: Ohne geladene Schriften startet die App nicht (Texte sprängen sonst sichtbar um)
    // Ablauf: useFonts ohne Ergebnis und ohne Fehler, Start auf /, kein Screen, Splash bleibt
    it("wartet auf die Schriften", async () => {
      mockFonts.mockReturnValue([false, null]);
      setStatus(LOGGED_OUT);
      await renderAt("/");

      expect(renderedScreens).toEqual([]);
      expect(SplashScreen.hideAsync).not.toHaveBeenCalled();
    });

    // Deckt ab: Schriften, die nicht laden, blockieren die App nicht: Sie startet mit der Systemschrift
    // Ablauf: useFonts meldet einen Fehler, Start auf /, Ziel des Guards sichtbar, Splash ausgeblendet
    it.each([
      ["eingeloggt", LOGGED_IN, "/home", "(tabs)/home"],
      ["ausgeloggt", LOGGED_OUT, "/auth/login", "auth/login"]
    ])("startet auch, wenn die Schriften nicht laden (%s)", async (_label, status, target, file) => {
      mockFonts.mockReturnValue([false, new Error("Schrift nicht ladbar")]);
      setStatus(status);
      const router = await renderAt("/");

      expect(router).toHavePathname(target);
      expect(screen.getByText(`Screen:${file}`)).toBeTruthy();
      expect(SplashScreen.hideAsync).toHaveBeenCalled();
    });

    // Deckt ab: Splash wird ausgeblendet, sobald Fonts und Hydration fertig sind, für jeden Status
    // Ablauf: Status eingeloggt/ausgeloggt/neues Konto, Start auf /, hideAsync aufgerufen
    it.each([
      ["eingeloggt", LOGGED_IN],
      ["ausgeloggt", LOGGED_OUT],
      ["neues Konto", NEW_ACCOUNT]
    ])("blendet den Splash aus (%s)", async (_label, status) => {
      setStatus(status);
      await renderAt("/");

      expect(SplashScreen.hideAsync).toHaveBeenCalled();
    });
  });

  // Ticket: Session-Check beim Start bleibt; seine Statusänderung leitet über die Guards um
  describe("Session-Check beim Start", () => {
    // Deckt ab: Gültige, bestätigte Session macht aus "ausgeloggt" eingeloggt, die App landet auf /home
    // Ablauf: Status ausgeloggt, getSession liefert bestätigten Nutzer, Start auf /auth/login bzw. /, Pfad /home
    it.each(["/auth/login", "/"])("bestätigte Session auf %s führt zu /home", async (url) => {
      authClient.getSession.mockResolvedValue({ data: { user: { emailVerified: true } }, error: null });
      setStatus(LOGGED_OUT);
      const router = await renderAt(url);

      expect(router).toHavePathname("/home");
      expect(useStore.getState().isAuthenticated).toBe(true);
    });

    // Deckt ab: Der Session-Check übernimmt den Onboarding-Status vom Konto (onboardingCompletedAt aus better-auth):
    // neues Konto → Onboarding, auf einem anderen Gerät erledigt → Home
    // Ablauf: Status setzen, getSession liefert bestätigten Nutzer mit bzw. ohne onboardingCompletedAt, Start auf /, Ziel prüfen
    it.each([
      ["neues Konto", LOGGED_OUT, null, "/onboarding", true],
      ["anderswo erledigt", NEW_ACCOUNT, "2026-12-01T10:00:00.000Z", "/home", false]
    ])("%s: Session-Check führt zu %s", async (_label, status, completedAt, target, needsOnboarding) => {
      authClient.getSession.mockResolvedValue({
        data: { user: { emailVerified: true, onboardingCompletedAt: completedAt } },
        error: null
      });
      setStatus(status);
      const router = await renderAt("/");

      expect(router).toHavePathname(target);
      expect(useStore.getState().needsOnboarding).toBe(needsOnboarding);
    });

    // Deckt ab: Fehlende oder unbestätigte Session meldet lokal ab, die App landet auf /auth/login
    // Ablauf: Status eingeloggt, getSession ohne Session bzw. mit unbestätigtem Nutzer, Start auf /home, Pfad /auth/login
    it.each([
      ["keine Session", { data: null, error: null }],
      ["unbestätigte E-Mail", { data: { user: { emailVerified: false } }, error: null }]
    ])("%s führt zu /auth/login", async (_label, response) => {
      authClient.getSession.mockResolvedValue(response);
      setStatus(LOGGED_IN);
      const router = await renderAt("/home");

      expect(router).toHavePathname("/auth/login");
      expect(useStore.getState().isAuthenticated).toBe(false);
      // Ticket g7x4JzFV: Home wird nie gerendert, auch nicht kurz vor der Umleitung
      expect([...new Set(renderedScreens)]).toEqual(["auth/login"]);
      expect(SplashScreen.hideAsync).toHaveBeenCalled();
    });

    // Ticket g7x4JzFV: Lokal Eingeloggte warten auf den Session-Check, höchstens SESSION_CHECK_TIMEOUT_MS
    // (src/app/_layout.jsx). Ausgeloggte starten sofort (Tests oben mit bestätigter Session); ein Login danach
    // blendet die gestartete App nicht wieder aus.
    describe("Warten auf den Check", () => {
      const SESSION_CHECK_TIMEOUT_MS = 3000;
      const LOADER_DELAY_MS = 300; // Duration.loaderDelay

      // getSession, das erst auf Zuruf antwortet
      const deferSession = () => {
        let resolve;
        authClient.getSession.mockReturnValue(new Promise((r) => (resolve = r)));
        return (response) => resolve(response);
      };

      // Wie renderAt, aber ohne runAllTimers: der Timeout des Session-Checks darf nicht nebenbei ablaufen
      const renderWithoutTimeout = async (initialUrl) => {
        const result = await renderRouter(buildRoutes(), { initialUrl });
        await act(async () => jest.advanceTimersByTime(SESSION_CHECK_TIMEOUT_MS - 1));
        return { getPathname: result.getPathname };
      };

      // Deckt ab: Solange der Check läuft, wird kein Screen gerendert; der Splash bleibt, bis der Start-Loader erscheint
      // Ablauf: Status eingeloggt, getSession offen, Start auf /home; vor der Loader-Verzögerung Splash noch da,
      // danach löst der Start-Loader ihn ab; in beiden Fällen kein Screen. Gilt auch, wenn die Schriften nicht laden.
      it.each([
        ["Schriften geladen", [true, null]],
        ["Schriften nicht ladbar", [false, new Error("Schrift nicht ladbar")]]
      ])(
        "rendert während des Checks keinen Screen, der Start-Loader löst den Splash ab (%s)",
        async (_label, fonts) => {
          mockFonts.mockReturnValue(fonts);
          deferSession();
          setStatus(LOGGED_IN);
          await renderRouter(buildRoutes(), { initialUrl: "/home" });
          await act(async () => jest.advanceTimersByTime(LOADER_DELAY_MS - 1));
          expect(renderedScreens).toEqual([]);
          expect(SplashScreen.hideAsync).not.toHaveBeenCalled();

          await act(async () => jest.advanceTimersByTime(1));
          expect(renderedScreens).toEqual([]);
          expect(SplashScreen.hideAsync).toHaveBeenCalled();
        }
      );

      // Deckt ab: Gültige Session: Home erscheint erst nach der Antwort (Splash ist dann bereits ab)
      // Ablauf: Status eingeloggt, getSession offen, Start auf /home, Antwort mit bestätigtem Nutzer, Home und hideAsync
      it("gültige Session: Home nach der Antwort, dann Splash aus", async () => {
        const respond = deferSession();
        setStatus(LOGGED_IN);
        const router = await renderWithoutTimeout("/home");

        await act(async () =>
          respond({
            data: { user: { emailVerified: true, onboardingCompletedAt: ME.onboardingCompletedAt } },
            error: null
          })
        );
        await flush();

        expect(router).toHavePathname("/home");
        expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
        expect(SplashScreen.hideAsync).toHaveBeenCalled();
      });

      // Deckt ab: Antwortet der Check, während der Start-Loader zeichnet, bleibt er sichtbar, zeichnet zu Ende und blendet
      // dann aus (er darf beim Wechsel auf "bereit" nicht neu aufgebaut werden und schlagartig verschwinden)
      // Ablauf: Status eingeloggt, getSession offen, Loader sichtbar, Antwort nach 500 ms Zeichnen, Loader bleibt bis
      // mindestens zum Ende des Zeichnens, danach weg und Home sichtbar
      it("Antwort mitten im Zeichnen: der Start-Loader zeichnet zu Ende und verschwindet dann", async () => {
        const DRAW_MS = 1800; // Duration.draw
        const FADE_MS = 300; // Duration.normal
        const ALREADY_DRAWN_MS = 500;
        const respond = deferSession();
        setStatus(LOGGED_IN);
        await renderRouter(buildRoutes(), { initialUrl: "/home" });
        await act(async () => jest.advanceTimersByTime(LOADER_DELAY_MS));
        await act(async () => jest.advanceTimersByTime(ALREADY_DRAWN_MS));
        expect(screen.getByRole("progressbar")).toBeTruthy();

        await act(async () =>
          respond({
            data: { user: { emailVerified: true, onboardingCompletedAt: ME.onboardingCompletedAt } },
            error: null
          })
        );
        expect(screen.getByRole("progressbar")).toBeTruthy();

        await act(async () => jest.advanceTimersByTime(DRAW_MS - ALREADY_DRAWN_MS - 1));
        expect(screen.getByRole("progressbar")).toBeTruthy();

        // Obergrenze: volle Zeichendauer ab der Antwort, dann Ausblenden. Der Reanimated-Mock liefert bei jedem Render
        // neue Shared Values, dadurch startet das Zeichnen im Test bei der Antwort neu (in der App nicht).
        await act(async () => jest.advanceTimersByTime(ALREADY_DRAWN_MS + 1));
        await act(async () => jest.advanceTimersByTime(FADE_MS));
        expect(screen.queryByRole("progressbar")).toBeNull();
        expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
      });

      // Deckt ab: Antwortet getSession nicht, startet die App nach dem Timeout mit dem gespeicherten Status
      // Ablauf: Status eingeloggt, getSession bleibt offen, Timeout abwarten, Home sichtbar, hideAsync aufgerufen
      it("ohne Antwort startet die App nach dem Timeout eingeloggt", async () => {
        deferSession();
        setStatus(LOGGED_IN);
        const router = await renderWithoutTimeout("/home");
        expect(renderedScreens).toEqual([]);

        await act(async () => jest.advanceTimersByTime(1));
        // Der Pfad steht schon in der Start-URL: erst der gerenderte Screen zeigt, dass die App wirklich startet
        expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
        await flush();

        expect(router).toHavePathname("/home");
        expect(useStore.getState().isAuthenticated).toBe(true);
        expect(SplashScreen.hideAsync).toHaveBeenCalled();
        // Der Start-Loader liegt nicht mehr über Home
        expect(screen.queryByRole("progressbar")).toBeNull();
      });

      // Deckt ab: Bewusste Grenze des Timeouts: eine späte Abmeldung nach dem Start leitet noch zum Login um
      // Ablauf: Status eingeloggt, getSession offen, Timeout abwarten (Home sichtbar), Antwort ohne Session, Pfad /auth/login
      it("späte Antwort ohne Session nach dem Timeout führt zu /auth/login", async () => {
        const respond = deferSession();
        setStatus(LOGGED_IN);
        const router = await renderWithoutTimeout("/home");
        await act(async () => jest.advanceTimersByTime(1));
        await flush();
        expect(router).toHavePathname("/home");

        await act(async () => respond({ data: null, error: null }));
        await flush();

        expect(router).toHavePathname("/auth/login");
        expect(useStore.getState().isAuthenticated).toBe(false);
        expect(screen.getByText("Screen:auth/login")).toBeTruthy();
      });

      // Deckt ab: Login vor Ende des Checks blendet die gestartete App nicht wieder aus (kein weißer Bildschirm)
      // Ablauf: Status ausgeloggt, getSession offen, Start auf /auth/login, Login setzt Status eingeloggt, Home sichtbar
      it("Login während des Checks zeigt Home statt eines leeren Bildschirms", async () => {
        deferSession();
        setStatus(LOGGED_OUT);
        const router = await renderWithoutTimeout("/auth/login");
        expect(screen.getByText("Screen:auth/login")).toBeTruthy();
        expect(SplashScreen.hideAsync).toHaveBeenCalled();

        await act(async () => setStatus(LOGGED_IN));

        expect(router).toHavePathname("/home");
        expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
      });
    });

    // Deckt ab: Backend nicht erreichbar oder Serverfehler ändert den Login-Status nicht
    // Ablauf: Status eingeloggt, getSession wirft bzw. liefert 500, Start auf /home, Pfad bleibt /home, Home sichtbar
    it.each([
      ["offline", () => authClient.getSession.mockRejectedValue(new Error("offline"))],
      ["Serverfehler", () => authClient.getSession.mockResolvedValue({ data: null, error: { status: 500 } })]
    ])("%s behält den Login", async (_label, arrange) => {
      arrange();
      setStatus(LOGGED_IN);
      const router = await renderAt("/home");

      expect(router).toHavePathname("/home");
      // Der Pfad allein genügt nicht: ohne fertigen Start bliebe er gleich, aber kein Screen wäre zu sehen
      expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
      expect(useStore.getState().isAuthenticated).toBe(true);
    });
  });

  // Ticket: Akzeptanzkriterium "Login → Home (neues Konto: Onboarding), Logout → Login, Konto löschen → Login,
  // Onboarding fertig → Home"
  describe("Statuswechsel", () => {
    // Deckt ab: Login über den echten Login-Screen führt per Guard zu /home
    // Ablauf: ausgeloggt auf /auth/login (echter Screen), Formular ausfüllen und absenden, Pfad /home
    it("Login führt zu /home", async () => {
      // Vorbereitung
      setStatus(LOGGED_OUT);
      const router = await renderAt("/auth/login", { real: ["auth/login"] });

      // Aktion
      await fireEvent.changeText(screen.getByPlaceholderText(/mail/i), "test@test.test");
      await fireEvent.changeText(screen.getByPlaceholderText(/password/i), "Password123!");
      await fireEvent.press(screen.getByRole("button", { name: /log in/i }));
      await flush();

      // Erwartung
      expect(router).toHavePathname("/home");
      expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
    });

    // Deckt ab: Ticket osC1u9UE: erster Login eines neuen Kontos (onboardingCompletedAt null) führt ins Onboarding
    // Ablauf: ausgeloggt auf /auth/login (echter Screen), signIn liefert neues Konto, absenden, Pfad /onboarding
    it("Login eines neuen Kontos führt zu /onboarding", async () => {
      // Vorbereitung
      authClient.signIn.email.mockResolvedValueOnce({
        data: { user: { id: "user-1", onboardingCompletedAt: null } },
        error: null
      });
      setStatus(LOGGED_OUT);
      const router = await renderAt("/auth/login", { real: ["auth/login"] });

      // Aktion
      await fireEvent.changeText(screen.getByPlaceholderText(/mail/i), "test@test.test");
      await fireEvent.changeText(screen.getByPlaceholderText(/password/i), "Password123!");
      await fireEvent.press(screen.getByRole("button", { name: /log in/i }));
      await flush();

      // Erwartung
      expect(router).toHavePathname("/onboarding");
      expect(screen.getByText("Screen:onboarding")).toBeTruthy();
      expect(useStore.getState().needsOnboarding).toBe(true);
    });

    // Deckt ab: Logout über den echten Einstellungs-Screen führt per Guard zu /auth/login
    // Ablauf: eingeloggt auf /setting (echter Screen), "Log out" drücken, Pfad /auth/login, Status ausgeloggt
    it("Logout führt zu /auth/login", async () => {
      // Vorbereitung
      setStatus(LOGGED_IN);
      const router = await renderAt("/setting", { real: ["setting/index"] });
      expect(router).toHavePathname("/setting");

      // Aktion
      await fireEvent.press(screen.getByRole("button", { name: "Log out" }));
      await flush();

      // Erwartung
      expect(router).toHavePathname("/auth/login");
      expect(useStore.getState().isAuthenticated).toBe(false);
      expect(screen.getByText("Screen:auth/login")).toBeTruthy();
    });

    // Deckt ab: Konto löschen über den echten Sicherheits-Screen führt per Guard zu /auth/login
    // Ablauf: eingeloggt auf /setting/security (echter Screen), Passwort eingeben, löschen bestätigen, Pfad /auth/login
    it("Konto löschen führt zu /auth/login", async () => {
      // Vorbereitung
      setStatus(LOGGED_IN);
      const router = await renderAt("/setting/security", { real: ["setting/security"] });

      // Aktion
      await fireEvent.changeText(screen.getAllByPlaceholderText("••••••••")[0], "sehr-geheim-123");
      await fireEvent.press(screen.getByRole("button", { name: "Permanently delete account" }));
      await fireEvent.press(screen.getByRole("button", { name: "Delete forever" }));
      await flush();

      // Erwartung
      expect(authClient.deleteUser).toHaveBeenCalledWith({ password: "sehr-geheim-123" });
      expect(router).toHavePathname("/auth/login");
      expect(useStore.getState().isAuthenticated).toBe(false);
    });

    // Deckt ab: Onboarding abschließen über den echten Onboarding-Screen speichert am Konto und führt per Guard zu /home
    // Ablauf: neues Konto auf /onboarding (echter Screen, eine Folie), "Let's go" drücken, POST /me/onboarding, Pfad /home
    it("Onboarding fertig führt zu /home", async () => {
      // Vorbereitung
      setStatus(NEW_ACCOUNT);
      const router = await renderAt("/onboarding", { real: ["onboarding"] });

      // Aktion
      await fireEvent.press(screen.getByRole("button", { name: "Let's go" }));
      await flush();

      // Erwartung
      expect(mockApiRequest).toHaveBeenCalledWith("/me/onboarding", { method: "POST", body: "{}" });
      expect(router).toHavePathname("/home");
      expect(useStore.getState().needsOnboarding).toBe(false);
      expect(screen.getByText("Screen:(tabs)/home")).toBeTruthy();
    });

    // Deckt ab: Logout mit offenem Onboarding: der nächste Nutzer am Gerät sieht den Login, nicht das Onboarding
    // Ablauf: neues Konto auf /onboarding, clearLocalSession, Pfad /auth/login, needsOnboarding zurückgesetzt
    it("clearLocalSession im Onboarding führt zu /auth/login", async () => {
      setStatus(NEW_ACCOUNT);
      const router = await renderAt("/onboarding");

      await act(async () => clearLocalSession());
      await flush();

      expect(router).toHavePathname("/auth/login");
      expect(useStore.getState().needsOnboarding).toBe(false);
    });

    // Deckt ab: Logout per clearLocalSession (jeder Logout-Weg, auch 401) leitet von jeder geschützten Route um
    // Ablauf: eingeloggt auf /home bzw. /journal, clearLocalSession aufrufen, Pfad /auth/login
    it.each(["/home", "/journal"])("clearLocalSession auf %s führt zu /auth/login", async (url) => {
      setStatus(LOGGED_IN);
      const router = await renderAt(url);

      await act(async () => clearLocalSession());
      await flush();

      expect(router).toHavePathname("/auth/login");
    });

    // Deckt ab: Login per Store-Aktion leitet von jedem Auth-Screen nach /home (Guard, nicht der Screen)
    // Ablauf: ausgeloggt auf /auth/register bzw. /auth/forgot-password, login() aufrufen, Pfad /home
    it.each(["/auth/register", "/auth/forgot-password"])("login() auf %s führt zu /home", async (url) => {
      setStatus(LOGGED_OUT);
      const router = await renderAt(url);

      await act(async () => useStore.getState().login());
      await flush();

      expect(router).toHavePathname("/home");
    });
  });

  // Ticket 258: Level-Up-Fenster zentral im Root-Layout, nur im App-Guard (liest GET /me)
  describe("Level-Up-Fenster", () => {
    const meCalls = () => mockApiRequest.mock.calls.filter(([endpoint]) => endpoint === "/me");

    afterEach(() => useStore.setState({ showLevelUpModal: false }));

    // Deckt ab: Aufstieg im Tasks-Tab zeigt das Fenster dort, ohne Wechsel zur Startseite
    // Ablauf: eingeloggt auf /tasks, Level-Up gemeldet, Fenster mit Level aus GET /me sichtbar
    it("erscheint auf /tasks", async () => {
      setStatus({ ...LOGGED_IN, showLevelUpModal: true });
      const router = await renderAt("/tasks");

      expect(router).toHavePathname("/tasks");
      expect(screen.getByText("LEVEL UP!")).toBeTruthy();
      expect(meCalls().length).toBeGreaterThan(0);
    });

    // Deckt ab: auf Login und Onboarding kein GET /me und kein Fenster
    // Ablauf: ausgeloggt bzw. neues Konto, Flag gesetzt, kein Aufruf von /me, kein Fenster
    it.each([
      ["/auth/login", LOGGED_OUT],
      ["/onboarding", NEW_ACCOUNT]
    ])("%s lädt kein GET /me", async (url, status) => {
      setStatus({ ...status, showLevelUpModal: true });
      await renderAt(url);

      expect(screen.queryByText("LEVEL UP!")).toBeNull();
      expect(meCalls()).toEqual([]);
    });
  });
});

// Ticket: Routen-Struktur und Aufbau des Root-Layouts (Variante C)
describe("Aufbau", () => {
  const exists = (rel) => fs.existsSync(path.resolve(__dirname, "../../src", rel));

  // Deckt ab: Onboarding liegt unter /onboarding als einzelne Datei, nicht mehr in der Gruppe auf "/"
  // Ablauf: Dateisystem prüfen
  it("Onboarding ist src/app/onboarding.jsx, die Gruppe (onboarding) gibt es nicht mehr", () => {
    expect(exists("app/onboarding.jsx")).toBe(true);
    expect(exists("app/(onboarding)")).toBe(false);
  });

  // Deckt ab: Auth-Screens ohne eigenes Gruppen-Layout (Ursache der falschen URL /auth/email-verification)
  // Ablauf: Dateisystem prüfen
  it("auth/ hat kein eigenes _layout", () => {
    expect(exists("app/auth/_layout.jsx")).toBe(false);
    expect(exists("app/auth/login.jsx")).toBe(true);
  });

  // Deckt ab: "/" hat eine eigene Index-Route, der alte Türsteher-Helfer ist entfernt
  // Ablauf: Dateisystem prüfen
  it("index.jsx existiert, utils/authRedirect.js nicht mehr", () => {
    expect(exists("app/index.jsx")).toBe(true);
    expect(exists("utils/authRedirect.js")).toBe(false);
  });

  // Deckt ab: Eigene +not-found-Route ersetzt Expo Routers technische Seite "Unmatched Route" (Ticket 249)
  // Ablauf: Dateisystem prüfen
  it("+not-found.jsx existiert", () => {
    expect(exists("app/+not-found.jsx")).toBe(true);
  });

  // Deckt ab: Root-Layout nutzt Stack.Protected, kein useEffect-Türsteher mehr (kein useSegments, kein router.replace, kein RedirectCover)
  // Ablauf: Quelltext von src/app/_layout.jsx prüfen
  it("Root-Layout nutzt Stack.Protected ohne Türsteher", () => {
    const source = fs.readFileSync(path.join(APP_DIR, "_layout.jsx"), "utf8");

    expect(source).toMatch(/<Stack\.Protected\b/);
    expect(source).not.toMatch(/useSegments|useRouter|router\.replace|RedirectCover|getAuthRedirect/);
  });

  // Deckt ab: ab expo-router 58 zeigt ein Navigator nur deklarierte Screens; ein vergessener Screen bliebe leer
  // Ablauf: Quelltext jedes verschachtelten Layouts nach <Stack.Screen name="…"> bzw. <Tabs.Screen name="…"> durchsuchen
  it.each(ROUTE_FILES.filter((f) => f.endsWith("/_layout")))(
    "%s deklariert jeden Screen seines Ordners",
    (layoutFile) => {
      const source = fs.readFileSync(path.join(APP_DIR, `${layoutFile}.jsx`), "utf8");
      const declared = [...source.matchAll(/<(?:Stack|Tabs)\.Screen\s+name="([^"]+)"/g)].map((m) => m[1]);

      expect(childScreens(layoutFile).filter((name) => !declared.includes(name))).toEqual([]);
    }
  );
});
