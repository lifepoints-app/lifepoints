import React from "react";

import { act, render } from "@testing-library/react-native";

import { Duration } from "@/constants/Motion";
import { advanceInSteps } from "@/test/advanceInSteps";
import { queryAllByType } from "@/test/queryAllByType";

import LpLoadingAnimation from "./LpLoadingAnimation";
import { LP_LOGO_URI } from "./LpLogo";

// Jede Animation startet erst nach dem Rendern und meldet ihr Ende selbst, also ein paar Frames später
const FRAME_SLACK_MS = 100;

describe("LpLoadingAnimation", () => {
  beforeEach(() => {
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

  it("zeichnet nach Ladeende in normaler Geschwindigkeit zu Ende, bevor es onFinished meldet", async () => {
    const onFinished = jest.fn();
    const { rerender } = await render(<LpLoadingAnimation loading onFinished={onFinished} />);

    await act(async () => {
      jest.advanceTimersByTime(Duration.draw / 2);
    });
    await rerender(<LpLoadingAnimation loading={false} onFinished={onFinished} />);

    // Ladeende bei halber Zeichenzeit: es bleibt bei der restlichen halben Zeichenzeit
    await act(async () => {
      jest.advanceTimersByTime(Duration.draw / 2 - 1);
    });
    expect(onFinished).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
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
