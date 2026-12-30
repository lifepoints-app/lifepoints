import { AppState } from "react-native";

import { act, fireEvent, render, userEvent } from "@testing-library/react-native";

import QuestModal from "@/components/tasks/QuestModal";
import { Colors } from "@/constants/Colors";
import { queryAllByType } from "@/test/queryAllByType";
import { triggerHaptic } from "@/utils/haptics";

// Quests aus GET /quests (Form von mapQuest)
let mockQuests;
let mockQuestsOptions;
const mockRefetch = jest.fn();
let mockClaim;
const mockClaimQuest = jest.fn();
jest.mock("@/api/quests/useQuests", () => ({
  useQuests: (options) => {
    mockQuestsOptions = options;
    return mockQuests;
  },
  useClaimQuest: () => mockClaim
}));

jest.mock("@/utils/haptics", () => ({ triggerHaptic: jest.fn() }));

jest.mock("@/components/ui/BaseBottomSheet", () => {
  const { View } = require("react-native");
  return function BaseBottomSheet({ isVisible, children }) {
    return isVisible ? <View testID="quest-sheet">{children}</View> : null;
  };
});

// Echte QuestItem, merkt sich nur ihre Props: So lässt sich der Handler des Modals auch bei gesperrtem Button aufrufen
const mockQuestItemProps = {};
jest.mock("@/components/tasks/QuestItem", () => {
  const QuestItem = jest.requireActual("@/components/tasks/QuestItem").default;
  return function QuestItemWithRecordedProps(props) {
    mockQuestItemProps[props.quest.id] = props;
    return <QuestItem {...props} />;
  };
});

const quest = (overrides = {}) => ({
  id: "q_daily_01",
  title: "Log 2 tasks",
  period: "day",
  target: 2,
  currentProgress: 1,
  points: 50,
  completed: false,
  collected: false,
  ...overrides
});
const weekly = quest({ id: "q_weekly_03", title: "Complete 3 tasks", period: "week", target: 3, points: 300 });

const setQuests = (changes = {}) => {
  mockQuests = { data: [quest(), weekly], isError: false, refetch: mockRefetch, ...changes };
};

const renderModal = (props = {}) => render(<QuestModal visible onClose={jest.fn()} {...props} />);

// Im Jest-Mock von react-native ist AppState.currentState eine Funktion
const { currentState: mockedCurrentState } = AppState;

describe("QuestModal", () => {
  let appStateListeners;
  let removeAppStateListener;

  beforeEach(() => {
    jest.clearAllMocks();
    setQuests();
    mockClaim = { mutate: mockClaimQuest, isPending: false, variables: undefined };
    // Wie auf dem Gerät: Die App ist im Vordergrund, wenn das Modal aufgeht
    AppState.currentState = "active";
    appStateListeners = [];
    removeAppStateListener = jest.fn();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      appStateListeners.push(listener);
      return { remove: removeAppStateListener };
    });
  });

  afterEach(() => {
    AppState.addEventListener.mockRestore();
    AppState.currentState = mockedCurrentState;
  });

  const changeAppState = (nextState) => act(() => appStateListeners.forEach((listener) => listener(nextState)));

  // Deckt ab: GET /quests läuft erst, wenn das Modal offen ist
  it("only loads the quests while visible", async () => {
    await renderModal({ visible: false });
    expect(mockQuestsOptions).toEqual({ enabled: false });

    await renderModal();
    expect(mockQuestsOptions).toEqual({ enabled: true });
  });

  // Deckt ab: Modal bleibt über Nacht offen, App kommt aus dem Hintergrund zurück → Stand des Servers neu laden
  it("reloads the quests when the app returns to the foreground while the modal is open", async () => {
    const { unmount } = await renderModal();

    await changeAppState("background");
    expect(mockRefetch).not.toHaveBeenCalled();

    await changeAppState("active");
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(mockRefetch).toHaveBeenCalledWith({ cancelRefetch: false });

    await unmount();
    expect(removeAppStateListener).toHaveBeenCalledTimes(1);
  });

  it("does not watch the app state while the modal is closed", async () => {
    await renderModal({ visible: false });

    expect(AppState.addEventListener).not.toHaveBeenCalled();
  });

  it("shows the daily quests with the progress from the server and the weekly ones in the second tab", async () => {
    const { getByText, queryByText } = await renderModal();

    expect(getByText("Log 2 tasks")).toBeTruthy();
    expect(getByText("1/2")).toBeTruthy();
    expect(queryByText("Complete 3 tasks")).toBeNull();

    await fireEvent.press(getByText("This Week"));

    expect(getByText("Complete 3 tasks")).toBeTruthy();
    expect(getByText("1/3")).toBeTruthy();
    expect(queryByText("Log 2 tasks")).toBeNull();
  });

  it("shows a spinner while loading instead of an empty list", async () => {
    setQuests({ data: undefined });
    const { getByTestId, queryByText } = await renderModal();

    const spinners = queryAllByType(getByTestId("quest-sheet"), "ActivityIndicator");
    expect(spinners).toHaveLength(1);
    expect(spinners[0]).toHaveProp("color", Colors.accent);
    expect(queryByText("Log 2 tasks")).toBeNull();
    expect(queryByText("Could not load challenges")).toBeNull();
  });

  it("shows an error with a retry when the quests could not be loaded", async () => {
    setQuests({ data: undefined, isError: true });
    const { getByText } = await renderModal();

    expect(getByText("Could not load challenges")).toBeTruthy();
    await fireEvent.press(getByText("Try again"));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  // Deckt ab: Einlösen geht an POST /quests/:id/claim, nicht an eine lokale Rechnung
  it("claims a completed quest on the server", async () => {
    setQuests({ data: [quest({ currentProgress: 2, completed: true })] });
    mockClaimQuest.mockImplementation((_id, { onSuccess }) => onSuccess());
    const onClose = jest.fn();
    const { getByText } = await renderModal({ onClose });

    await fireEvent.press(getByText("+50 LP"));

    expect(mockClaimQuest).toHaveBeenCalledWith("q_daily_01", expect.any(Object));
    expect(triggerHaptic).toHaveBeenCalledWith("success");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows an inline error when claiming fails unexpectedly", async () => {
    setQuests({ data: [quest({ currentProgress: 2, completed: true })] });
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockClaimQuest.mockImplementation((_id, { onError }) => onError({ code: "internal_error" }));
    const { getByText } = await renderModal();

    // userEvent löst nur am nativen Element aus, fireEvent fände den Handler auch in den Props von AppButton
    await userEvent.press(getByText("+50 LP"));

    expect(getByText("The reward could not be claimed. Please try again.")).toBeTruthy();
    // Die Meldung ersetzt die Liste nicht: Quest und Button bleiben für einen neuen Versuch stehen
    expect(getByText("Log 2 tasks")).toBeTruthy();
    expect(getByText("+50 LP")).toBeTruthy();
    console.error.mockRestore();
  });

  // Schon eingelöst (z. B. auf einem anderen Gerät): kein Fehler, die neu geladene Liste zeigt „Erledigt“
  it("shows no error when the quest was already claimed", async () => {
    setQuests({ data: [quest({ currentProgress: 2, completed: true })] });
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockClaimQuest.mockImplementation((_id, { onError }) => onError({ code: "quest_already_claimed" }));
    const { getByText, queryByText } = await renderModal();

    await fireEvent.press(getByText("+50 LP"));

    expect(queryByText("The reward could not be claimed. Please try again.")).toBeNull();
    console.error.mockRestore();
  });

  // Deckt ab: kein zweites POST /quests/:id/claim, solange ein Einlösen läuft (Doppeltipp, zweite Quest)
  it("does not send another claim while one is pending", async () => {
    const secondDaily = quest({
      id: "q_daily_02",
      title: "Log 3 tasks",
      currentProgress: 3,
      target: 3,
      points: 80,
      completed: true
    });
    setQuests({ data: [quest({ currentProgress: 2, completed: true }), secondDaily] });
    mockClaim = { mutate: mockClaimQuest, isPending: true, variables: "q_daily_01" };
    const onClose = jest.fn();
    const { getByText, queryByText } = await renderModal({ onClose });

    // Die Quest, die gerade eingelöst wird, zeigt den Ladezustand statt ihres Buttons
    expect(queryByText("+50 LP")).toBeNull();

    await fireEvent.press(getByText("+80 LP"));

    expect(mockClaimQuest).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("does not claim a quest that is not completed and closes the modal instead", async () => {
    const onClose = jest.fn();
    const { getByText } = await renderModal({ onClose });

    await fireEvent.press(getByText("Start"));

    expect(mockClaimQuest).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("disables a claimed quest", async () => {
    setQuests({ data: [quest({ currentProgress: 2, completed: true, collected: true })] });
    const onClose = jest.fn();
    const { getByRole } = await renderModal({ onClose });

    const button = getByRole("button", { name: "Done" });
    expect(button).toBeDisabled();
    await userEvent.press(button);

    // Ohne Sperre schlösse der Tipp das Modal, eingelöst würde wegen der Prüfung im Handler trotzdem nicht
    expect(onClose).not.toHaveBeenCalled();
    expect(mockClaimQuest).not.toHaveBeenCalled();
  });

  // Zweite Sperre für sich: Der gesperrte Button verdeckt sie, deshalb hier direkt der Handler des Modals
  it("does not claim a claimed quest again even without the disabled button", async () => {
    const claimable = quest({ currentProgress: 2, completed: true });
    const claimed = quest({ id: "q_daily_02", currentProgress: 2, completed: true, collected: true });
    setQuests({ data: [claimable, claimed] });
    await renderModal();

    await act(() => mockQuestItemProps[claimed.id].onStart());
    expect(mockClaimQuest).not.toHaveBeenCalled();

    // Gegenprobe: Noch nicht eingelöst, löst derselbe Aufruf die Quest ein
    await act(() => mockQuestItemProps[claimable.id].onStart());
    expect(mockClaimQuest).toHaveBeenCalledTimes(1);
    expect(mockClaimQuest).toHaveBeenCalledWith(claimable.id, expect.any(Object));
  });
});
