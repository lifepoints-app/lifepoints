import { createStore } from "zustand/vanilla";

import { createUISlice } from "./createUISlice";

describe("createUISlice", () => {
  let store;

  beforeEach(() => {
    store = createStore((set, get) => ({
      ...createUISlice(set, get)
    }));
  });

  it("should initialize with default UI data", () => {
    const state = store.getState();

    expect(state.needsOnboarding).toBe(false);
    expect(state.isAuthenticated).toBeFalsy();
  });

  it("should update the onboarding status via setNeedsOnboarding", () => {
    store.getState().setNeedsOnboarding(true);
    expect(store.getState().needsOnboarding).toBe(true);

    store.getState().setNeedsOnboarding(false);
    expect(store.getState().needsOnboarding).toBe(false);
  });

  it("should set isAuthenticated to true on login", () => {
    store.getState().login({ needsOnboarding: false });

    expect(store.getState().isAuthenticated).toBeTruthy();
  });

  it("should take the onboarding status of the account on login", () => {
    store.getState().login({ needsOnboarding: true });

    expect(store.getState().isAuthenticated).toBe(true);
    expect(store.getState().needsOnboarding).toBe(true);
  });
});
