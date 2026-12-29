import React from "react";
import { StyleSheet, View } from "react-native";

import { fireEvent, render, userEvent } from "@testing-library/react-native";

import { Colors } from "@/constants/Colors";
import { queryAllByType } from "@/test/queryAllByType";

import AppButton from "./AppButton";

describe("AppButton", () => {
  it("should render title and trigger onPress when clicked", async () => {
    const handlePress = jest.fn();

    const { getByText } = await render(<AppButton onPress={handlePress} title="Click me" />);

    const buttonElement = getByText("Click me");

    expect(buttonElement).toBeTruthy();

    // userEvent löst nur an nativen Elementen aus, fireEvent fände onPress auch in den Props von AppButton
    await userEvent.press(buttonElement);

    expect(handlePress).toHaveBeenCalledTimes(1);
  });

  it("should not trigger onPress when disabled is true", async () => {
    const handlePress = jest.fn();

    const { getByRole } = await render(<AppButton onPress={handlePress} title="Locked" disabled />);

    const button = getByRole("button");

    fireEvent.press(button);

    expect(handlePress).not.toHaveBeenCalled();
  });

  it("should display loading spinner and not trigger onPress when loading is true", async () => {
    const handlePress = jest.fn();

    const { queryByText, getByRole } = await render(<AppButton onPress={handlePress} title="Locked" loading />);

    const button = getByRole("button");

    fireEvent.press(button);

    expect(handlePress).not.toHaveBeenCalled();
    expect(queryByText("Locked")).toBe(null);

    // Beim Laden fehlt der Farbverlauf: Auf der dunklen Fläche wäre textOnAccent nicht zu sehen
    expect(queryAllByType(button, /LinearGradient/)).toHaveLength(0);
    const spinners = queryAllByType(button, "ActivityIndicator");
    expect(spinners).toHaveLength(1);
    expect(spinners[0]).toHaveProp("color", Colors.accent);
  });

  // Deckt ab: Spinnerfarbe hängt weder von der Variante noch von disabled ab.
  // Ablauf: Jede Variante lädt, einmal nur mit loading, einmal zusätzlich mit disabled → ein Spinner in Akzentfarbe.
  it.each(["primary", "secondary", "outline", "ghost", "link", "danger"])(
    "%s zeigt beim Laden einen Spinner in Akzentfarbe, auch mit disabled",
    async (variant) => {
      const { getByRole } = await render(
        <>
          <AppButton variant={variant} title="Loading" loading />
          <AppButton variant={variant} title="Loading and disabled" loading disabled />
        </>
      );

      for (const name of ["Loading", "Loading and disabled"]) {
        const spinners = queryAllByType(getByRole("button", { name }), "ActivityIndicator");
        expect(spinners).toHaveLength(1);
        expect(spinners[0]).toHaveProp("color", Colors.accent);
      }
    }
  );

  it("should render icon when provided", async () => {
    const handlePress = jest.fn();
    const mockIcon = <View testID="button-icon" />;

    const { getByTestId, getByText } = await render(
      <AppButton onPress={handlePress} title="With Icon" icon={mockIcon} />
    );
    expect(getByTestId("button-icon")).toBeTruthy();
    expect(getByText("With Icon")).toBeTruthy();
  });

  it("link zeigt den Text in Akzentfarbe ohne Hintergrund", async () => {
    const { getByText, getByRole } = await render(
      <>
        <AppButton variant="link" title="Link" />
        <AppButton title="Primary" />
      </>
    );
    const link = getByRole("button", { name: "Link" });
    const primary = getByRole("button", { name: "Primary" });
    expect(StyleSheet.flatten(getByText("Link").props.style).color).toBe(Colors.accent);
    expect(StyleSheet.flatten(link.props.style).backgroundColor).toBe("transparent");

    // Der Hintergrund von primary ist ein Farbverlauf und keine backgroundColor: link darf auch den nicht haben
    expect(queryAllByType(primary, /LinearGradient/)).toHaveLength(1);
    expect(queryAllByType(link, /LinearGradient/)).toHaveLength(0);
  });

  it("danger hat einen Rand in der Fehlerfarbe und normalen Text", async () => {
    const { getByText, getByRole } = await render(<AppButton variant="danger" title="Löschen" />);
    const buttonStyle = StyleSheet.flatten(getByRole("button").props.style);
    expect(buttonStyle.borderColor).toBe(Colors.error);
    expect(buttonStyle.borderWidth).toBe(1);
    expect(StyleSheet.flatten(getByText("Löschen").props.style).color).toBe(Colors.text);
  });
});
