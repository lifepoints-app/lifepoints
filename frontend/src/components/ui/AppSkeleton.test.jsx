import { StyleSheet } from "react-native";
import { getAnimatedStyle } from "react-native-reanimated";

import { render } from "@testing-library/react-native";

import { Colors } from "@/constants/Colors";
import { Duration, Pulse } from "@/constants/Motion";
import { Radius } from "@/constants/Radius";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { advanceInSteps } from "@/test/advanceInSteps";

import AppSkeleton from "./AppSkeleton";

jest.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: jest.fn(() => false) }));

const skeletonStyle = (screen) => StyleSheet.flatten(screen.toJSON().props.style);

// Deckkraft, die gerade zu sehen ist (die Animation läuft am Rendern vorbei)
const visibleOpacity = (screen) => getAnimatedStyle(screen.root).opacity;

describe("AppSkeleton", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useReducedMotion.mockReset();
    useReducedMotion.mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("draws a surfaceRaised placeholder with the given size and radius", async () => {
    const screen = await render(<AppSkeleton width={80} height={20} radius="round" />);

    expect(skeletonStyle(screen)).toMatchObject({
      width: 80,
      height: 20,
      borderRadius: Radius.full,
      backgroundColor: Colors.surfaceRaised
    });
  });

  // Gegenprobe zum nächsten Test: Ein laufender Puls ist nach einem halben Zyklus am Tiefpunkt zu sehen
  it("pulses down to the low point without Reduce Motion", async () => {
    const screen = await render(<AppSkeleton height={10} />);
    expect(visibleOpacity(screen)).toBe(1);

    await advanceInSteps(Duration.pulse / 2);

    expect(visibleOpacity(screen)).toBeCloseTo(Pulse.dimOpacity, 1);
  });

  it("stays fully visible with Reduce Motion", async () => {
    useReducedMotion.mockReturnValue(true);
    const screen = await render(<AppSkeleton height={10} />);

    expect(skeletonStyle(screen)).toMatchObject({ opacity: 1, borderRadius: Radius.sm });
    await advanceInSteps(Duration.pulse / 2);

    expect(visibleOpacity(screen)).toBe(1);
  });

  it("is hidden from screen readers", async () => {
    const screen = await render(<AppSkeleton height={10} />);
    const { props } = screen.toJSON();

    expect(props.accessibilityElementsHidden).toBe(true);
    expect(props.importantForAccessibility).toBe("no-hide-descendants");
  });
});
