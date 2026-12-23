import { Platform } from "react-native";

// Echter better-auth-Client mit dem Expo-Plugin statt des globalen Mocks aus jest.setup.js:
// geprüft wird das Verhalten der gepinnten better-auth-Version, nicht unser Mock.
jest.unmock("@/api/client/authClient");

// SecureStore als Speicher im Arbeitsspeicher, damit sich das gespeicherte Cookie auslesen lässt
const mockSecureStore = new Map();
jest.mock("expo-secure-store", () => ({
  getItem: (key) => mockSecureStore.get(key) ?? null,
  setItem: (key, value) => mockSecureStore.set(key, value),
  getItemAsync: async (key) => mockSecureStore.get(key) ?? null,
  setItemAsync: async (key, value) => {
    mockSecureStore.set(key, value);
  },
  deleteItemAsync: async (key) => {
    mockSecureStore.delete(key);
  }
}));

// Ohne App-Manifest kennt expo-linking das Schema nicht; das Plugin baut damit nur den expo-origin-Header
jest.mock("expo-linking", () => ({
  createURL: (path) => `lifepoints://${String(path).replace(/^\//, "")}`
}));

// better-auth übernimmt fetch beim Erzeugen des Clients: die Attrappe muss vor dem require stehen
const originalFetch = global.fetch;
const mockFetch = jest.fn();
global.fetch = (...args) => mockFetch(...args);

const { appLink, authClient } = require("./authClient");

const jsonResponse = (body, headers = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });

// Backend-Attrappe mit Netz: Login setzt das Session-Cookie, alle anderen Aufrufe antworten leer
const onlineBackend = (url) => {
  if (String(url).endsWith("/sign-in/email")) {
    return Promise.resolve(
      jsonResponse(
        { token: "session-a", user: { id: "user-a" } },
        { "set-cookie": "better-auth.session_token=session-a; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800" }
      )
    );
  }
  if (String(url).endsWith("/sign-out")) return Promise.resolve(jsonResponse({ success: true }));
  return Promise.resolve(jsonResponse(null));
};

const signIn = async () => {
  mockFetch.mockImplementation(onlineBackend);
  await authClient.signIn.email({ email: "a@example.com", password: "geheim123" });
  expect(await authClient.getCookie()).toContain("better-auth.session_token=session-a");
};

// Deckt ab: Links in Bestätigungs- und Passwort-Mails behalten ihren Pfad; die Screen-Tests ersetzen appLink durch einen Mock
// Ablauf: echte Funktion mit den beiden Zielen der Mails aufrufen, Adresse exakt vergleichen
describe("appLink", () => {
  it.each([
    ["/auth/login", "lifepoints://auth/login"],
    ["/auth/reset-password", "lifepoints://auth/reset-password"]
  ])("öffnet %s in der App", (path, expected) => {
    expect(appLink(path)).toBe(expected);
  });
});

describe("authClient.signOut ohne Netz (natives Gerät)", () => {
  beforeEach(() => {
    mockSecureStore.clear();
    mockFetch.mockReset();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("läuft als native Plattform", () => {
    expect(Platform.OS).not.toBe("web");
  });

  // Deckt ab: Trello 265. Scheitert signOut() offline, darf das Session-Cookie nicht im SecureStore bleiben,
  // sonst meldet getSession() beim nächsten App-Start das alte Konto wieder an.
  // Ablauf: einloggen (Cookie gespeichert), Netz weg, signOut scheitert, Cookie ist trotzdem gelöscht
  it("löscht das gespeicherte Session-Cookie, auch wenn der Request scheitert", async () => {
    await signIn();

    mockFetch.mockImplementation(() => Promise.reject(new TypeError("Network request failed")));
    await authClient.signOut().catch(() => {});

    expect(await authClient.getCookie()).toBe("");
  });

  // Deckt ab: der Server bekommt beim Abmelden noch das Cookie, damit er die Session widerrufen kann
  // Ablauf: einloggen, signOut mit Netz, Request trägt das Cookie, danach ist es lokal gelöscht
  it("schickt das Cookie beim Abmelden noch mit und löscht es danach", async () => {
    await signIn();

    await authClient.signOut();

    const [, init] = mockFetch.mock.calls.find(([url]) => String(url).endsWith("/sign-out"));
    expect(new Headers(init.headers).get("cookie")).toContain("better-auth.session_token=session-a");
    expect(await authClient.getCookie()).toBe("");
  });
});
