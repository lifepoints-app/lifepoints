/* global jest */
import { act } from "@testing-library/react-native";

const STEP_MS = 50;

// Nur für Tests mit Fake-Timern: spult ms in kleinen Schritten vor, je Schritt ein eigenes act.
// Erst am Ende eines act rendert React und startet Folge-Effekte. In einem einzigen großen act beginnt eine
// Animation, die auf eine andere folgt, deshalb zu spät, und falsche Zeiten fallen nicht auf.
export const advanceInSteps = async (ms) => {
  for (let left = ms; left > 0; left -= STEP_MS) {
    await act(async () => {
      jest.advanceTimersByTime(Math.min(STEP_MS, left));
    });
  }
};
