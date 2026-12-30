import React from "react";
import { Text } from "react-native";

import { fireEvent, render, within } from "@testing-library/react-native";
import { useRouter } from "expo-router";

import { expectNoNavigation } from "@/test/expectNoNavigation";

import DetailScreen from "./DetailScreen";

jest.mock("expo-router", () => ({
  ...jest.requireActual("../../../__mocks__/expo-router"),
  Stack: { Screen: () => null }
}));

jest.mock("@/components/ui/AppSkeleton", () => {
  const { View } = require("react-native");
  return function AppSkeleton({ width = "100%", height }) {
    return <View testID="skeleton" style={{ width, height }} />;
  };
});

describe("DetailScreen", () => {
  const router = useRouter();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("renders a skeleton instead of content while loading", async () => {
    const { getByTestId, queryByText } = await render(
      <DetailScreen isLoading heroHeight={200} footer={<Text>CTA</Text>}>
        <Text>Inhalt</Text>
      </DetailScreen>
    );

    // Oben ein Platzhalter für das Hero-Bild in dessen Größe, darunter Platzhalter für den Inhalt
    const [hero, ...content] = within(getByTestId("detail-screen-skeleton")).getAllByTestId("skeleton");
    expect(hero).toHaveStyle({ width: "100%", height: 200 });
    expect(content.length).toBeGreaterThan(0);
    expect(queryByText("Inhalt")).toBeNull();
    expect(queryByText("CTA")).toBeNull();
  });

  it("renders the not-found state with a back action", async () => {
    router.canGoBack.mockReturnValue(true);
    const { getByText, queryByText } = await render(
      <DetailScreen isNotFound notFoundTitle="Task not found">
        <Text>Inhalt</Text>
      </DetailScreen>
    );

    expect(getByText("Task not found")).toBeTruthy();
    expect(queryByText("Inhalt")).toBeNull();

    await fireEvent.press(getByText("back"));
    expect(router.back).toHaveBeenCalledTimes(1);
    // Nur zurück: kein zusätzliches replace("/home") o. Ä.
    router.back.mockClear();
    expectNoNavigation(router);
  });

  // Gegenprobe: Ohne Historie (z. B. Link direkt auf die Seite) führt dieselbe Aktion nach Home statt zurück
  it("goes home from the not-found state when there is no history", async () => {
    router.canGoBack.mockReturnValue(false);
    const { getByText } = await render(<DetailScreen isNotFound notFoundTitle="Task not found" />);

    await fireEvent.press(getByText("back"));

    expect(router.replace.mock.calls).toEqual([["/home"]]);
    router.replace.mockClear();
    expectNoNavigation(router);
  });

  it("renders hero, content and footer when data is available", async () => {
    const { getByText } = await render(
      <DetailScreen hero={<Text>Hero</Text>} footer={<Text>CTA</Text>}>
        <Text>Inhalt</Text>
      </DetailScreen>
    );

    expect(getByText("Hero")).toBeTruthy();
    expect(getByText("Inhalt")).toBeTruthy();
    expect(getByText("CTA")).toBeTruthy();
  });
});
