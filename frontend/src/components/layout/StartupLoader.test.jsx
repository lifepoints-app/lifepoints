import React from "react";
import { AccessibilityInfo } from "react-native";

import { act, render } from "@testing-library/react-native";

import { Duration } from "@/constants/Motion";
import { advanceInSteps } from "@/test/advanceInSteps";

import StartupLoader from "./StartupLoader";

// Jede Animation startet erst nach dem Rendern und meldet ihr Ende selbst, also ein paar Frames später
const FRAME_SLACK_MS = 100;

describe("StartupLoader", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  // Ablauf: direkt nach dem Start und 1 ms vor Ablauf der Verzögerung nichts zu sehen und nichts gemeldet, danach beides
  it("zeigt den Loader erst nach der Verzögerung und meldet es", async () => {
    const onShown = jest.fn();
    const { queryByRole } = await render(<StartupLoader ready={false} onShown={onShown} />);

    expect(queryByRole("progressbar")).toBeNull();
    expect(onShown).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(Duration.loaderDelay - 1);
    });
    expect(queryByRole("progressbar")).toBeNull();
    expect(onShown).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(queryByRole("progressbar")).toBeTruthy();
    expect(onShown).toHaveBeenCalledTimes(1);
  });

  // toJSON() statt queryByRole: auch ein leeres Overlay (ohne Ladeindikator) würde die App verdecken und blockieren
  it("zeigt den Loader nie, wenn der Start vor der Verzögerung fertig ist", async () => {
    const onShown = jest.fn();
    const { toJSON, rerender } = await render(<StartupLoader ready={false} onShown={onShown} />);

    await rerender(<StartupLoader ready onShown={onShown} />);
    expect(toJSON()).toBeNull();

    await advanceInSteps(Duration.loaderDelay * 2);
    expect(toJSON()).toBeNull();
    expect(onShown).not.toHaveBeenCalled();
  });

  it("zeichnet nach dem Start in normaler Geschwindigkeit zu Ende und verschwindet dann", async () => {
    const { queryByRole, rerender, toJSON } = await render(<StartupLoader ready={false} />);

    await advanceInSteps(Duration.loaderDelay);
    await rerender(<StartupLoader ready />);

    // Bis kurz vor dem Ende des Zeichnens ist er sichtbar
    await advanceInSteps(Duration.draw - FRAME_SLACK_MS);
    expect(queryByRole("progressbar")).toBeTruthy();

    // Danach blendet er aus, bis dahin bleibt er stehen
    await advanceInSteps(Duration.normal);
    expect(queryByRole("progressbar")).toBeTruthy();

    // Ausgeblendet: nichts bleibt stehen, auch kein leeres Overlay
    await advanceInSteps(FRAME_SLACK_MS * 2);
    expect(toJSON()).toBeNull();
  });

  // Deckt ab: langsamer Start (Session-Check dauert länger als das Zeichnen): der Loader pulsiert, solange der Start
  // läuft, und gibt die App danach frei
  // Ablauf: Start erst mitten im Puls fertig, Puls klingt aus (Duration.short), Ausblenden (Duration.normal), weg
  it("gibt die App auch dann frei, wenn der Start länger dauert als das Zeichnen", async () => {
    const { queryByRole, rerender, toJSON } = await render(<StartupLoader ready={false} />);

    await advanceInSteps(Duration.loaderDelay + Duration.draw + Duration.pulse / 2);
    expect(queryByRole("progressbar")).toBeTruthy();

    await rerender(<StartupLoader ready />);
    await advanceInSteps(Duration.short + Duration.normal - FRAME_SLACK_MS);
    expect(queryByRole("progressbar")).toBeTruthy();

    await advanceInSteps(FRAME_SLACK_MS * 3);
    expect(toJSON()).toBeNull();
  });

  // Deckt ab: mit „Bewegung reduzieren“ gibt es kein Ausblenden, der Loader muss trotzdem verschwinden
  it("verschwindet mit reduzierter Bewegung sofort, sobald der Start fertig ist", async () => {
    jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
    const { queryByRole, rerender, toJSON } = await render(<StartupLoader ready={false} />);

    await advanceInSteps(Duration.loaderDelay + FRAME_SLACK_MS);
    expect(queryByRole("progressbar")).toBeTruthy();

    await rerender(<StartupLoader ready />);
    expect(toJSON()).toBeNull();
  });
});
