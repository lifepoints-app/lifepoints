import React from "react";
import { StyleSheet } from "react-native";

import { render, userEvent } from "@testing-library/react-native";

import { Colors } from "@/constants/Colors";
import { FontFamily, Typography } from "@/constants/Typography";

import AppText from "./AppText";

const styleOf = async (element) => {
  const { getByText } = await render(element);
  return StyleSheet.flatten(getByText("Text").props.style);
};

describe("AppText", () => {
  it.each(Object.keys(Typography))("übernimmt Größe, Zeilenhöhe und Schnitt von type=%s", async (type) => {
    const style = await styleOf(<AppText type={type}>Text</AppText>);
    expect(style).toMatchObject(Typography[type]);
  });

  it("nutzt body als Standard", async () => {
    const style = await styleOf(<AppText>Text</AppText>);
    expect(style).toMatchObject(Typography.body);
    expect(style.color).toBe(Colors.text);
  });

  it("bold setzt Inter-Bold und behält die Größe", async () => {
    const style = await styleOf(
      <AppText type="small" bold>
        Text
      </AppText>
    );
    expect(style.fontFamily).toBe(FontFamily.bold);
    expect(style.fontSize).toBe(Typography.small.fontSize);
  });

  it("caption ist gedämpft", async () => {
    const style = await styleOf(<AppText type="caption">Text</AppText>);
    expect(style.color).toBe(Colors.textMuted);
  });

  it("fällt bei unbekanntem type auf body zurück und warnt", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const style = await styleOf(<AppText type="unbekannt">Text</AppText>);
    expect(style).toMatchObject(Typography.body);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("unbekannt"));
    warn.mockRestore();
  });

  it("löst onPress am nativen Element aus und ist dann ein Link", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(<AppText onPress={onPress}>Text</AppText>);
    await userEvent.press(getByRole("link", { name: "Text" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each(["display", "h1", "h2", "title"])("markiert %s als Überschrift", async (type) => {
    const { getByRole } = await render(<AppText type={type}>Text</AppText>);
    expect(getByRole("header")).toBeTruthy();
  });

  it("lässt die Überschrift-Rolle per accessibilityRole überschreiben", async () => {
    const { queryByRole } = await render(
      <AppText type="h1" accessibilityRole="text">
        Text
      </AppText>
    );
    expect(queryByRole("header")).toBeNull();
  });

  it("markiert body nicht als Überschrift", async () => {
    const { queryByRole } = await render(<AppText>Text</AppText>);
    expect(queryByRole("header")).toBeNull();
  });
});
