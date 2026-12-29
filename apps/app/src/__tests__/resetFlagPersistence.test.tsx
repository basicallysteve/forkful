import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import * as Sentry from '@sentry/react-native';
import { Text } from 'react-native';
import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry';
import { resetApiClient } from '@forkful/core/lib/api/client';

import { AuthProvider, useAuth } from '@/lib/auth';
import { RootStack } from '../app/_layout';
import SignInScreen from '../app/index';

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@/lib/sentry', () => ({ initSentry: jest.fn() }));
jest.mock('../../global.css', () => ({}), { virtual: true });
jest.mock('expo-router', () => {
  const { Text: T, View } = jest.requireActual('react-native');
  function Stack({ children }: { children: React.ReactNode }) { return <View>{children}</View>; }
  Stack.Protected = function Protected({ guard, children }: { guard: boolean; children: React.ReactNode }) { return guard ? children : null; };
  Stack.Screen = function Screen({ name }: { name: string }) { return <T>{`screen:${name}`}</T>; };
  return { Stack };
});

const store = SecureStore as jest.Mocked<typeof SecureStore>;
const fetchMock = jest.fn();
const FLAG_KEY = 'forkful.passwordResetRequired';

// Stored values by key, like the keychain: a token and (optionally) the "password reset required" flag.
function keychain(values: Record<string, string>) {
  store.getItemAsync.mockImplementation(async (key: string) => values[key] ?? null);
}

function reply(status: number, body?: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: status < 300, status, json: async () => body, clone() { return this; } });
}

const flagWrites = () => store.setItemAsync.mock.calls.filter(([key]) => key === FLAG_KEY);
const flagDeletes = () => store.deleteItemAsync.mock.calls.filter(([key]) => key === FLAG_KEY);

function Probe() {
  return <Text onPress={() => { void apiFetchPantryItems().catch(() => {}); }}>load</Text>;
}

function Actions() {
  const { signOut, completePasswordReset } = useAuth();
  return (
    <>
      <Text onPress={() => { void signOut(); }}>sign-out</Text>
      <Text onPress={completePasswordReset}>reset-done</Text>
    </>
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  store.getItemAsync.mockResolvedValue(null);
});

describe('offline cold start for a flagged user', () => {
  it('shows the reset screen straight away, before any request answers', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    fetchMock.mockReturnValue(new Promise(() => {})); // the server never answers
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    expect(screen.queryByText('screen:(tabs)')).toBeNull();
  });

  it('stays on the reset screen when the server is unreachable (the flag is kept)', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByText('screen:reset-password')).toBeTruthy();
    expect(flagDeletes()).toHaveLength(0);
  });

  it('lets a stale flag go: when the server says the gate is open the tabs show and the flag is cleared', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    reply(200, []);
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
    expect(screen.queryByText('screen:reset-password')).toBeNull();
    expect(flagDeletes().length).toBeGreaterThan(0);
  });

  it('keeps the flag when the server still says the reset is required', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    reply(403, { error: 'password_reset_required' });
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    expect(flagDeletes()).toHaveLength(0);
  });

  it('a probe answer that arrives after the user signed out changes nothing', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    let answer: (res: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await render(<AuthProvider><RootStack /><Actions /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}), clone() { return this; } });
    await fireEvent.press(screen.getByText('sign-out'));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    answer({ ok: true, status: 200, json: async () => [], clone() { return this; } });
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(screen.queryByText('screen:(tabs)')).toBeNull();
  });

  it('leaves loading and ends on sign-in when the keychain cannot read the token, and reports it', async () => {
    const boom = new Error('keychain read failed');
    store.getItemAsync.mockImplementation(async (key: string) => {
      if (key === 'forkful.accessToken') throw boom;
      return '1';
    });
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(screen.queryByText('screen:reset-password')).toBeNull();
    expect(Sentry.captureException).toHaveBeenCalledWith(boom);
  });

  it('ignores a flag with no token (nothing to reset)', async () => {
    keychain({ [FLAG_KEY]: '1' });
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(screen.queryByText('screen:reset-password')).toBeNull();
  });

  it('only a stored "1" counts as the flag', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: 'tok-saved' });
    reply(200, []);
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
  });
});

describe('the persisted flag follows the reset gate', () => {
  it('is saved when the server says the password must be reset', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved' });
    reply(403, { error: 'password_reset_required' });
    await render(<AuthProvider><RootStack /><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    expect(flagWrites()).toEqual([[FLAG_KEY, '1', expect.anything()]]);
  });

  it('is cleared when the reset is saved', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    fetchMock.mockReturnValue(new Promise(() => {}));
    await render(<AuthProvider><RootStack /><Actions /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    await fireEvent.press(screen.getByText('reset-done'));
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
    expect(flagDeletes().length).toBeGreaterThan(0);
  });

  it('is cleared on sign-out', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    fetchMock.mockReturnValue(new Promise(() => {}));
    await render(<AuthProvider><RootStack /><Actions /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}), clone() { return this; } });
    await fireEvent.press(screen.getByText('sign-out'));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(flagDeletes().length).toBeGreaterThan(0);
  });

  it('is cleared when the token is revoked (401)', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    reply(401, { error: 'Unauthorized' });
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(flagDeletes().length).toBeGreaterThan(0);
  });

  it('is retried on the next sign-in when the keychain refused to delete it', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved', [FLAG_KEY]: '1' });
    store.deleteItemAsync.mockImplementation(async (key: string) => { if (key === FLAG_KEY && store.deleteItemAsync.mock.calls.length === 1) throw new Error('keychain'); });
    fetchMock.mockReturnValue(new Promise(() => {}));
    const ctx: { current?: ReturnType<typeof useAuth> } = {};
    function Grab() { Object.assign(ctx, { current: useAuth() }); return null; }
    await render(<AuthProvider><RootStack /><Grab /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    ctx.current!.completePasswordReset();
    await waitFor(() => expect(flagDeletes()).toHaveLength(1));
    reply(200, { token: 'tok-new', expiresAt: '2030-01-01' });
    await ctx.current!.signIn('maya', 'a-placeholder');
    await waitFor(() => expect(flagDeletes()).toHaveLength(2));
  });

  it('is not touched when it was never set (a plain sign-out does not write to the keychain for it)', async () => {
    keychain({ 'forkful.accessToken': 'tok-saved' });
    reply(200, {});
    await render(<AuthProvider><RootStack /><Actions /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
    await fireEvent.press(screen.getByText('sign-out'));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(flagDeletes()).toHaveLength(0);
  });
});

describe('sign-in heading at the largest text size', () => {
  it('stays on one line and shrinks to fit instead of breaking mid-word', async () => {
    keychain({});
    await render(<AuthProvider><SignInScreen /></AuthProvider>);
    const heading = await screen.findByRole('header');
    expect(heading.props.numberOfLines).toBe(1);
    expect(heading.props.adjustsFontSizeToFit).toBe(true);
    expect(heading.props.minimumFontScale).toBeGreaterThan(0);
  });
});
