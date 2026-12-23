import React from "react";

import { render, userEvent } from "@testing-library/react-native";

import AppInput from "./AppInput";

// userEvent löst nur an nativen Elementen aus, fireEvent fände die Handler auch in den Props von AppInput
describe("AppInput", () => {
  it("meldet eingegebenen Text über onChangeText", async () => {
    const onChangeText = jest.fn();
    const { getByLabelText } = await render(<AppInput label="E-Mail" onChangeText={onChangeText} />);

    await userEvent.type(getByLabelText("E-Mail"), "abc");

    expect(onChangeText.mock.calls).toEqual([["a"], ["ab"], ["abc"]]);
  });

  it("meldet Fokus und Verlassen des Feldes über onFocus und onBlur", async () => {
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    const { getByLabelText } = await render(<AppInput label="E-Mail" onFocus={onFocus} onBlur={onBlur} />);

    // type() fokussiert das Feld, tippt und verlässt es wieder
    await userEvent.type(getByLabelText("E-Mail"), "a");

    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it("löst onRightIconPress beim Tippen auf das rechte Icon aus", async () => {
    const onRightIconPress = jest.fn();
    const { getByRole } = await render(
      <AppInput
        label="Passwort"
        rightIcon="eyeOpen"
        rightIconLabel="Passwort anzeigen"
        onRightIconPress={onRightIconPress}
      />
    );

    await userEvent.press(getByRole("button", { name: "Passwort anzeigen" }));

    expect(onRightIconPress).toHaveBeenCalledTimes(1);
  });
});
