import { act, fireEvent, render } from "@testing-library/react-native";

import TrackErrorNotice from "@/components/tasks/TrackErrorNotice";
import useStore from "@/store/useStore";

describe("TrackErrorNotice", () => {
  beforeEach(async () => {
    await act(() => useStore.setState({ trackError: null }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("renders nothing without a failed start", async () => {
    const { queryByTestId } = await render(<TrackErrorNotice />);

    expect(queryByTestId("track-error-notice")).toBeNull();
  });

  // Deckt ab: schlägt POST /runs fehl, sieht man, welcher Task nicht gestartet wurde, und kann den Hinweis schließen
  it("shows the failed task and hides the notice when closed", async () => {
    // Setzt Werte wie i18next ein; der globale Mock gibt nur den Schlüssel zurück, der Name des Tasks fehlte dann
    const t = (key, values = {}) => key.replace(/{{(\w+)}}/g, (_, name) => values[name]);
    jest.spyOn(jest.requireMock("react-i18next"), "useTranslation").mockReturnValue({ t, i18n: {} });
    await act(() => useStore.setState({ trackError: { title: "Bed Boost" } }));

    const { getByText, getByLabelText, queryByTestId } = await render(<TrackErrorNotice />);

    expect(getByText('"Bed Boost" could not be started. Please try again.')).toBeTruthy();

    await fireEvent.press(getByLabelText("close"));

    expect(useStore.getState().trackError).toBeNull();
    expect(queryByTestId("track-error-notice")).toBeNull();
  });
});
