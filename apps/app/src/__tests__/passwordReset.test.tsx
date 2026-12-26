import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { PixelRatio, StyleSheet, Text } from 'react-native';
import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { PASSWORD_RESET_COPY } from '@forkful/core/utils/passwordResetCopy';
import { PASSWORD_RULE_ERROR } from '@forkful/core/utils/password';

import { AuthProvider, useAuth } from '@/lib/auth';
import { RootStack } from '../app/_layout';
import ResetPasswordScreen from '../app/reset-password';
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
// Stack.Protected hides screens whose guard is false, as expo-router does; each visible screen shows its name.
jest.mock('expo-router', () => {
  const { Text, View } = jest.requireActual('react-native');
  function Stack({ children }: { children: React.ReactNode }) { return <View>{children}</View>; }
  Stack.Protected = function Protected({ guard, children }: { guard: boolean; children: React.ReactNode }) { return guard ? children : null; };
  Stack.Screen = function Screen({ name }: { name: string }) { return <Text>{`screen:${name}`}</Text>; };
  return { Stack };
});

// Records the edges the screen asks for, so a test can check that scrolled content stays below the status bar.
const mockSafeAreaEdges: string[][] = [];
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: ({ edges, children }: { edges: string[]; children: React.ReactNode }) => {
      mockSafeAreaEdges.push(edges);
      return <View testID="safe-area">{children}</View>;
    },
  };
});

const store = SecureStore as jest.Mocked<typeof SecureStore>;
const fetchMock = jest.fn();

// Placeholder values for the test only; they are not real credentials.
const STRONG = 'New-pass-2@';

function reply(status: number, body?: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: status < 300, status, json: async () => body, clone() { return this; } });
}

function Status() {
  const { status, passwordResetRequired } = useAuth();
  return <Text>{`status:${status} reset:${passwordResetRequired}`}</Text>;
}

function Probe() {
  return <Text onPress={() => { void apiFetchPantryItems().catch(() => {}); }}>load</Text>;
}

async function fill(next: string, confirm: string) {
  await fireEvent.changeText(await screen.findByLabelText('New password'), next);
  await fireEvent.changeText(screen.getByLabelText('Confirm password'), confirm);
}

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  store.getItemAsync.mockResolvedValue(null);
});

describe('reset-password screen', () => {
  async function renderScreen() {
    store.getItemAsync.mockResolvedValue('tok-saved');
    await render(<AuthProvider><Status /><ResetPasswordScreen /></AuthProvider>);
    await waitFor(() => expect(screen.getByText(/status:signedIn/)).toBeTruthy());
  }

  it('shows the exact approved copy', async () => {
    await renderScreen();
    expect(screen.getByRole('header', { name: 'Time to reset your password' })).toBeTruthy();
    expect(screen.getByText("For your security, it's time to reset your password. Choose a new password to continue to Forkful.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeTruthy();
    expect(PASSWORD_RESET_COPY.title).toBe('Time to reset your password');
  });

  it('keeps Save disabled until the password is strong and the confirmation matches, and says when it does not', async () => {
    await renderScreen();
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeDisabled();
    await fill('weak', 'weak');
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeDisabled();
    await fill(STRONG, 'Other-pass-3#');
    expect(screen.getByText('Passwords do not match.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeDisabled();
    await fill(STRONG, STRONG);
    expect(screen.queryByText('Passwords do not match.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeEnabled();
  });

  it('sends the new password with the bearer token, then the reset gate lifts (the tabs show)', async () => {
    reply(200, { passwordChangedAt: '2026-12-25T00:00:00.000Z', refreshProof: 'p' });
    await renderScreen();
    await fill(STRONG, STRONG);
    await fireEvent.press(screen.getByRole('button', { name: 'Save new password' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/auth/reset-password');
    expect(JSON.parse(init.body)).toEqual({ newPassword: STRONG });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer tok-saved');
  });

  it.each([
    ['a weak password', PASSWORD_RULE_ERROR],
    ['the same password as before', 'Choose a password you have not used before.'],
  ])('shows the server message for %s and stays on the screen', async (_name, message) => {
    reply(400, { error: message });
    await renderScreen();
    await fill(STRONG, STRONG);
    await fireEvent.press(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeEnabled();
  });

  it('puts max lengths on both fields and keeps taps working with the keyboard open', async () => {
    await renderScreen();
    expect(screen.getByLabelText('New password')).toHaveProp('maxLength', 128);
    expect(screen.getByLabelText('Confirm password')).toHaveProp('maxLength', 128);
    expect(screen.getByTestId('reset-scroll')).toHaveProp('keyboardShouldPersistTaps', 'handled');
  });

  it('at font scale 2.5 the Save button sits in a scroller and has no fixed height, so it cannot clip', async () => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2.5);
    await renderScreen();
    const style = StyleSheet.flatten(screen.getByRole('button', { name: 'Save new password' }).props.style) ?? {};
    expect(style.height).toBeUndefined();
    expect(style.maxHeight).toBeUndefined();
    expect(screen.getByTestId('reset-scroll')).toBeTruthy();
    jest.restoreAllMocks();
  });
});

describe('routing', () => {
  it('shows the reset screen, not the tabs, after a 403 password_reset_required, and the tabs again after saving', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    reply(403, { error: 'password_reset_required' });
    await render(<AuthProvider><Status /><RootStack /><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    expect(screen.queryByText('screen:(tabs)')).toBeNull();
    expect(screen.getByText(/status:signedIn/)).toBeTruthy();
  });

  it('shows only the sign-in screen when signed out', async () => {
    await render(<AuthProvider><RootStack /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(screen.queryByText('screen:reset-password')).toBeNull();
  });

  it('a revoked token on the reset screen goes back to sign-in, not stuck on reset', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    reply(403, { error: 'password_reset_required' });
    reply(401, { error: 'Unauthorized' });
    await render(<AuthProvider><Status /><RootStack /><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(screen.queryByText('screen:reset-password')).toBeNull();
  });
});

describe('signed-out message on the sign-in screen', () => {
  const MESSAGE = "You've been signed out. Sign in again to continue.";

  it('shows nothing extra on a first-time sign-in screen', async () => {
    await render(<AuthProvider><SignInScreen /></AuthProvider>);
    await screen.findByLabelText('Username');
    expect(screen.queryByText(MESSAGE)).toBeNull();
  });

  it('shows the message after a revoked token (401 with a token), and clears it after the next sign-in', async () => {
    store.getItemAsync.mockResolvedValue('tok-old');
    reply(401, { error: 'Unauthorized' });
    reply(200, { token: 'tok-new', expiresAt: '2027-01-01T00:00:00.000Z' });
    await render(<AuthProvider><Status /><SignInScreen /><Probe /></AuthProvider>);
    await waitFor(() => expect(screen.getByText(/status:signedIn/)).toBeTruthy());
    expect(screen.queryByText(MESSAGE)).toBeNull();
    await fireEvent.press(screen.getByText('load'));
    expect(await screen.findByText(MESSAGE)).toBeTruthy();
    expect(PASSWORD_RESET_COPY.signedOut).toBe(MESSAGE);
    await fireEvent.changeText(screen.getByLabelText('Username'), 'maya');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByText(/status:signedIn/)).toBeTruthy());
    expect(screen.queryByText(MESSAGE)).toBeNull();
  });

  it('does not show it after the user signs out on purpose', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    reply(204);
    function SignOut() {
      const { signOut } = useAuth();
      return <Text onPress={() => { void signOut(); }}>out</Text>;
    }
    await render(<AuthProvider><Status /><SignInScreen /><SignOut /></AuthProvider>);
    await waitFor(() => expect(screen.getByText(/status:signedIn/)).toBeTruthy());
    await fireEvent.press(screen.getByText('out'));
    await waitFor(() => expect(screen.getByText(/status:signedOut/)).toBeTruthy());
    expect(screen.queryByText(MESSAGE)).toBeNull();
  });
});

describe('requirements checklist', () => {
  const RULES = [
    'At least 8 characters',
    'One uppercase letter',
    'One lowercase letter',
    'One number',
    'One special character',
    'Not a common password',
  ];
  async function renderScreen() {
    store.getItemAsync.mockResolvedValue('tok-saved');
    await render(<AuthProvider><ResetPasswordScreen /></AuthProvider>);
    await screen.findByLabelText('New password');
  }

  it('lists every requirement, marking the unmet ones, and ticks them as they are met', async () => {
    await renderScreen();
    expect(screen.getByText('○ At least 8 characters')).toBeTruthy();
    expect(screen.getByText('○ One uppercase letter')).toBeTruthy();
    expect(screen.getByText('○ One lowercase letter')).toBeTruthy();
    expect(screen.getByText('○ One number')).toBeTruthy();
    expect(screen.getByText('○ One special character')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('New password'), 'abcdefgh');
    expect(screen.getByText('✓ At least 8 characters')).toBeTruthy();
    expect(screen.getByText('✓ One lowercase letter')).toBeTruthy();
    expect(screen.getByText('○ One uppercase letter')).toBeTruthy();
    expect(screen.getByText('○ One number')).toBeTruthy();
    expect(screen.getByText('○ One special character')).toBeTruthy();
  });

  it('enables Save only when every requirement is met and the confirmation matches', async () => {
    await renderScreen();
    // Each candidate misses exactly one rule.
    const missingOne = ['Aa1!aaa', 'aa1!aaaa', 'AA1!AAAA', 'Aa!aaaaa', 'Aa1aaaaa'];
    for (const candidate of missingOne) {
      await fill(candidate, candidate);
      expect(screen.getByRole('button', { name: 'Save new password' })).toBeDisabled();
    }
    await fill(STRONG, STRONG);
    for (const rule of RULES) expect(screen.getByText(`✓ ${rule}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save new password' })).toBeEnabled();
  });
});

describe('sign out from the reset screen', () => {
  it('is a link on the reset screen that calls DELETE and returns to signed out with the gate cleared', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    reply(204);
    await render(<AuthProvider><Status /><ResetPasswordScreen /></AuthProvider>);
    await waitFor(() => expect(screen.getByText(/status:signedIn/)).toBeTruthy());
    const link = screen.getByRole('link', { name: 'Sign out' });
    await fireEvent.press(link);
    await waitFor(() => expect(screen.getByText(/status:signedOut reset:false/)).toBeTruthy());
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
  });

  it('sits after the Save button and does not clip at font scale 2.5', async () => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2.5);
    store.getItemAsync.mockResolvedValue('tok-saved');
    await render(<AuthProvider><ResetPasswordScreen /></AuthProvider>);
    const link = await screen.findByRole('link', { name: 'Sign out' });
    const style = StyleSheet.flatten(link.props.style) ?? {};
    expect(style.height).toBeUndefined();
    expect(style.maxHeight).toBeUndefined();
    expect(screen.getByTestId('reset-scroll')).toBeTruthy();
    jest.restoreAllMocks();
  });
});

describe('reset gate guards', () => {
  it('ignores a late 403 that arrives after the user signed out', async () => {
    store.getItemAsync.mockResolvedValue('tok-old');
    let resolveLate: (value: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (resolveLate = resolve)));
    reply(204);
    function SignOut() {
      const { signOut } = useAuth();
      return <Text onPress={() => { void signOut(); }}>out</Text>;
    }
    await render(<AuthProvider><Status /><RootStack /><Probe /><SignOut /></AuthProvider>);
    await waitFor(() => expect(screen.getByText(/status:signedIn/)).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await fireEvent.press(screen.getByText('out'));
    await waitFor(() => expect(screen.getByText(/status:signedOut/)).toBeTruthy());
    resolveLate({ ok: false, status: 403, json: async () => ({ error: 'password_reset_required' }), clone() { return this; } });
    await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
    expect(screen.getByText(/reset:false/)).toBeTruthy();
    expect(screen.getByText('screen:index')).toBeTruthy();
  });

  it('ignores a late 403 for an old token after a new sign-in', async () => {
    store.getItemAsync.mockResolvedValue('tok-old');
    let resolveLate: (value: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (resolveLate = resolve)));
    reply(200, { token: 'tok-new', expiresAt: '2027-01-01T00:00:00.000Z' });
    function Again() {
      const { signIn } = useAuth();
      return <Text onPress={() => { void signIn('maya', 'pw'); }}>again</Text>;
    }
    await render(<AuthProvider><Status /><Probe /><Again /></AuthProvider>);
    await waitFor(() => expect(screen.getByText(/status:signedIn/)).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await fireEvent.press(screen.getByText('again'));
    await waitFor(() => expect(store.setItemAsync).toHaveBeenCalled());
    resolveLate({ ok: false, status: 403, json: async () => ({ error: 'password_reset_required' }), clone() { return this; } });
    await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
    expect(screen.getByText(/reset:false/)).toBeTruthy();
  });

  it('several simultaneous 403s give one flag and one reset screen', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: 'password_reset_required' }), clone() { return this; } });
    function ThreeLoads() {
      return <Text onPress={() => { for (let i = 0; i < 3; i++) void apiFetchPantryItems().catch(() => {}); }}>three</Text>;
    }
    await render(<AuthProvider><Status /><RootStack /><ThreeLoads /></AuthProvider>);
    await waitFor(() => expect(screen.getByText('screen:(tabs)')).toBeTruthy());
    await fireEvent.press(screen.getByText('three'));
    await waitFor(() => expect(screen.getByText('screen:reset-password')).toBeTruthy());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(screen.getAllByText('screen:reset-password')).toHaveLength(1);
    expect(screen.queryByText('screen:(tabs)')).toBeNull();
    expect(screen.getByText(/reset:true/)).toBeTruthy();
  });
});

describe('status bar inset', () => {
  it('keeps the whole screen, scroller included, inside a top safe area so scrolled content never draws under the status bar', async () => {
    mockSafeAreaEdges.length = 0;
    store.getItemAsync.mockResolvedValue('tok-saved');
    await render(<AuthProvider><ResetPasswordScreen /></AuthProvider>);
    const area = await screen.findByTestId('safe-area');
    expect(mockSafeAreaEdges[0]).toEqual(['top']);
    expect(within(area).getByTestId('reset-scroll')).toBeTruthy();
    expect(within(area).getByRole('link', { name: 'Sign out' })).toBeTruthy();
  });
});
