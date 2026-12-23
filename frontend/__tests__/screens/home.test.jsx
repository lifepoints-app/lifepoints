import { render, screen } from "@testing-library/react-native";

import HomeScreen from "@/app/(tabs)/home";
import { useHome } from "@/hooks/useHome";

const mockRefreshHomeData = jest.fn();

jest.mock("@/hooks/useHome", () => ({
  useHome: jest.fn()
}));

jest.mock("@/components/layout/ScreenWrapper", () => {
  const { View } = require("react-native");
  return function ScreenWrapper({ children }) {
    return <View testID="screen-wrapper">{children}</View>;
  };
});

jest.mock("@/components/layout/AnimatedScreenList", () => {
  const { FlatList } = require("react-native");
  return function AnimatedScreenList(props) {
    return <FlatList {...props} testID="animated-screen-list" />;
  };
});

jest.mock("@/components/ui/SectionHeader", () => {
  const { Text } = require("react-native");
  return function SectionHeader({ title }) {
    return <Text testID="section-header">{title}</Text>;
  };
});

jest.mock("@/components/home/FeedItem", () => {
  const { Text } = require("react-native");
  return function FeedItem({ id, title, isLoading }) {
    return (
      <Text testID={`feed-item-${id}`} accessibilityState={{ busy: isLoading }}>
        {title}
      </Text>
    );
  };
});

const setMockHomeData = (changes = {}) => {
  useHome.mockReturnValue({
    isLoading: false,
    isRefreshing: false,
    feedItems: [],
    refreshHomeData: mockRefreshHomeData,
    ...changes
  });
};

describe("HomeScreen", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    setMockHomeData({ isLoading: true });
  });

  it("should render the feed list while isLoading is true", async () => {
    await render(<HomeScreen />);

    expect(screen.getByTestId("animated-screen-list")).toBeTruthy();
  });

  it("should render the feed items correctly when data is loaded", async () => {
    setMockHomeData({
      feedItems: [
        { id: "1", title: "First Post" },
        { id: "2", title: "Second Post" }
      ]
    });

    await render(<HomeScreen />);

    // Jeder Post bekommt seine eigenen Daten und ist kein Skeleton mehr
    [
      ["feed-item-1", "First Post"],
      ["feed-item-2", "Second Post"]
    ].forEach(([testId, title]) => {
      expect(screen.getByTestId(testId)).toHaveTextContent(title);
      expect(screen.getByTestId(testId)).toHaveProp("accessibilityState", { busy: false });
    });
  });
});
