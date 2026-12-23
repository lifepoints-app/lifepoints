// Verdrahtung von config.js, authClient.js und api.js je Plattform: echter better-auth-Client, nur fetch ist eine Attrappe.
// Die Module lesen Umgebungsvariable und Plattform beim Laden, deshalb lädt jeder Test sie frisch.
jest.unmock("@/api/client/authClient");

const COOKIE = "better-auth.session_token=session-a";

let mockStoredCookie;
let mockHostUri;

jest.mock("expo-secure-store", () => ({
  getItem: () => null,
  setItem: () => {},
  getItemAsync: async (key) => (key === "lifepoints_cookie" ? mockStoredCookie : null),
  setItemAsync: async () => {},
  deleteItemAsync: async () => {}
}));

// Ohne App-Manifest kennt expo-linking das Schema nicht; das Plugin baut damit nur den expo-origin-Header
jest.mock("expo-linking", () => ({ createURL: (path) => `lifepoints://${path}` }));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { hostUri: mockHostUri };
    }
  }
}));

const originalFetch = global.fetch;
const originalApiUrl = process.env.EXPO_PUBLIC_API_URL;
const originalLocation = Object.getOwnPropertyDescriptor(window, "location");

const mockFetch = jest.fn();

const load = ({ os, envUrl, webHostname, hostUri }) => {
  if (envUrl) process.env.EXPO_PUBLIC_API_URL = envUrl;
  else delete process.env.EXPO_PUBLIC_API_URL;
  if (webHostname) {
    Object.defineProperty(window, "location", { value: { hostname: webHostname }, configurable: true, writable: true });
  }
  mockHostUri = hostUri;

  // Kein isolateModules: react-native lädt Platform erst beim Zugriff nach, dann schon außerhalb der Isolierung
  jest.resetModules();
  require("react-native").Platform.OS = os;
  return { ...require("./config"), ...require("./authClient"), ...require("./api") };
};

// Letzte Anfrage in einheitlicher Form (Adresse, credentials, Cookie-Header)
const lastRequest = () => {
  const [url, init] = mockFetch.mock.calls.at(-1);
  return { url: String(url), credentials: init.credentials, cookie: new Headers(init.headers).get("cookie") };
};

describe("Verbindung zum Backend", () => {
  beforeEach(() => {
    mockStoredCookie = JSON.stringify({ "better-auth.session_token": { value: "session-a", expires: null } });
    mockFetch.mockReset();
    mockFetch.mockImplementation(() =>
      Promise.resolve(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }))
    );
    // better-auth übernimmt fetch beim Erzeugen des Clients, die Attrappe muss also vor load() stehen
    global.fetch = (...args) => mockFetch(...args);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalApiUrl === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = originalApiUrl;
    if (originalLocation) Object.defineProperty(window, "location", originalLocation);
    else delete window.location;
  });

  // Deckt ab: EXPO_PUBLIC_API_URL gewinnt gegen die Adresse des Dev-Servers, better-auth liegt daneben ohne /api/v1
  // Ablauf: Variable setzen, Module laden, beide Adressen exakt vergleichen
  it.each(["web", "ios", "android"])("nimmt auf %s die Adresse aus EXPO_PUBLIC_API_URL", (os) => {
    const { API_URL, AUTH_BASE_URL } = load({
      os,
      envUrl: "https://api.example.com/api/v1",
      webHostname: "192.168.0.10",
      hostUri: "192.168.0.20:8081"
    });

    expect(API_URL).toBe("https://api.example.com/api/v1");
    expect(AUTH_BASE_URL).toBe("https://api.example.com");
  });

  // Deckt ab: Auch mit Schrägstrich am Ende der Variable bleibt /api/v1 nicht in der better-auth-Adresse
  it("entfernt /api/v1/ mit Schrägstrich am Ende aus der better-auth-Adresse", () => {
    const { AUTH_BASE_URL } = load({ os: "web", envUrl: "https://api.example.com/api/v1/" });

    expect(AUTH_BASE_URL).toBe("https://api.example.com");
  });

  // Deckt ab: Ohne Variable findet die App das Backend auf dem Rechner des Dev-Servers
  // Ablauf: Web mit Host der Seite, native mit Host von Metro, der jeweils andere Host darf nicht gewinnen
  it.each([
    ["web", "http://192.168.0.10:6767"],
    ["ios", "http://192.168.0.20:6767"],
    ["android", "http://192.168.0.20:6767"]
  ])("leitet die Adresse auf %s ohne EXPO_PUBLIC_API_URL ab", (os, base) => {
    const { API_URL, AUTH_BASE_URL } = load({ os, webHostname: "192.168.0.10", hostUri: "192.168.0.20:8081" });

    expect(API_URL).toBe(`${base}/api/v1`);
    expect(AUTH_BASE_URL).toBe(base);
  });

  // Deckt ab: Die Web-App bleibt angemeldet, weil der Browser sein Cookie mitschickt (credentials "include").
  // Native Apps schicken das Cookie aus dem SecureStore als Header und nie zusätzlich das des Systems ("omit").
  // Ablauf: einen eigenen API-Aufruf und die Session-Abfrage von better-auth senden, fetch-Argumente prüfen
  it.each([
    ["web", "include", null],
    ["ios", "omit", COOKIE],
    ["android", "omit", COOKIE]
  ])("schickt die Session auf %s mit credentials %s", async (os, credentials, cookie) => {
    const { apiRequest, authClient } = load({ os, envUrl: "https://api.example.com/api/v1" });

    await apiRequest("/me");
    expect(lastRequest()).toEqual({
      url: "https://api.example.com/api/v1/me",
      credentials,
      cookie: cookie && expect.stringContaining(cookie)
    });

    await authClient.getSession();
    expect(lastRequest()).toEqual({
      url: "https://api.example.com/api/auth/get-session",
      credentials,
      cookie: cookie && expect.stringContaining(cookie)
    });
  });
});
