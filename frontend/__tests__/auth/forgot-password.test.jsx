import { fireEvent, render } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";

import { authClient } from "@/api/client/authClient";
import ForgotPasswordScreen from "@/app/auth/forgot-password";
import { expectNoNavigation } from "@/test/expectNoNavigation";

const setup = async () => {
  const utils = await render(<ForgotPasswordScreen />);
  return {
    ...utils,
    mailInput: utils.getByPlaceholderText(/mail/i),
    sendButton: utils.getByRole("button", { name: /send link/i })
  };
};

describe("ForgotPasswordScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useLocalSearchParams.mockReturnValue({});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should prefill the email from the login screen", async () => {
    useLocalSearchParams.mockReturnValue({ email: "test@test.test" });
    const { mailInput } = await setup();
    expect(mailInput.props.value).toBe("test@test.test");
  });

  // Deckt ab: Der Link in der Passwort-Mail führt zum Screen für das neue Passwort; die Bestätigung bleibt auf dem Screen
  // Ablauf: E-Mail mit Leerzeichen absenden, exakter redirectTo, keine Navigation, "Back to login" führt zum Login
  it("should show the confirmation on the screen after sending", async () => {
    const { mailInput, sendButton, findByText, getByRole } = await setup();
    await fireEvent.changeText(mailInput, " test@test.test ");
    await fireEvent.press(sendButton);

    expect(await findByText("If an account exists for this email, we sent you a link.")).toBeTruthy();
    expect(authClient.requestPasswordReset).toHaveBeenCalledWith({
      email: "test@test.test",
      redirectTo: "lifepoints://auth/reset-password"
    });
    expectNoNavigation(router);

    await fireEvent.press(getByRole("button", { name: /back to login/i }));
    expect(router.replace).toHaveBeenCalledWith("/auth/login");
  });

  it("should show an inline error and stay on the form if the backend rejects the request", async () => {
    authClient.requestPasswordReset.mockResolvedValueOnce({ data: null, error: { status: 429 } });
    const { mailInput, sendButton, findByText, queryByText } = await setup();
    await fireEvent.changeText(mailInput, "test@test.test");
    await fireEvent.press(sendButton);

    expect(await findByText("Too many attempts. Please wait a moment and try again.")).toBeTruthy();
    expect(queryByText("If an account exists for this email, we sent you a link.")).toBeNull();

    await fireEvent.changeText(mailInput, "test@test.tes");
    expect(queryByText("Too many attempts. Please wait a moment and try again.")).toBeNull();
  });

  it("should show an inline error if the request fails", async () => {
    authClient.requestPasswordReset.mockRejectedValueOnce(new Error("Network Error"));
    const { mailInput, sendButton, findByText } = await setup();
    await fireEvent.changeText(mailInput, "test@test.test");
    await fireEvent.press(sendButton);

    expect(await findByText("Something went wrong. Please try again.")).toBeTruthy();
  });
});
