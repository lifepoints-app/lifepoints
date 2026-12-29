import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import { authClient } from "@/api/client/authClient";
import { clearLocalSession } from "@/api/client/session";
import SettingsScreen from "@/app/setting";
import { expectNoNavigation } from "@/test/expectNoNavigation";

jest.mock("@/api/client/session", () => ({ clearLocalSession: jest.fn() }));

// Ticket: Statuswechsel ohne eigene Navigation (Logout → Guard leitet zum Login)
describe("SettingsScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // Deckt ab: Logout meldet beim Backend ab, verwirft die lokale Session und navigiert nicht selbst
  // Ablauf: "Log out" drücken, signOut und clearLocalSession aufgerufen, keine Navigation
  it("Logout verwirft die Session ohne eigene Navigation", async () => {
    const { getByRole } = await render(<SettingsScreen />);
    await fireEvent.press(getByRole("button", { name: "Log out" }));

    await waitFor(() => expect(clearLocalSession).toHaveBeenCalledTimes(1));
    expect(authClient.signOut).toHaveBeenCalled();
    expectNoNavigation(router);
  });

  // Deckt ab: Auch wenn das Backend beim Logout scheitert, wird lokal abgemeldet (ohne eigene Navigation)
  // Ablauf: signOut wirft bzw. liefert Fehler, "Log out" drücken, clearLocalSession aufgerufen, kein router.replace
  it.each([
    ["Netzwerkfehler", () => authClient.signOut.mockRejectedValueOnce(new Error("offline"))],
    ["Serverfehler", () => authClient.signOut.mockResolvedValueOnce({ data: null, error: { status: 500 } })]
  ])("Logout bei %s meldet lokal ab", async (_label, arrange) => {
    arrange();
    const { getByRole } = await render(<SettingsScreen />);
    await fireEvent.press(getByRole("button", { name: "Log out" }));

    await waitFor(() => expect(clearLocalSession).toHaveBeenCalledTimes(1));
    expect(router.replace).not.toHaveBeenCalled();
  });
});
