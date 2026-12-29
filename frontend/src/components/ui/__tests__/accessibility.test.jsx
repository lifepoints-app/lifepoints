import React from "react";
import { AccessibilityInfo, Pressable, Text } from "react-native";

import { fireEvent, render, renderHook, userEvent, waitFor, within } from "@testing-library/react-native";

import { Icon } from "@/components/icons/Icon";
import NavbarItem from "@/components/layout/NavbarItem";
import AppInput from "@/components/ui/AppInput";
import AppModal from "@/components/ui/AppModal";
import { useReducedMotion } from "@/hooks/useReducedMotion";

// Durchsucht den gerenderten JSON-Baum nach Knoten, deren Props das Prädikat erfüllen.
const findInTree = (node, predicate, found = []) => {
  if (!node) return found;
  if (Array.isArray(node)) {
    node.forEach((child) => findInTree(child, predicate, found));
    return found;
  }
  if (typeof node === "object") {
    if (node.props && predicate(node.props)) found.push(node);
    findInTree(node.children, predicate, found);
  }
  return found;
};

describe("Barrierefreiheit der UI-Primitive", () => {
  it("NavbarItem ist ein beschrifteter Tab mit selected-State", async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(<NavbarItem route={{ name: "tasks" }} isFocused onPress={onPress} />);

    const tab = getByRole("tab", { name: "tab_tasks" });
    expect(tab.props.accessibilityState).toEqual(expect.objectContaining({ selected: true }));

    // userEvent löst nur an nativen Elementen aus, fireEvent fände onPress auch in den Props von NavbarItem
    await userEvent.press(tab);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("AppInput verknüpft Label und Fehlermeldung mit dem Eingabefeld", async () => {
    const { getByLabelText } = await render(<AppInput label="E-Mail" error="Ungültige E-Mail" value="" />);

    const input = getByLabelText("E-Mail");
    expect(input.props.accessibilityHint).toBe("Ungültige E-Mail");
    expect(input.props.accessibilityRole).toBeUndefined();
  });

  it("AppInput beschriftet das rechte Icon", async () => {
    const onRightIconPress = jest.fn();
    const { getByRole } = await render(
      <AppInput
        placeholder="Passwort"
        rightIcon="eyeOpen"
        rightIconLabel="Passwort anzeigen"
        onRightIconPress={onRightIconPress}
      />
    );

    // Das Label sitzt am Button selbst, das sichtbare Icon darin ist nur Dekoration
    const button = getByRole("button", { name: "Passwort anzeigen" });
    expect(button).toHaveProp("accessibilityLabel", "Passwort anzeigen");
    expect(within(button).getByTestId("remix-icon-eye-line", { includeHiddenElements: true })).toBeTruthy();

    await fireEvent.press(button);
    expect(onRightIconPress).toHaveBeenCalledTimes(1);
  });

  it("AppModal markiert den Inhalt als modal und bietet ein beschriftetes Backdrop", async () => {
    const onClose = jest.fn();
    const onConfirm = jest.fn();
    const { getByRole, toJSON } = await render(
      <AppModal visible onClose={onClose}>
        <Text>Inhalt</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Verstanden" onPress={onConfirm} />
      </AppModal>
    );

    // Neben dem modalen Inhalt ist das Backdrop für Screenreader ausgeblendet (Schließen per Escape-Geste).
    const backdrop = getByRole("button", { name: "close", includeHiddenElements: true });
    await fireEvent.press(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Der Inhalt liegt neben dem Backdrop, nicht darin: sonst wäre er für Screenreader nicht einzeln erreichbar.
    expect(within(backdrop).queryByText("Inhalt", { includeHiddenElements: true })).toBeNull();
    await fireEvent.press(getByRole("button", { name: "Verstanden" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    const modalContent = findInTree(toJSON(), (props) => props.accessibilityViewIsModal === true);
    expect(modalContent).toHaveLength(1);
    // Modal ist nur der Inhalt, ohne das Backdrop
    const labelsInModal = findInTree(modalContent, (props) => props.accessibilityLabel).map(
      (node) => node.props.accessibilityLabel
    );
    expect(labelsInModal).toEqual(["Verstanden"]);
  });

  it("Klickbares Icon ist ein beschrifteter Button, dekoratives Icon ist versteckt", async () => {
    const onPress = jest.fn();
    const { getByRole, toJSON } = await render(
      <>
        <Icon name="settings" onPress={onPress} accessibilityLabel="Einstellungen" />
        <Icon name="settings" />
      </>
    );

    await userEvent.press(getByRole("button", { name: "Einstellungen" }));
    expect(onPress).toHaveBeenCalledTimes(1);

    // Android und iOS verstecken ein Element über je eine eigene Prop
    const hiddenOnAndroid = findInTree(toJSON(), (props) => props.importantForAccessibility === "no-hide-descendants");
    const hiddenOnIos = findInTree(toJSON(), (props) => props.accessibilityElementsHidden === true);
    expect(hiddenOnAndroid).toHaveLength(1);
    expect(hiddenOnIos).toEqual(hiddenOnAndroid);
  });
});

describe("useReducedMotion", () => {
  afterEach(() => jest.restoreAllMocks());

  it("übernimmt die Systemeinstellung", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const { result } = await renderHook(() => useReducedMotion());

    await waitFor(() => expect(result.current).toBe(true));
  });

  it("ist standardmäßig false", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
    const { result } = await renderHook(() => useReducedMotion());

    await waitFor(() => expect(result.current).toBe(false));
  });
});
