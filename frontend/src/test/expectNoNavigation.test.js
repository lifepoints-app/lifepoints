import { router, useRouter } from "expo-router";

import { expectNoNavigation, NAVIGATION_METHODS } from "./expectNoNavigation";

// Methoden des echten Routers, die den Screen nicht wechseln
const OTHER_METHODS = ["canDismiss", "canGoBack", "prefetch", "reload", "setParams", "setTransitionMode"];

describe("expectNoNavigation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("besteht ohne Navigation, auch nach einer reinen Abfrage", () => {
    router.canGoBack();

    expect(() => expectNoNavigation(router)).not.toThrow();
  });

  // Deckt ab: Jede Navigationsmethode fällt auf, egal ob über router oder useRouter() aufgerufen
  it.each(NAVIGATION_METHODS)("schlägt nach router.%s fehl", (method) => {
    router[method]("/home");
    expect(() => expectNoNavigation(router)).toThrow(method);

    jest.clearAllMocks();
    useRouter()[method]("/home");
    expect(() => expectNoNavigation(router)).toThrow(method);
  });

  // Deckt ab: Bringt ein Upgrade von expo-router eine neue Methode, muss sie hier eingeordnet werden
  it("kennt alle Methoden des echten Routers", () => {
    const { router: realRouter } = jest.requireActual("expo-router");

    expect(Object.keys(realRouter).sort()).toEqual([...NAVIGATION_METHODS, ...OTHER_METHODS].sort());
  });
});
