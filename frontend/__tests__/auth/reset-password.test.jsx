import { fireEvent, render, userEvent } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";

import { authClient } from "@/api/client/authClient";
import { clearLocalSession } from "@/api/client/session";
import ResetPasswordScreen from "@/app/auth/reset-password";
import useStore from "@/store/useStore";
import { expectNoNavigation } from "@/test/expectNoNavigation";

jest.mock("@/api/client/session", () => ({
  clearLocalSession: jest.fn()
}));

const setup = async () => {
  const utils = await render(<ResetPasswordScreen />);
  const passwordInputs = utils.getAllByPlaceholderText(/password/i);
  return {
    ...utils,
    passwordInput: passwordInputs[0],
    repeatPasswordInput: passwordInputs[1],
    saveButton: utils.getByRole("button", { name: /save password/i })
  };
};

const fillAndSubmit = async ({ passwordInput, repeatPasswordInput, saveButton }) => {
  await fireEvent.changeText(passwordInput, "Password123!");
  await fireEvent.changeText(repeatPasswordInput, "Password123!");
  await fireEvent.press(saveButton);
};

describe("ResetPasswordScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useLocalSearchParams.mockReturnValue({ token: "valid-token" });
    useStore.setState({ isAuthenticated: false });
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    useStore.setState({ isAuthenticated: false });
    jest.restoreAllMocks();
  });

  it("should offer a new link if the link already arrived invalid", async () => {
    useLocalSearchParams.mockReturnValue({ error: "INVALID_TOKEN" });
    const { saveButton, getByRole } = await setup();
    expect(saveButton).toBeDisabled();
    expect(getByRole("button", { name: /request a new link/i })).toBeTruthy();
  });

  it("should show the success on the screen without redirecting", async () => {
    const utils = await setup();
    await fillAndSubmit(utils);

    expect(await utils.findByText("You can now log in with your new password.")).toBeTruthy();
    expect(authClient.resetPassword).toHaveBeenCalledWith({ newPassword: "Password123!", token: "valid-token" });
    expectNoNavigation(router);

    await fireEvent.press(utils.getByRole("button", { name: /back to login/i }));
    expect(router.replace).toHaveBeenCalledWith("/auth/login");
  });

  it("should switch to the invalid-link state if the backend rejects the token", async () => {
    authClient.resetPassword.mockResolvedValueOnce({ data: null, error: { code: "INVALID_TOKEN", status: 400 } });
    const utils = await setup();
    await fillAndSubmit(utils);

    expect(await utils.findByRole("button", { name: /request a new link/i })).toBeTruthy();
    expect(utils.getByText("The link is invalid or has expired.")).toBeTruthy();
    expect(utils.getByRole("button", { name: /save password/i })).toBeDisabled();
  });

  it("should explain that the old password cannot be reused and keep the form", async () => {
    authClient.resetPassword.mockResolvedValueOnce({ data: null, error: { code: "PASSWORD_REUSED", status: 400 } });
    const utils = await setup();
    // userEvent löst nur an nativen Elementen aus, fireEvent fände die Handler auch in den Props von AppInput/AppButton
    const user = userEvent.setup();
    await user.type(utils.passwordInput, "Password123!");
    await user.type(utils.repeatPasswordInput, "Password123!");
    await user.press(utils.saveButton);

    expect(await utils.findByText("Your new password must be different from your old one.")).toBeTruthy();
    expect(utils.queryByRole("button", { name: /request a new link/i })).toBeNull();
    // Das Formular bleibt ausgefüllt und lässt sich weiter bearbeiten
    expect(utils.passwordInput).toHaveDisplayValue("Password123!");
    expect(utils.repeatPasswordInput).toHaveDisplayValue("Password123!");

    // Verschwindet, sobald ein anderes Passwort eingegeben wird
    await fireEvent.changeText(utils.passwordInput, "Another123!");
    expect(utils.queryByText("Your new password must be different from your old one.")).toBeNull();
  });

  it("should show other errors inline", async () => {
    authClient.resetPassword.mockResolvedValueOnce({ data: null, error: { status: 429 } });
    const utils = await setup();
    await fillAndSubmit(utils);

    expect(await utils.findByText("Too many attempts. Please wait a moment and try again.")).toBeTruthy();
    expect(utils.queryByRole("button", { name: /request a new link/i })).toBeNull();
  });

  it("should show an inline error if the request fails", async () => {
    authClient.resetPassword.mockRejectedValueOnce(new Error("Network Error"));
    const utils = await setup();
    await fillAndSubmit(utils);

    expect(await utils.findByText("Something went wrong. Please try again.")).toBeTruthy();
  });

  // Ticket 263: Reset-Link, während man noch eingeloggt ist
  describe("eingeloggt", () => {
    beforeEach(() => {
      useStore.setState({ isAuthenticated: true });
    });

    it("should end the session after a successful reset and still show the success", async () => {
      const utils = await setup();
      await fillAndSubmit(utils);

      expect(await utils.findByText("You can now log in with your new password.")).toBeTruthy();
      expect(authClient.signOut).toHaveBeenCalledTimes(1);
      expect(clearLocalSession).toHaveBeenCalledTimes(1);
      expect(authClient.signOut.mock.invocationCallOrder[0]).toBeLessThan(
        clearLocalSession.mock.invocationCallOrder[0]
      );
      expectNoNavigation(router);
    });

    it("should clear the local session even if signing out fails", async () => {
      jest.spyOn(console, "warn").mockImplementation(() => {});
      authClient.signOut.mockRejectedValueOnce(new Error("Network Error"));
      const utils = await setup();
      await fillAndSubmit(utils);

      expect(await utils.findByText("You can now log in with your new password.")).toBeTruthy();
      expect(clearLocalSession).toHaveBeenCalledTimes(1);
    });

    it("should keep the session if the reset fails", async () => {
      authClient.resetPassword.mockResolvedValueOnce({ data: null, error: { code: "INVALID_TOKEN", status: 400 } });
      const utils = await setup();
      await fillAndSubmit(utils);

      expect(await utils.findByText("The link is invalid or has expired.")).toBeTruthy();
      expect(authClient.signOut).not.toHaveBeenCalled();
      expect(clearLocalSession).not.toHaveBeenCalled();
    });

    it("should explain how to get a new link and offer the way back instead of the forgot-password link", async () => {
      useLocalSearchParams.mockReturnValue({ error: "INVALID_TOKEN" });
      const utils = await setup();

      expect(utils.queryByRole("button", { name: /request a new link/i })).toBeNull();
      expect(utils.getByText('To request a new link, log out and choose "Forgot password?".')).toBeTruthy();

      await fireEvent.press(utils.getByRole("button", { name: /back to the app/i }));
      expect(router.replace).toHaveBeenCalledWith("/home");
    });
  });
});
