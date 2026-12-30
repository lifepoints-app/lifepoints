import React from "react";

import { act, render } from "@testing-library/react-native";

import { Duration } from "@/constants/Motion";
import { advanceInSteps } from "@/test/advanceInSteps";
import { queryAllByType } from "@/test/queryAllByType";

import LpLoadingAnimation from "./LpLoadingAnimation";
import { LP_LOGO_URI } from "./LpLogo";

// Echte Pfade, merkt sich nur die animierten: Reanimated legt ihre aktuellen Werte in jestAnimatedProps ab, und die
// kommen beim nativen Element nicht an (dort bleibt strokeDashoffset auf dem Startwert stehen)
const mockAnimatedPaths = new Set();
jest.mock("react-native-svg", () => {
  const actual = jest.requireActual("react-native-svg");
  class Path extends actual.Path {
    render() {
      if (this.props.jestAnimatedProps) mockAnimatedPaths.add(this);
      return super.render();
    }
  }
  return { ...actual, __esModule: true, Path };
});

// Noch nicht gezeichnete Länge beider Abschnitte: [L, Rest des P], 0 = fertig gezeichnet
const remainingLengths = () =>
  [...mockAnimatedPaths].map((path) => path.props.jestAnimatedProps.value.strokeDashoffset);

// Jede Animation startet erst nach dem Rendern und meldet ihr Ende selbst, also ein paar Frames später
const FRAME_SLACK_MS = 100;
const MOMENT_MS = 50;

describe("LpLoadingAnimation", () => {
  beforeEach(() => {
    mockAnimatedPaths.clear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("rendert einen beschrifteten Ladeindikator", async () => {
    const { getByRole } = await render(<LpLoadingAnimation />);
    const loader = getByRole("progressbar", { name: "Loading" });

    // Zu sehen ist das LP-Logo in seinen zwei Abschnitten
    const logoParts = queryAllByType(loader, "RNSVGImage");
    expect(logoParts.map((part) => part.props.src.uri === LP_LOGO_URI)).toEqual([true, true]);
  });

  // Ablauf: Laden endet, während noch das L gezeichnet wird (bei halber Zeichenzeit wäre es schon fertig und ein Sprung
  // fiele nicht auf); nichts springt, beide Abschnitte sind erst am Ende von Duration.draw fertig, dann onFinished
  it("zeichnet nach Ladeende in normaler Geschwindigkeit zu Ende, bevor es onFinished meldet", async () => {
    const onFinished = jest.fn();
    const { rerender } = await render(<LpLoadingAnimation loading onFinished={onFinished} />);

    const [fullL, fullP] = remainingLengths();

    await act(async () => {
      jest.advanceTimersByTime(Duration.draw / 4);
    });
    const [leftL, leftP] = remainingLengths();
    expect(leftL).toBeGreaterThan(0);
    expect(leftL).toBeLessThan(fullL);
    expect(leftP).toBe(fullP);

    await rerender(<LpLoadingAnimation loading={false} onFinished={onFinished} />);
    expect(remainingLengths()).toEqual([leftL, leftP]);

    // Einen Moment später ist das L ein Stück weiter, aber nicht fertig gesprungen, der Rest des P noch nicht dran
    await act(async () => {
      jest.advanceTimersByTime(MOMENT_MS);
    });
    const [nextL, nextP] = remainingLengths();
    expect(nextL).toBeGreaterThan(0);
    expect(nextL).toBeLessThan(leftL);
    expect(nextP).toBe(fullP);

    // Ladeende nach einem Viertel der Zeichenzeit: es bleibt bei den restlichen drei Vierteln
    await act(async () => {
      jest.advanceTimersByTime((Duration.draw * 3) / 4 - MOMENT_MS - 1);
    });
    expect(remainingLengths()[1]).toBeGreaterThan(0);
    expect(onFinished).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(remainingLengths()).toEqual([0, 0]);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  // Ablauf: fertig zeichnen, bis zum Höhepunkt des ersten Pulses warten, Laden beenden; onFinished kommt nicht sofort,
  // sondern erst nach dem Ausklingen (Duration.short)
  it("lässt den Puls nach dem Zeichnen kurz ausklingen, bevor es onFinished meldet", async () => {
    const onFinished = jest.fn();
    const { rerender } = await render(<LpLoadingAnimation loading onFinished={onFinished} />);

    await advanceInSteps(Duration.draw + Duration.pulse / 2);
    expect(onFinished).not.toHaveBeenCalled();

    await rerender(<LpLoadingAnimation loading={false} onFinished={onFinished} />);
    await advanceInSteps(Duration.short - FRAME_SLACK_MS);
    expect(onFinished).not.toHaveBeenCalled();

    await advanceInSteps(FRAME_SLACK_MS * 2);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });
});
