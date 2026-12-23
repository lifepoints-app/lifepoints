import { fireEvent, render } from "@testing-library/react-native";
import { router } from "expo-router";

import { authClient } from "@/api/client/authClient";
import { clearLocalSession } from "@/api/client/session";
import SecurityScreen from "@/app/setting/security";

jest.mock("@/api/client/session", () => ({ clearLocalSession: jest.fn() }));

const setup = async () => {
  const utils = await render(<SecurityScreen />);
  const [current, next, confirm] = utils.getAllByPlaceholderText("••••••••");
  return { ...utils, current, next, confirm, updateButton: utils.getByRole("button", { name: "Update Password" }) };
};

describe("SecurityScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("blocks the current password as the new one before calling the backend", async () => {
    const { current, next, confirm, updateButton, getByText } = await setup();
    await fireEvent.changeText(current, "sehr-geheim-123");
    await fireEvent.changeText(next, "sehr-geheim-123");
    await fireEvent.changeText(confirm, "sehr-geheim-123");

    expect(getByText("auth:Your new password must be different from your old one.")).toBeTruthy();
    expect(updateButton).toBeDisabled();
    expect(authClient.changePassword).not.toHaveBeenCalled();
  });

  it("shows success inline after changing the password", async () => {
    const { current, next, confirm, updateButton, findByText } = await setup();
    await fireEvent.changeText(current, "sehr-geheim-123");
    await fireEvent.changeText(next, "ganz-neu-456");
    await fireEvent.changeText(confirm, "ganz-neu-456");
    await fireEvent.press(updateButton);

    expect(authClient.changePassword).toHaveBeenCalledWith({
      currentPassword: "sehr-geheim-123",
      newPassword: "ganz-neu-456",
      revokeOtherSessions: true
    });
    expect(await findByText("Your password has been updated.")).toBeTruthy();
  });

  it("shows backend and network errors inline", async () => {
    authClient.changePassword.mockResolvedValueOnce({ data: null, error: { code: "INVALID_PASSWORD", status: 400 } });
    const utils = await setup();
    await fireEvent.changeText(utils.current, "falsch");
    await fireEvent.changeText(utils.next, "ganz-neu-456");
    await fireEvent.changeText(utils.confirm, "ganz-neu-456");
    await fireEvent.press(utils.updateButton);
    expect(await utils.findByText("auth:Wrong password.")).toBeTruthy();

    authClient.changePassword.mockRejectedValueOnce(new Error("offline"));
    await fireEvent.changeText(utils.confirm, "ganz-neu-456");
    await fireEvent.press(utils.updateButton);
    expect(await utils.findByText("auth:Something went wrong. Please try again.")).toBeTruthy();
  });

  it("asks for the current password before deleting the account", async () => {
    const { getByRole, getByText } = await setup();
    await fireEvent.press(getByRole("button", { name: "Permanently delete account" }));

    expect(getByText("Please enter your current password above to delete your account.")).toBeTruthy();
    expect(authClient.deleteUser).not.toHaveBeenCalled();
  });

  // Deckt ab: Konto löschen setzt nur den Status (clearLocalSession), die Umleitung zum Login übernimmt der Guard
  // Ablauf: Passwort eingeben, löschen bestätigen, deleteUser und clearLocalSession aufgerufen, kein router.replace
  it("confirms inline, deletes the account and clears the local session", async () => {
    const { current, getByRole, findByRole } = await setup();
    await fireEvent.changeText(current, "sehr-geheim-123");
    await fireEvent.press(getByRole("button", { name: "Permanently delete account" }));

    await fireEvent.press(await findByRole("button", { name: "Delete forever" }));

    expect(authClient.deleteUser).toHaveBeenCalledWith({ password: "sehr-geheim-123" });
    expect(clearLocalSession).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("can cancel the delete confirmation", async () => {
    const { current, getByRole, findByRole, queryByRole } = await setup();
    await fireEvent.changeText(current, "sehr-geheim-123");
    await fireEvent.press(getByRole("button", { name: "Permanently delete account" }));
    await fireEvent.press(await findByRole("button", { name: "Cancel" }));

    expect(queryByRole("button", { name: "Delete forever" })).toBeNull();
    expect(authClient.deleteUser).not.toHaveBeenCalled();
  });

  it("closes the delete confirmation when the current password changes", async () => {
    const { current, getByRole, findByRole, queryByRole } = await setup();
    await fireEvent.changeText(current, "sehr-geheim-123");
    await fireEvent.press(getByRole("button", { name: "Permanently delete account" }));
    await findByRole("button", { name: "Delete forever" });

    await fireEvent.changeText(current, "");

    expect(queryByRole("button", { name: "Delete forever" })).toBeNull();
    expect(authClient.deleteUser).not.toHaveBeenCalled();
  });

  it("keeps the confirmation open and shows the error when deleting fails", async () => {
    authClient.deleteUser.mockResolvedValueOnce({ data: null, error: { code: "INVALID_PASSWORD", status: 400 } });
    const { current, getByRole, findByRole, findByText } = await setup();
    await fireEvent.changeText(current, "falsch");
    await fireEvent.press(getByRole("button", { name: "Permanently delete account" }));
    await fireEvent.press(await findByRole("button", { name: "Delete forever" }));

    expect(await findByText("auth:Wrong password.")).toBeTruthy();
    expect(getByRole("button", { name: "Delete forever" })).toBeEnabled();
    expect(clearLocalSession).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
