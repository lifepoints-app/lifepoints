import { act, fireEvent, render } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";

import { authClient } from "@/api/client/authClient";
import EmailVerification from "@/app/auth/email-verification";

const RESEND = /resend email/i;

const setup = async () => {
  const utils = await render(<EmailVerification />);
  return { ...utils, resendButton: utils.getByRole("button", { name: RESEND }) };
};

const RESEND_LOCK_SECONDS = 30;

// Jede Sekunde ein eigenes act: Erst nach dem Rendern startet der Timer für die nächste Sekunde
const waitSeconds = async (seconds) => {
  for (let i = 0; i < seconds; i += 1) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
};

// Der Button "Resend email" ist erst nach dem 30-Sekunden-Timer aktiv
const waitForTimer = () => waitSeconds(RESEND_LOCK_SECONDS);

describe("EmailVerification", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    useLocalSearchParams.mockReturnValue({ email: "test@test.test" });
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  // Ablauf: direkt nach dem Öffnen, nach 29 s und 1 ms vor Ablauf der 30 s noch gesperrt, danach frei
  it("should keep the resend button disabled until the timer has run out", async () => {
    const { resendButton } = await setup();
    expect(resendButton).toBeDisabled();

    await waitSeconds(RESEND_LOCK_SECONDS - 1);
    expect(resendButton).toBeDisabled();

    await act(async () => {
      jest.advanceTimersByTime(999);
    });
    expect(resendButton).toBeDisabled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(resendButton).toBeEnabled();
  });

  // Deckt ab: Auch der Link in der erneut gesendeten Bestätigungsmail führt zum Login in der App
  // Ablauf: Timer abwarten, erneut senden, Bestätigung sichtbar, exakter callbackURL, Button wieder gesperrt
  it("should show a confirmation after resending", async () => {
    const { resendButton, findByText } = await setup();
    await waitForTimer();
    await fireEvent.press(resendButton);

    expect(await findByText("We've sent you a new verification email.")).toBeTruthy();
    expect(authClient.sendVerificationEmail).toHaveBeenCalledWith({
      email: "test@test.test",
      callbackURL: "lifepoints://auth/login"
    });
    // Timer läuft wieder, erneutes Senden erst später
    expect(resendButton).toBeDisabled();
  });

  it("should show the mapped error if the backend rejects the request", async () => {
    authClient.sendVerificationEmail.mockResolvedValueOnce({ data: null, error: { status: 429 } });
    const { resendButton, findByText, queryByText } = await setup();
    await waitForTimer();
    await fireEvent.press(resendButton);

    expect(await findByText("Too many attempts. Please wait a moment and try again.")).toBeTruthy();
    expect(queryByText("We've sent you a new verification email.")).toBeNull();
  });

  it("should show a generic error if the request fails", async () => {
    authClient.sendVerificationEmail.mockRejectedValueOnce(new Error("Network Error"));
    const { resendButton, findByText } = await setup();
    await waitForTimer();
    await fireEvent.press(resendButton);

    expect(await findByText("Something went wrong. Please try again.")).toBeTruthy();
  });

  it("should go to the login screen", async () => {
    const { getByRole } = await setup();
    await fireEvent.press(getByRole("button", { name: /confirmed – go to login/i }));
    expect(router.replace).toHaveBeenCalledWith("/auth/login");
  });
});
