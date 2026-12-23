import { fireEvent, render } from "@testing-library/react-native";

import TaskItem from "./TaskItem";

describe("TaskItem", () => {
  it("shows no badge for a task that is not running", async () => {
    const { getByText, queryByText } = await render(<TaskItem title="Bed Boost" lp={75} icon="bed" />);

    expect(getByText("Bed Boost")).toBeTruthy();
    expect(queryByText("Active")).toBeNull();
  });

  // Deckt ab: laufende Tasks sind im Katalog markiert und öffnen weiter die Detailseite
  it("marks a running task and still opens it", async () => {
    const onNavigate = jest.fn();
    const { getByText } = await render(
      <TaskItem title="Bed Boost" lp={75} icon="bed" isActive onNavigate={onNavigate} />
    );

    expect(getByText("Active")).toBeTruthy();

    await fireEvent.press(getByText("Bed Boost"));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });
});
