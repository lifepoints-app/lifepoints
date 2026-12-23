import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, userEvent, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import { authClient } from "@/api/client/authClient";
import LoginScreen from "@/app/auth/login";
import { expectNoNavigation } from "@/test/expectNoNavigation";

const mockLogin = jest.fn();

jest.mock("@/store/useStore", () => {
  const store = jest.fn(() => ({
    login: mockLogin
  }));
  store.getState = () => ({
    login: mockLogin
  });
  return {
    __esModule: true,
    default: store
  };
});

const setup = async () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false }
    }
  });

  const utils = await render(
    <QueryClientProvider client={queryClient}>
      <LoginScreen />
    </QueryClientProvider>
  );

  return {
    ...utils,
    mailInput: utils.getByPlaceholderText(/mail/i),
    passwordInput: utils.getByPlaceholderText(/password/i),
    loginButton: utils.getByRole("button", { name: /log in/i })
  };
};

const fillAndSubmitForm = async (mailInput, passwordInput, loginButton) => {
  await fireEvent.changeText(mailInput, "test@test.test");
  await fireEvent.changeText(passwordInput, "Password123!");
  await fireEvent.press(loginButton);
};

describe("LoginScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should render the elements correctly", async () => {
    const { mailInput, passwordInput, loginButton } = await setup();

    expect(mailInput).toBeTruthy();
    expect(passwordInput).toBeTruthy();
    expect(loginButton).toBeDisabled();
  });

  it("should enable login button if the inputs contain text", async () => {
    const { mailInput, passwordInput, loginButton } = await setup();

    await fireEvent.changeText(mailInput, "test@test.test");
    expect(loginButton).toBeDisabled();
    await fireEvent.changeText(passwordInput, "Password123!");
    expect(loginButton).toBeEnabled();
  });

  // Deckt ab: Login setzt nur den Status, die Umleitung nach /home übernimmt der Guard im Root-Layout (keine doppelte Navigation)
  // Ablauf: gültige Daten absenden, signIn und login() aufgerufen, keine Navigation
  it("should successfully log in with valid credentials", async () => {
    const { mailInput, passwordInput, loginButton } = await setup();
    await fillAndSubmitForm(mailInput, passwordInput, loginButton);

    await waitFor(() => {
      expect(authClient.signIn.email).toHaveBeenCalledWith({ email: "test@test.test", password: "Password123!" });
      expect(mockLogin).toHaveBeenCalledTimes(1);
    });
    expectNoNavigation(router);
  });

  // Deckt ab: Ein neues Konto (onboardingCompletedAt null) kommt nach dem ersten Login ins Onboarding,
  // ein bestehendes direkt nach Home (der Guard entscheidet anhand von needsOnboarding)
  it.each([
    ["neues Konto", null, true],
    ["Onboarding erledigt", "2026-12-01T10:00:00.000Z", false]
  ])("should pass the onboarding status of the account to the store (%s)", async (_label, completedAt, expected) => {
    authClient.signIn.email.mockResolvedValueOnce({
      data: { user: { id: "user-1", onboardingCompletedAt: completedAt } },
      error: null
    });
    const { mailInput, passwordInput, loginButton } = await setup();
    // userEvent löst nur an nativen Elementen aus, fireEvent fände den Handler auch in den Props von AppButton
    const user = userEvent.setup();
    await user.type(mailInput, "test@test.test");
    await user.type(passwordInput, "Password123!");
    await user.press(loginButton);

    // Genau ein Aufruf: ein zweiter könnte den Onboarding-Status wieder überschreiben
    await waitFor(() => expect(mockLogin.mock.calls).toEqual([[{ needsOnboarding: expected }]]));
  });

  it("should open the email verification screen if the email is not confirmed yet", async () => {
    authClient.signIn.email.mockResolvedValueOnce({ data: null, error: { code: "EMAIL_NOT_VERIFIED", status: 403 } });
    const { mailInput, passwordInput, loginButton } = await setup();
    await fillAndSubmitForm(mailInput, passwordInput, loginButton);

    await waitFor(() => {
      expect(router.push).toHaveBeenCalledWith({
        pathname: "/auth/email-verification",
        params: { email: "test@test.test" }
      });
      expect(mockLogin).not.toHaveBeenCalled();
    });
  });

  // Deckt ab: Autovervollständigung hängt oft ein Leerzeichen an die Adresse; im Passwort zählt es dagegen mit
  it("should ignore spaces around the email but keep them in the password", async () => {
    authClient.signIn.email.mockResolvedValueOnce({ data: null, error: { code: "EMAIL_NOT_VERIFIED", status: 403 } });
    const { mailInput, passwordInput, loginButton } = await setup();
    await fireEvent.changeText(mailInput, " test@test.test ");
    await fireEvent.changeText(passwordInput, " Password 123! ");
    await fireEvent.press(loginButton);

    // Auch der nächste Screen schickt die Mail an diese Adresse
    await waitFor(() =>
      expect(router.push.mock.calls).toEqual([
        [{ pathname: "/auth/email-verification", params: { email: "test@test.test" } }]
      ])
    );
    expect(authClient.signIn.email.mock.calls).toEqual([[{ email: "test@test.test", password: " Password 123! " }]]);
  });

  it("should show an inline error on wrong credentials", async () => {
    authClient.signIn.email.mockResolvedValueOnce({
      data: null,
      error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 }
    });
    const { mailInput, passwordInput, loginButton, findByText } = await setup();
    await fillAndSubmitForm(mailInput, passwordInput, loginButton);

    expect(await findByText("Invalid email or password.")).toBeTruthy();
    expect(mockLogin).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("should show an inline error if the request fails", async () => {
    authClient.signIn.email.mockRejectedValueOnce(new Error("Network Error"));
    const { mailInput, passwordInput, loginButton, findByText } = await setup();
    await fillAndSubmitForm(mailInput, passwordInput, loginButton);

    expect(await findByText("Something went wrong. Please try again.")).toBeTruthy();
  });

  it("should clear the error once the user edits the input", async () => {
    authClient.signIn.email.mockResolvedValueOnce({
      data: null,
      error: { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 }
    });
    const { mailInput, passwordInput, loginButton, findByText, queryByText } = await setup();
    await fillAndSubmitForm(mailInput, passwordInput, loginButton);
    await findByText("Invalid email or password.");

    await fireEvent.changeText(passwordInput, "Another123!");

    expect(queryByText("Invalid email or password.")).toBeNull();
  });
});
