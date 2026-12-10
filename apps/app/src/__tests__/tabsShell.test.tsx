import { act, render, screen } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';

import { OnlineProvider } from '@/lib/online';
import TabsLayout from '../app/(tabs)/_layout';

let mockScreenOptions: Record<string, unknown> = {};

jest.mock('expo-router', () => {
  const Tabs = ({ screenOptions }: { screenOptions: Record<string, unknown> }) => {
    mockScreenOptions = screenOptions;
    return null;
  };
  const Screen = () => null;
  Screen.displayName = "Screen";
  Tabs.Screen = Screen;
  return { Tabs };
});

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(), configure: jest.fn() },
}));

let emit: (connected: boolean) => void;

beforeEach(() => {
  mockScreenOptions = {};
  (NetInfo.addEventListener as jest.Mock).mockReset().mockImplementation((listener: (s: object) => void) => {
    emit = (connected) => act(() => listener({ isConnected: connected, isInternetReachable: connected }));
    return jest.fn();
  });
});

describe('tab shell offline layout', () => {
  it('keeps the header top inset while online', async () => {
    await render(
      <OnlineProvider>
        <TabsLayout />
      </OnlineProvider>,
    );
    expect(mockScreenOptions.headerStatusBarHeight).toBeUndefined();
  });

  it('drops the header top inset while the banner covers the status bar, and restores it on reconnect', async () => {
    await render(
      <OnlineProvider>
        <TabsLayout />
      </OnlineProvider>,
    );
    await emit(false);
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(mockScreenOptions.headerStatusBarHeight).toBe(0);
    await emit(true);
    expect(screen.queryByText("You're offline")).toBeNull();
    expect(mockScreenOptions.headerStatusBarHeight).toBeUndefined();
  });
});
