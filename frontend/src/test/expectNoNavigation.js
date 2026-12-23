/* global expect */

// Alle Methoden des Routers aus expo-router, die den Screen wechseln.
// expectNoNavigation.test.js vergleicht die Liste mit dem echten Router (z. B. nach einem Upgrade).
export const NAVIGATION_METHODS = [
  "navigate",
  "push",
  "replace",
  "back",
  "goBack",
  "dismiss",
  "dismissAll",
  "dismissTo",
  "linkTo"
];

// Nur für Tests: prüft am gemockten Router (__mocks__/expo-router.js), dass der Screen nicht selbst navigiert.
// Ein einzelnes expect(router.replace).not.toHaveBeenCalled() übersieht push, back usw.
export const expectNoNavigation = (router) => {
  const calls = NAVIGATION_METHODS.flatMap((method) => router[method].mock.calls.map((args) => [method, ...args]));
  expect(calls).toEqual([]);
};
