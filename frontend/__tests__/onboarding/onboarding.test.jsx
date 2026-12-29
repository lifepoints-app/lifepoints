import { fireEvent, render, within } from "@testing-library/react-native";
import { router } from "expo-router";

import OnboardingScreen from "@/app/onboarding";
import { expectNoNavigation } from "@/test/expectNoNavigation";

const mockSetNeedsOnboarding = jest.fn();
const mockSaveOnboarding = jest.fn();
let mockSlides;

jest.mock("@/store/useStore", () => {
  const state = () => ({ setNeedsOnboarding: mockSetNeedsOnboarding });
  const store = jest.fn((selector) => selector(state()));
  store.getState = state;
  return { __esModule: true, default: store };
});

jest.mock("@/api/profile/useCompleteOnboarding", () => ({
  useCompleteOnboarding: () => ({ mutate: mockSaveOnboarding })
}));

// Folienanzahl pro Test steuerbar: bei einer Folie zeigt der Button sofort "Let's go"
jest.mock("@/constants/OnboardingContent", () => ({
  get onboardingSlides() {
    return mockSlides;
  }
}));

const slide = (id) => ({ id, title: `Slide ${id}`, description: `Text ${id}`, icon: "🌍" });

// Onboarding nach dem ersten Login eines neuen Kontos: Statuswechsel ohne eigene Navigation (Guard leitet nach Home)
describe("OnboardingScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSlides = [slide("1"), slide("2"), slide("3")];
  });

  // Deckt ab: Onboarding liegt unter src/app/onboarding.jsx und zeigt die Folien
  // Ablauf: Screen mit drei Folien rendern, alle drei stehen mit Titel und Text in der Liste, "Continue" steht im Button
  it("zeigt die Folien und den Weiter-Button", async () => {
    const { getAllByText, getByRole } = await render(<OnboardingScreen />);
    const texts = (pattern) => getAllByText(pattern).map((element) => element.children.join(""));

    expect(texts(/^Slide /)).toEqual(["Slide 1", "Slide 2", "Slide 3"]);
    expect(texts(/^Text /)).toEqual(["Text 1", "Text 2", "Text 3"]);
    expect(within(getByRole("button", { name: "Continue" })).getByText("Continue")).toBeTruthy();
  });

  // Deckt ab: Vor der letzten Folie wird das Onboarding nicht abgeschlossen und nicht navigiert
  // Ablauf: drei Folien, "Continue" drücken, nichts gespeichert, Status unverändert, keine Navigation
  it("schließt vor der letzten Folie nicht ab", async () => {
    const { getByRole } = await render(<OnboardingScreen />);
    await fireEvent.press(getByRole("button", { name: "Continue" }));

    expect(mockSaveOnboarding).not.toHaveBeenCalled();
    expect(mockSetNeedsOnboarding).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  // Deckt ab: Letzte Folie speichert den Abschluss am Konto (POST /me/onboarding) und setzt nur den Status,
  // die Umleitung nach Home übernimmt der Guard (keine doppelte Navigation)
  // Ablauf: nur eine Folie, "Let's go" drücken, gespeichert, Status false, keine Navigation
  it("letzte Folie speichert und setzt nur den Status", async () => {
    mockSlides = [slide("1")];
    const { getByRole } = await render(<OnboardingScreen />);
    await fireEvent.press(getByRole("button", { name: "Let's go" }));

    expect(mockSaveOnboarding).toHaveBeenCalledTimes(1);
    expect(mockSetNeedsOnboarding).toHaveBeenCalledTimes(1);
    expect(mockSetNeedsOnboarding).toHaveBeenCalledWith(false);
    expectNoNavigation(router);
  });
});
