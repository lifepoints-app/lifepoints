import { render, screen, userEvent } from "@testing-library/react-native";

import LevelUpModal from "@/components/LevelUpModal";

describe("LevelUpModal", () => {
  it("shows only the title, the new level and a continue button", async () => {
    const onTransitionEnd = jest.fn();

    await render(<LevelUpModal visible level={7} onTransitionEnd={onTransitionEnd} />);

    // Alle sichtbaren Texte und Buttons: jeder zusätzliche fällt auf
    expect(screen.getAllByText(/./).map((element) => element.children.join(""))).toEqual([
      "LEVEL UP!",
      "7",
      "Continue"
    ]);
    expect(screen.getAllByRole("button")).toHaveLength(1);

    // userEvent löst nur am nativen Element aus, fireEvent fände den Handler auch in den Props von AppButton
    await userEvent.press(screen.getByRole("button", { name: "Continue" }));
    expect(onTransitionEnd).toHaveBeenCalledTimes(1);
  });
});
