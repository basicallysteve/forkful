import { act, fireEvent, render, screen } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';
import { Text } from 'react-native';

import { OfflineBanner } from '@/components/OfflineBanner';
import { SaveButton } from '@/components/SaveButton';
import { configureDevReachability, OnlineProvider, useOnline, useRefetchOnReconnect } from '@/lib/online';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(), configure: jest.fn() },
}));

type State = { isConnected: boolean | null; isInternetReachable: boolean | null };
let emit: (state: State) => void;
const unsubscribe = jest.fn();

beforeEach(() => {
  unsubscribe.mockReset();
  (NetInfo.addEventListener as jest.Mock).mockReset().mockImplementation((listener: (s: State) => void) => {
    emit = (state) => act(() => listener(state));
    return unsubscribe;
  });
});

const online: State = { isConnected: true, isInternetReachable: true };
const offline: State = { isConnected: false, isInternetReachable: false };

function Screen({ onSave, refetch }: { onSave: () => void; refetch: () => void }) {
  useRefetchOnReconnect(refetch);
  return (
    <>
      <OfflineBanner />
      <SaveButton onPress={onSave} />
    </>
  );
}

async function renderScreen(onSave = jest.fn(), refetch = jest.fn()) {
  await render(
    <OnlineProvider>
      <Screen onSave={onSave} refetch={refetch} />
    </OnlineProvider>,
  );
  return { onSave, refetch };
}

describe('offline state', () => {
  it('shows no banner and an enabled Save button while online', async () => {
    await renderScreen();
    await emit(online);
    expect(screen.queryByText("You're offline")).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows the banner and disables Save when the network goes off', async () => {
    const { onSave } = await renderScreen();
    await emit(online);
    await emit(offline);
    expect(screen.getByText("You're offline")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('treats a connected but unreachable network as offline', async () => {
    await renderScreen();
    await emit({ isConnected: true, isInternetReachable: false });
    expect(screen.getByText("You're offline")).toBeTruthy();
  });

  it('assumes online while the state is still unknown', async () => {
    await renderScreen();
    await emit({ isConnected: null, isInternetReachable: null });
    expect(screen.queryByText("You're offline")).toBeNull();
  });

  it('hides the banner, enables Save and refetches when the network comes back', async () => {
    const { refetch } = await renderScreen();
    await emit(online);
    await emit(offline);
    expect(refetch).not.toHaveBeenCalled();
    await emit(online);
    expect(screen.queryByText("You're offline")).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('does not refetch on a repeated online event', async () => {
    const { refetch } = await renderScreen();
    await emit(online);
    await emit(online);
    expect(refetch).not.toHaveBeenCalled();
  });

  it('unsubscribes from NetInfo on unmount', async () => {
    const view = await render(
      <OnlineProvider>
        <Text>x</Text>
      </OnlineProvider>,
    );
    await view.unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('useOnline defaults to online without a provider', async () => {
    function Probe() {
      return <Text>{useOnline() ? 'on' : 'off'}</Text>;
    }
    await render(<Probe />);
    expect(screen.getByText('on')).toBeTruthy();
  });
});

describe('dev reachability override', () => {
  const g = globalThis as unknown as { __DEV__: boolean };
  const wasDev = g.__DEV__;
  const URL_VAR = 'EXPO_PUBLIC_NETINFO_REACHABILITY_URL';
  beforeEach(() => {
    (NetInfo.configure as jest.Mock).mockReset();
    delete process.env[URL_VAR];
  });
  afterEach(() => {
    g.__DEV__ = wasDev;
    delete process.env[URL_VAR];
  });

  it('configures NetInfo with the URL when the variable is set in dev', async () => {
    g.__DEV__ = true;
    process.env[URL_VAR] = 'http://localhost:3006/';
    configureDevReachability();
    expect(NetInfo.configure).toHaveBeenCalledTimes(1);
    const config = (NetInfo.configure as jest.Mock).mock.calls[0][0];
    expect(config.reachabilityUrl).toBe('http://localhost:3006/');
    expect(await config.reachabilityTest({ status: 204 })).toBe(true);
    expect(await config.reachabilityTest({ status: 200 })).toBe(true);
    expect(await config.reachabilityTest({ status: 500 })).toBe(false);
  });

  it('does nothing when the variable is unset', () => {
    g.__DEV__ = true;
    configureDevReachability();
    expect(NetInfo.configure).not.toHaveBeenCalled();
  });

  it('does nothing outside dev builds even when the variable is set', () => {
    g.__DEV__ = false;
    process.env[URL_VAR] = 'http://localhost:3006/';
    configureDevReachability();
    expect(NetInfo.configure).not.toHaveBeenCalled();
  });
});
