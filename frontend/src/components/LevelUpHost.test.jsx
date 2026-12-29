import { fireEvent, render, screen } from "@testing-library/react-native";
import { usePathname } from "expo-router";

import { useMyProfile } from "@/api/profile/useMyProfile";
import LevelUpHost from "@/components/LevelUpHost";
import useStore from "@/store/useStore";

jest.mock("@/api/profile/useMyProfile", () => ({ useMyProfile: jest.fn() }));

jest.mock("@/components/LevelUpModal", () => {
  const { Button, Text, View } = require("react-native");
  return function LevelUpModal({ visible, level, onTransitionEnd }) {
    if (!visible) return null;
    return (
      <View testID="level-up-modal">
        <Text testID="level-up-level">{level}</Text>
        <Button title="close" onPress={onTransitionEnd} />
      </View>
    );
  };
});

describe("LevelUpHost", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useMyProfile.mockReturnValue({ data: { level: 5 } });
    usePathname.mockReturnValue("/tasks");
    useStore.setState({ showLevelUpModal: false });
  });

  // Ticket 258: das Fenster erscheint dort, wo man aufsteigt (z. B. Tasks-Tab), nicht erst auf Home
  // Nicht nur auf den Tabs: Task-Abschluss auf der Detailseite, Journal und fremde Profile liegen außerhalb
  it.each(["/home", "/tasks", "/task/abc", "/journal", "/user/anna"])(
    "shows the new level from GET /me on any screen once a level-up is flagged (%s)",
    async (pathname) => {
      usePathname.mockReturnValue(pathname);
      useStore.setState({ showLevelUpModal: true });

      await render(<LevelUpHost />);

      expect(screen.getByTestId("level-up-modal")).toBeTruthy();
      expect(screen.getByTestId("level-up-level")).toHaveTextContent("5");
    }
  );

  it("shows nothing without a level-up", async () => {
    await render(<LevelUpHost />);

    expect(screen.queryByTestId("level-up-modal")).toBeNull();
  });

  // Produktentscheidung: erst der Erfolgsscreen nach einem Task-Abschluss, danach das Level-Up
  it("waits until the task-completed screen is closed", async () => {
    useStore.setState({ showLevelUpModal: true });
    usePathname.mockReturnValue("/task-completed");

    await render(<LevelUpHost />);
    expect(screen.queryByTestId("level-up-modal")).toBeNull();

    usePathname.mockReturnValue("/tasks");
    await screen.rerender(<LevelUpHost />);
    expect(screen.getByTestId("level-up-modal")).toBeTruthy();
  });

  // Pro Aufstieg genau einmal: Schließen setzt das Flag zurück, ein späterer Screen zeigt es nicht erneut
  it("clears the flag when closed", async () => {
    useStore.setState({ showLevelUpModal: true });

    await render(<LevelUpHost />);
    await fireEvent.press(screen.getByText("close"));

    expect(useStore.getState().showLevelUpModal).toBe(false);
    expect(screen.queryByTestId("level-up-modal")).toBeNull();
  });
});
