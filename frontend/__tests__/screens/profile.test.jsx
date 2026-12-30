import { fireEvent, render, screen } from "@testing-library/react-native";

import { useMyProfile } from "@/api/profile/useMyProfile";
import ProfileScreen from "@/app/(tabs)/profile";

jest.mock("@/api/profile/useMyProfile", () => ({
  useMyProfile: jest.fn()
}));
jest.mock("@/api/profile/useAvatarUpload", () => ({ useAvatarUpload: () => undefined }));

// Journal aus GET /runs?status=done
const mockJournal = { entries: [], isLoading: false, isError: false, refetch: jest.fn() };
jest.mock("@/api/runs/useRuns", () => ({
  useJournal: () => mockJournal
}));

jest.mock("@/components/layout/ScreenWrapper", () => {
  const { View } = require("react-native");
  return function ScreenWrapper({ children }) {
    return <View testID="screen-wrapper">{children}</View>;
  };
});

// Hat eigene Tests (src/components/profile/AvatarRejectedNotice.test.jsx) und braucht einen QueryClient
jest.mock("@/components/profile/AvatarRejectedNotice", () => () => null);
jest.mock("@/components/profile/ProfileHeader", () => {
  const { Text } = require("react-native");
  return function ProfileHeader({ isLoading, profileData }) {
    return (
      <Text testID="profile-header" accessibilityState={{ busy: isLoading }}>
        {profileData && `${profileData.username}, Level ${profileData.level}`}
      </Text>
    );
  };
});

jest.mock("@/components/journal/JournalPreview", () => {
  const { Text } = require("react-native");
  return function JournalPreview({ activities, isLoading, isError, onRetry }) {
    return (
      <Text
        testID="journal-preview"
        accessibilityState={{ busy: isLoading, disabled: Boolean(isError) }}
        onPress={onRetry}
      >
        {(activities || []).map((entry) => entry.title).join(",")}
      </Text>
    );
  };
});

jest.mock("@/components/profile/InviteFriendCard", () => {
  const { View, Text } = require("react-native");
  return function InviteFriendCard({ referralCode }) {
    return (
      <View testID="invite-friend-card">
        <Text testID="referral-code">{referralCode}</Text>
      </View>
    );
  };
});

const setMockProfileData = (overrides = {}) => {
  useMyProfile.mockReturnValue({
    data: undefined,
    isLoading: false,
    ...overrides
  });
};

describe("ProfileScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockJournal.entries = [];
    mockJournal.isLoading = false;
    mockJournal.isError = false;
  });

  // Deckt ab: die Journal-Vorschau zeigt die erledigten Durchläufe vom Server, nicht lokale Daten
  it("passes the journal from GET /runs to the preview", async () => {
    setMockProfileData({ data: { username: "TestUser", level: 2 } });
    mockJournal.entries = [{ id: "run-1", title: "Bed Boost", time: "2026-12-10T08:00:00.000Z", points: 90 }];

    await render(<ProfileScreen />);

    expect(screen.getByTestId("journal-preview")).toHaveTextContent("Bed Boost");
  });

  // Deckt ab: kann das Journal nicht laden, bekommt die Vorschau den Fehler und kann neu laden
  it("passes a journal load error and the retry to the preview", async () => {
    setMockProfileData({ data: { username: "TestUser", level: 2 } });
    mockJournal.isError = true;

    await render(<ProfileScreen />);

    expect(screen.getByTestId("journal-preview")).toHaveProp("accessibilityState", { busy: false, disabled: true });
    await fireEvent.press(screen.getByTestId("journal-preview"));
    expect(mockJournal.refetch).toHaveBeenCalledTimes(1);
  });

  it("should render loading state when profile data is being fetched", async () => {
    setMockProfileData({ isLoading: true });

    await render(<ProfileScreen />);

    expect(screen.getByTestId("screen-wrapper")).toBeTruthy();
    expect(screen.getByTestId("profile-header")).toHaveProp("accessibilityState", { busy: true });
  });

  it("should render all profile child components with correct data when profile data is loaded", async () => {
    setMockProfileData({
      isLoading: false,
      data: {
        username: "TestUser",
        level: 2
      }
    });

    await render(<ProfileScreen />);

    expect(screen.getByTestId("profile-header")).toHaveTextContent("TestUser, Level 2");
    expect(screen.getByTestId("profile-header")).toHaveProp("accessibilityState", { busy: false });
    expect(screen.getByTestId("journal-preview")).toBeTruthy();
  });

  it("should not render the invite friend card (it lives on /social)", async () => {
    setMockProfileData({
      isLoading: false,
      data: {
        username: "TestUser"
      }
    });

    await render(<ProfileScreen />);

    expect(screen.queryByTestId("invite-friend-card")).toBeNull();
  });
});
