import React from "react";

import { render, userEvent } from "@testing-library/react-native";

import AppIconButton from "./AppIconButton";

describe("AppIconButton", () => {
  // userEvent löst nur an nativen Elementen aus, fireEvent fände onPress auch in den Props von AppIconButton
  it("löst onPress am nativen Element aus", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(
      <AppIconButton icon="settings" accessibilityLabel="Einstellungen" onPress={onPress} />
    );

    await userEvent.press(getByRole("button", { name: "Einstellungen" }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
