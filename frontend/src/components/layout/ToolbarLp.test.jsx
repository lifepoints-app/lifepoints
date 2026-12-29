import { render, screen } from "@testing-library/react-native";

import { useMyProfile } from "@/api/profile/useMyProfile";
import ToolbarLp from "@/components/layout/ToolbarLp";

jest.mock("@/api/profile/useMyProfile", () => ({ useMyProfile: jest.fn() }));

describe("ToolbarLp", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows the LP from GET /me", async () => {
    useMyProfile.mockReturnValue({ data: { lifepoints: 1250 }, isLoading: false });

    await render(<ToolbarLp />);

    expect(screen.getByText("1.250")).toBeTruthy();
  });

  // Deckt ab: nach dem Login nie „0 LP“, solange GET /me lädt
  it("shows a placeholder instead of 0 while loading", async () => {
    useMyProfile.mockReturnValue({ data: undefined, isLoading: true });

    await render(<ToolbarLp />);

    expect(screen.getByTestId("toolbar-lp-skeleton")).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("shows nothing when GET /me failed", async () => {
    useMyProfile.mockReturnValue({ data: undefined, isLoading: false, isError: true });

    await render(<ToolbarLp />);

    // Weder „0“ noch ein Platzhalter, der endlos weiter pulsiert
    expect(screen.toJSON()).toBeNull();
  });
});
