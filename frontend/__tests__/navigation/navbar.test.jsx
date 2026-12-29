// Navbar als echte Tab-Leiste eines expo-router-Tabs-Navigators: prüft den Vertrag zwischen Navigator und
// eigener Tab-Leiste. Ab expo-router 58 gibt es dort kein `navigation` mehr, sondern `emitter` und
// `navigateToTab`; ein Klick auf einen Tab warf im Web "navigation is undefined".
import { Text } from "react-native";

import { Tabs } from "expo-router";
import { act, fireEvent, renderRouter, screen, userEvent, within } from "expo-router/testing-library";

import Navbar from "@/components/layout/Navbar.jsx";
import { Colors } from "@/constants/Colors";

// Echter Router; Safe-Area über den globalen Mock (__mocks__/react-native-safe-area-context.js)
jest.unmock("expo-router");

const TAB_NAMES = ["home", "tasks", "social", "profile"];

const placeholder = (name) => {
  const Screen = () => <Text>{`Screen:${name}`}</Text>;
  return Screen;
};

const TabsLayout = () => (
  <Tabs tabBar={(props) => <Navbar {...props} />} screenOptions={{ headerShown: false }}>
    {TAB_NAMES.map((name) => (
      <Tabs.Screen key={name} name={name} />
    ))}
  </Tabs>
);

const routes = {
  "(tabs)/_layout": TabsLayout,
  ...Object.fromEntries(TAB_NAMES.map((name) => [`(tabs)/${name}`, placeholder(name)]))
};

// Ausstehende Navigations-Updates und Promises abarbeiten (renderRouter nutzt Fake-Timer)
const flush = () => act(async () => jest.runAllTimers());

const renderAt = async (initialUrl) => {
  const result = await renderRouter(routes, { initialUrl });
  await flush();
  return result;
};

// Der Klick löst Navigations-Updates aus: im act abwarten, sonst überlappen sich die act-Aufrufe und
// spätere Wechsel kommen nicht an
const pressTab = async (name) => {
  await act(async () => {
    fireEvent.press(screen.getByTestId(`tab-${name}`));
  });
  await flush();
};

describe("Navbar", () => {
  it("zeigt alle vier Tabs", async () => {
    await renderAt("/home");

    // Der aktive Tab ist gefüllt und in Akzentfarbe, die anderen sind Umrisse in Textfarbe.
    // Icons sind für Screenreader ausgeblendet (die Beschriftung sitzt am Tab), sichtbar sind sie trotzdem.
    const icons = {
      home: ["home-fill", Colors.accent],
      tasks: ["heart-add-2-line", Colors.text],
      social: ["user-community-line", Colors.text],
      profile: ["user-line", Colors.text]
    };
    for (const name of TAB_NAMES) {
      const [icon, color] = icons[name];
      const tab = within(screen.getByTestId(`tab-${name}`));
      expect(tab.getByTestId(`remix-icon-${icon}`, { includeHiddenElements: true })).toHaveStyle({ color });
    }
  });

  it("Klick auf einen anderen Tab wechselt dorthin, auch mehrmals hintereinander", async () => {
    const { getPathname } = await renderAt("/home");

    // tasks und home kommen zweimal vor: ein schon besuchter Tab muss wieder anwählbar sein
    for (const name of ["tasks", "profile", "home", "tasks", "home"]) {
      // userEvent löst nur am nativen Element aus, fireEvent fände den Handler auch in den Props von NavbarItem
      await userEvent.press(screen.getByTestId(`tab-${name}`));
      await flush();

      expect(getPathname()).toBe(`/${name}`);
      expect(screen.getByText(`Screen:${name}`)).toBeTruthy();
    }
  });

  it("Klick auf den aktiven Tab bleibt ohne Fehler auf dem Tab", async () => {
    const { getPathname } = await renderAt("/social");

    await pressTab("social");

    expect(getPathname()).toBe("/social");
    expect(screen.getByText("Screen:social")).toBeTruthy();
  });
});
