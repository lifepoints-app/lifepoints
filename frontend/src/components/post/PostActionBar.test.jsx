import { fireEvent, render, within } from "@testing-library/react-native";

import PostActionBar from "./PostActionBar";

const setup = (props = {}) =>
  render(
    <PostActionBar taskTitle={null} canContinue={false} onPressTask={jest.fn()} onContinue={jest.fn()} {...props} />
  );

// Ticket „Aktionsleiste (schwebend)“: Task-Auswahl links, „→“ rechts.
describe("PostActionBar", () => {
  // Deckt ab: Beschriftung ohne Task: „Task auswählen“.
  // Ablauf: Ohne taskTitle → im Button steht „Select task“ (sichtbar, nicht nur für Screenreader).
  it("asks for a task while none is selected", async () => {
    const { getByRole } = await setup();
    expect(within(getByRole("button", { name: "Select task" })).getByText("Select task")).toBeTruthy();
  });

  // Deckt ab: Beschriftung mit Task: Titel des gewählten Tasks.
  // Ablauf: taskTitle gesetzt → im Button steht der Task, „Select task“ ist weg (sichtbar und für Screenreader).
  it("shows the title of the selected task", async () => {
    const { getByRole, queryByRole, queryByText } = await setup({ taskTitle: "Müll sammeln" });
    expect(within(getByRole("button", { name: "Müll sammeln" })).getByText("Müll sammeln")).toBeTruthy();
    expect(queryByText("Select task")).toBeNull();
    expect(queryByRole("button", { name: "Select task" })).toBeNull();
  });

  // Deckt ab: Antippen der Task-Auswahl öffnet das Task-Menü.
  // Ablauf: Tippen → onPressTask genau einmal.
  it("opens the task menu when the task selection is pressed", async () => {
    const onPressTask = jest.fn();
    const { getByRole } = await setup({ onPressTask });
    await fireEvent.press(getByRole("button", { name: "Select task" }));
    expect(onPressTask).toHaveBeenCalledTimes(1);
  });

  // Deckt ab: „→“ deaktiviert, solange Bild oder Task fehlen.
  // Ablauf: canContinue false → Button deaktiviert, Tippen ruft nichts auf.
  it("disables the arrow until it can continue", async () => {
    const onContinue = jest.fn();
    const { getByRole } = await setup({ onContinue });
    const arrow = getByRole("button", { name: "Continue" });

    expect(arrow).toBeDisabled();
    await fireEvent.press(arrow);
    expect(onContinue).not.toHaveBeenCalled();
  });

  // Deckt ab: „→“ aktiv führt weiter.
  // Ablauf: canContinue true → Button aktiv, Tippen ruft onContinue auf.
  it("continues when image and task are set", async () => {
    const onContinue = jest.fn();
    const { getByRole } = await setup({ taskTitle: "Joggen", canContinue: true, onContinue });
    const arrow = getByRole("button", { name: "Continue" });

    expect(arrow).toBeEnabled();
    await fireEvent.press(arrow);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
