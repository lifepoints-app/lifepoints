/* global jest */
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockDismissAll = jest.fn();
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockDismiss = jest.fn();
const mockDismissTo = jest.fn();
const mockLinkTo = jest.fn();
const mockCanGoBack = jest.fn(() => true);
const mockUsePathname = jest.fn(() => "/");
const mockUseLocalSearchParams = jest.fn(() => ({}));

module.exports = {
  useRouter: () => ({
    replace: mockReplace,
    push: mockPush,
    back: mockBack,
    canGoBack: mockCanGoBack,
    dismissAll: mockDismissAll,
    navigate: mockNavigate,
    goBack: mockGoBack,
    dismiss: mockDismiss,
    dismissTo: mockDismissTo,
    linkTo: mockLinkTo
  }),
  router: {
    replace: mockReplace,
    push: mockPush,
    back: mockBack,
    canGoBack: mockCanGoBack,
    dismissAll: mockDismissAll,
    navigate: mockNavigate,
    goBack: mockGoBack,
    dismiss: mockDismiss,
    dismissTo: mockDismissTo,
    linkTo: mockLinkTo
  },
  usePathname: mockUsePathname,
  useLocalSearchParams: mockUseLocalSearchParams,
  Stack: {
    Screen: () => null
  }
};
