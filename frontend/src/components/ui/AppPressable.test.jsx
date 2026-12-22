import React from "react";
import { StyleSheet } from "react-native";

import { fireEvent, render, userEvent } from "@testing-library/react-native";

import { Colors } from "@/constants/Colors";
import { Press } from "@/constants/Motion";

import AppPressable from "./AppPressable";

// testOnly_pressed setzt den gedrückten Zustand von Pressable direkt
const styleOf = async (props) => {
  const { getByTestId } = await render(<AppPressable testID="target" style={{ padding: 4 }} {...props} />);
  return StyleSheet.flatten(getByTestId("target").props.style);
};

describe("AppPressable", () => {
  it("löst onPress aus und ist standardmäßig ein Button", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(<AppPressable onPress={onPress} accessibilityLabel="Tippen" />);
    // userEvent löst nur an nativen Elementen aus, fireEvent fände onPress auch in den Props von AppPressable
    await userEvent.press(getByRole("button"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("hat ohne onPress und ohne Rolle keine Button-Rolle", async () => {
    const { getByTestId } = await render(<AppPressable testID="target" accessibilityRole={undefined} />);
    expect(getByTestId("target").props.accessibilityRole).toBeUndefined();
  });

  it("übernimmt eine eigene Rolle", async () => {
    const { getByRole } = await render(<AppPressable accessibilityRole="link" accessibilityLabel="Profil" />);
    expect(getByRole("link")).toBeTruthy();
  });

  it("löst bei disabled nichts aus und meldet den Zustand", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(<AppPressable onPress={onPress} disabled accessibilityLabel="Aus" />);
    const button = getByRole("button");
    fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it("dunkelt beim Drücken ab (Standard)", async () => {
    expect((await styleOf({ testOnly_pressed: true })).opacity).toBe(Press.opacity);
    expect((await styleOf({})).opacity).toBeUndefined();
  });

  it("highlight hinterlegt beim Drücken mit Glas", async () => {
    const style = await styleOf({ feedback: "highlight", testOnly_pressed: true });
    expect(style.backgroundColor).toBe(Colors.glass);
    expect(style.opacity).toBeUndefined();
  });

  it("none ändert beim Drücken nichts", async () => {
    expect(await styleOf({ feedback: "none", testOnly_pressed: true })).toEqual({ padding: 4 });
  });

  it("reicht einen Style als Funktion mit dem Zustand weiter", async () => {
    const style = await styleOf({ testOnly_pressed: true, style: ({ pressed }) => ({ margin: pressed ? 2 : 0 }) });
    expect(style.margin).toBe(2);
  });
});
