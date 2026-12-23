import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import { authClient } from "@/api/client/authClient";
import RegisterScreen from "@/app/auth/register";

const setup = async () => {
  const utils = await render(<RegisterScreen />);

  const passwordInputs = utils.getAllByPlaceholderText(/password/i);

  return {
    ...utils,
    nameInput: utils.getByPlaceholderText(/username/i),
    mailInput: utils.getByPlaceholderText(/mail/i),
    passwordInput: passwordInputs[0],
    repeatPasswordInput: passwordInputs[1],
    registerButton: utils.getByRole("button", { name: /register/i })
  };
};

describe("RegisterScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should render all elements correctly", async () => {
    const { nameInput, mailInput, passwordInput, repeatPasswordInput, registerButton } = await setup();
    expect(nameInput).toBeTruthy();
    expect(mailInput).toBeTruthy();
    expect(passwordInput).toBeTruthy();
    expect(repeatPasswordInput).toBeTruthy();
    expect(registerButton).toBeDisabled();
  });

  it("should keep the register button disabled for an invalid username", async () => {
    const { nameInput, mailInput, passwordInput, repeatPasswordInput, registerButton } = await setup();
    await fireEvent.changeText(nameInput, "ab");
    await fireEvent.changeText(mailInput, "test@test.test");
    await fireEvent.changeText(passwordInput, "Password123!");
    await fireEvent.changeText(repeatPasswordInput, "Password123!");
    expect(registerButton).toBeDisabled();
  });

  it("should enable register button if form is filled correctly", async () => {
    const { nameInput, mailInput, passwordInput, repeatPasswordInput, registerButton } = await setup();
    await fireEvent.changeText(nameInput, "TestUser");
    await fireEvent.changeText(mailInput, "test@test.test");
    expect(registerButton).toBeDisabled();
    await fireEvent.changeText(passwordInput, "weakPW");
    expect(registerButton).toBeDisabled();
    await fireEvent.changeText(passwordInput, "Password123!");
    expect(registerButton).toBeDisabled();
    await fireEvent.changeText(repeatPasswordInput, "Password");
    expect(registerButton).toBeDisabled();
    await fireEvent.changeText(repeatPasswordInput, "Password123!");
    expect(registerButton).toBeEnabled();
  });

  // Deckt ab: Registrierung mit den eingegebenen Daten; der Link in der Bestätigungsmail führt zum Login in der App
  // Ablauf: gültige Daten absenden, signUp mit exaktem callbackURL aufgerufen, weiter zur E-Mail-Bestätigung
  it("should successfully register with valid credentials", async () => {
    const { nameInput, mailInput, passwordInput, repeatPasswordInput, registerButton } = await setup();
    await fireEvent.changeText(nameInput, "TestUser");
    await fireEvent.changeText(mailInput, "test@test.test");
    await fireEvent.changeText(passwordInput, "Password123!");
    await fireEvent.changeText(repeatPasswordInput, "Password123!");
    await fireEvent.press(registerButton);
    await waitFor(() => {
      expect(authClient.signUp.email).toHaveBeenCalledWith({
        email: "test@test.test",
        password: "Password123!",
        name: "TestUser",
        username: "TestUser",
        callbackURL: "lifepoints://auth/login"
      });
      expect(router.replace).toHaveBeenCalledWith({
        pathname: "/auth/email-verification",
        params: { email: "test@test.test" }
      });
    });
  });

  const fillAndSubmit = async ({ nameInput, mailInput, passwordInput, repeatPasswordInput, registerButton }) => {
    await fireEvent.changeText(nameInput, "TestUser");
    await fireEvent.changeText(mailInput, "test@test.test");
    await fireEvent.changeText(passwordInput, "Password123!");
    await fireEvent.changeText(repeatPasswordInput, "Password123!");
    await fireEvent.press(registerButton);
  };

  it("should show an inline error at the email field if the email is already registered", async () => {
    authClient.signUp.email.mockResolvedValueOnce({ data: null, error: { code: "USER_ALREADY_EXISTS", status: 422 } });
    const utils = await setup();
    await fillAndSubmit(utils);

    expect(await utils.findByText("An account with this email already exists.")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();

    // Verschwindet, sobald die E-Mail geändert wird
    await fireEvent.changeText(utils.mailInput, "other@test.test");
    expect(utils.queryByText("An account with this email already exists.")).toBeNull();
  });

  it("should show an inline error at the username field if the username is taken", async () => {
    authClient.signUp.email.mockResolvedValueOnce({
      data: null,
      error: { code: "USERNAME_IS_ALREADY_TAKEN", status: 400 }
    });
    const utils = await setup();
    await fillAndSubmit(utils);

    expect(await utils.findByText("Username is already taken.")).toBeTruthy();

    // Eine Änderung an der E-Mail lässt den Fehler am Benutzernamen stehen
    await fireEvent.changeText(utils.mailInput, "other@test.test");
    expect(utils.queryByText("Username is already taken.")).toBeTruthy();
    await fireEvent.changeText(utils.nameInput, "OtherUser");
    expect(utils.queryByText("Username is already taken.")).toBeNull();
  });

  it("should show a general inline error if the request fails", async () => {
    authClient.signUp.email.mockRejectedValueOnce(new Error("Network Error"));
    const utils = await setup();
    await fillAndSubmit(utils);

    expect(await utils.findByText("Something went wrong. Please try again.")).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
