import deAuth from "../../../public/locales/de/auth.json";
import enAuth from "../../../public/locales/en/auth.json";

// Der globale Mock (jest.setup.js) ersetzt authClient.js, hier wird das echte Modul geprüft.
const { authErrorKey } = jest.requireActual("./authClient");

const GENERIC = "Something went wrong. Please try again.";
const RATE_LIMIT = "Too many attempts. Please wait a moment and try again.";

// Deckt ab: Jeder Fehlercode von better-auth führt zur passenden Meldung in Login, Registrierung,
// Passwort-Reset und Sicherheitseinstellungen
// Ablauf: Fehler übersetzen, Schlüssel exakt vergleichen, Text ist in beiden Sprachen vorhanden
describe("authErrorKey", () => {
  it.each([
    ["INVALID_EMAIL_OR_PASSWORD", "Invalid email or password."],
    ["INVALID_EMAIL", "Please enter a valid email address."],
    ["EMAIL_NOT_VERIFIED", "Please confirm your email address first."],
    ["USER_ALREADY_EXISTS", "An account with this email already exists."],
    ["USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", "An account with this email already exists."],
    ["USERNAME_IS_ALREADY_TAKEN", "Username is already taken."],
    ["USERNAME_IS_ALREADY_TAKEN_PLEASE_TRY_ANOTHER", "Username is already taken."],
    ["INVALID_USERNAME", "Invalid username."],
    ["USERNAME_TOO_SHORT", "Invalid username."],
    ["USERNAME_TOO_LONG", "Invalid username."],
    ["INVALID_PASSWORD", "Wrong password."],
    ["PASSWORD_TOO_SHORT", "min. length of 8 characters"],
    ["INVALID_TOKEN", "The link is invalid or has expired."],
    ["PASSWORD_REUSED", "Your new password must be different from your old one."]
  ])("übersetzt %s", (code, expected) => {
    const key = authErrorKey({ code, status: 400 });

    expect(key).toBe(expected);
    expect(deAuth[key]).toBeTruthy();
    expect(enAuth[key]).toBeTruthy();
  });

  it.each([
    ["Status 429 ohne Fehlercode", { status: 429 }, RATE_LIMIT],
    ["unbekannter Fehlercode", { code: "FAILED_TO_CREATE_USER", status: 422 }, GENERIC],
    ["Serverfehler ohne Fehlercode", { status: 500 }, GENERIC],
    ["kein Fehlerobjekt", undefined, GENERIC]
  ])("%s", (_label, error, expected) => {
    const key = authErrorKey(error);

    expect(key).toBe(expected);
    expect(deAuth[key]).toBeTruthy();
    expect(enAuth[key]).toBeTruthy();
  });
});
