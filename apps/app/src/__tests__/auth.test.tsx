import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { Pressable, Text } from 'react-native';
import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry';
import { resetApiClient } from '@forkful/core/lib/api/client';

import * as Sentry from '@sentry/react-native';

import { AuthProvider, useAuth } from '@/lib/auth';
import SignInScreen from '../app/index';

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const store = SecureStore as jest.Mocked<typeof SecureStore>;
const fetchMock = jest.fn();

function reply(status: number, body?: unknown) {
  fetchMock.mockResolvedValueOnce({ ok: status < 300, status, json: async () => body });
}

// The sign-out tests need only the button; the Profile screen (own tests in profile.test.tsx) also fetches the profile.
function ProfileScreen() {
  const { signOut } = useAuth();
  return (
    <Pressable accessibilityRole="button" onPress={signOut}>
      <Text>Sign out</Text>
    </Pressable>
  );
}

function Status() {
  const { status } = useAuth();
  return <Text>{`status:${status}`}</Text>;
}

async function renderApp(ui: React.ReactElement) {
  await render(
    <AuthProvider>
      <Status />
      {ui}
    </AuthProvider>,
  );
}

async function submit(username: string, password: string) {
  await fireEvent.changeText(await screen.findByLabelText('Username'), username);
  await fireEvent.changeText(screen.getByLabelText('Password'), password);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  store.getItemAsync.mockResolvedValue(null);
});

describe('sign-in screen', () => {
  it('shows the EatForkful heading', async () => {
    await renderApp(<SignInScreen />);
    expect(await screen.findByRole('header', { name: 'EatForkful' })).toBeTruthy();
  });

  it('keeps Sign in disabled while the username is empty', async () => {
    await renderApp(<SignInScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Password'), 'secret');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Username'), 'maya');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  it('shows the server message for a wrong password', async () => {
    reply(401, { error: 'Invalid username or password' });
    await renderApp(<SignInScreen />);
    await submit('maya', 'bad');
    expect(await screen.findByText('Invalid username or password')).toBeTruthy();
    expect(store.setItemAsync).not.toHaveBeenCalled();
  });

  it('shows the friendly error and stays signed out when the token POST is redirected (308, unreadable body)', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 308,
      type: 'basic',
      json: async () => {
        throw new SyntaxError('JSON Parse error: Unexpected character: <');
      },
    });
    await renderApp(<SignInScreen />);
    await submit('maya', 'pw');
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(screen.getByText('status:signedOut')).toBeTruthy();
    expect(store.setItemAsync).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0][1].redirect).toBe('manual');
  });

  it('shows the waitlist message for a waitlisted account', async () => {
    const msg = "Your account is on the waitlist. We'll email you when your invite is ready.";
    reply(403, { error: msg, code: 'WAITLISTED' });
    await renderApp(<SignInScreen />);
    await submit('maya', 'pw');
    expect(await screen.findByText(msg)).toBeTruthy();
  });

  it('stores the token in SecureStore and becomes signed in', async () => {
    reply(200, { token: 'tok-1', expiresAt: '2027-01-01T00:00:00.000Z' });
    await renderApp(<SignInScreen />);
    await submit(' maya ', 'pw');
    await waitFor(() => expect(screen.getByText('status:signedIn')).toBeTruthy());
    expect(store.setItemAsync).toHaveBeenCalledWith('forkful.accessToken', 'tok-1', expect.objectContaining({ keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' }));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/auth/token');
    expect(JSON.parse(init.body)).toEqual({ username: 'maya', password: 'pw' });
  });
});

describe('launch', () => {
  it('is signed out when SecureStore is empty', async () => {
    await renderApp(<SignInScreen />);
    await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
  });

  it('is signed in when SecureStore holds a token, and sends it as a bearer token', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    reply(204);
    await renderApp(<ProfileScreen />);
    await waitFor(() => expect(screen.getByText('status:signedIn')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3000/api/auth/token');
    expect(init.method).toBe('DELETE');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer tok-saved');
  });
});

describe('sign out', () => {
  it('calls DELETE, clears the keychain and returns to signed out', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    reply(204);
    await renderApp(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
    expect(store.deleteItemAsync).toHaveBeenCalledWith('forkful.accessToken', expect.objectContaining({ keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' }));
  });

  it('still clears the keychain when the revoke call fails', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await renderApp(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
    expect(store.deleteItemAsync).toHaveBeenCalledWith('forkful.accessToken', expect.objectContaining({ keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY' }));
  });
});

describe('hardening', () => {
  it('a 401 on an API call clears the keychain and returns to signed out', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    reply(401, { error: 'Unauthorized' });
    function Probe() {
      return <Text onPress={() => { void apiFetchPantryItems().catch(() => {}); }}>load</Text>;
    }
    await renderApp(<Probe />);
    await waitFor(() => expect(screen.getByText('status:signedIn')).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
    expect(store.deleteItemAsync).toHaveBeenCalled();
  });

  it('a wrong password does not clear the keychain or loop', async () => {
    reply(401, { error: 'Invalid username or password' });
    await renderApp(<SignInScreen />);
    await submit('maya', 'bad');
    expect(await screen.findByText('Invalid username or password')).toBeTruthy();
    expect(store.deleteItemAsync).not.toHaveBeenCalled();
  });

  it('signOut ends signed out even if clearToken throws', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    store.deleteItemAsync.mockRejectedValue(new Error('keychain locked'));
    reply(204);
    await renderApp(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('reports a keychain failure during a 401 sign-out', async () => {
    store.getItemAsync.mockResolvedValue('tok-saved');
    store.deleteItemAsync.mockRejectedValue(new Error('keychain locked'));
    reply(401, { error: 'Unauthorized' });
    function Probe() {
      return <Text onPress={() => { void apiFetchPantryItems().catch(() => {}); }}>load</Text>;
    }
    await renderApp(<Probe />);
    await waitFor(() => expect(screen.getByText('status:signedIn')).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await waitFor(() => expect(screen.getByText('status:signedOut')).toBeTruthy());
    await waitFor(() => expect(Sentry.captureException).toHaveBeenCalledTimes(1));
  });

  it('ignores a late 401 for an old token after a new sign-in', async () => {
    store.getItemAsync.mockResolvedValue('tok-old');
    let resolveStale: (value: unknown) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (resolveStale = resolve)));
    reply(200, { token: 'tok-new', expiresAt: '2027-01-01T00:00:00.000Z' });
    function Probe() {
      const { signIn } = useAuth();
      return (
        <>
          <Text onPress={() => { void apiFetchPantryItems().catch(() => {}); }}>load</Text>
          <Text onPress={() => { void signIn('maya', 'pw'); }}>again</Text>
        </>
      );
    }
    await renderApp(<Probe />);
    await waitFor(() => expect(screen.getByText('status:signedIn')).toBeTruthy());
    await fireEvent.press(screen.getByText('load'));
    await fireEvent.press(screen.getByText('again'));
    await waitFor(() => expect(store.setItemAsync).toHaveBeenCalled());
    resolveStale({ ok: false, status: 401, json: async () => ({}) });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    expect(screen.getByText('status:signedIn')).toBeTruthy();
    expect(store.deleteItemAsync).not.toHaveBeenCalled();
  });

  it('revokes the new token when saving it fails, and stays signed out', async () => {
    reply(200, { token: 'tok-new', expiresAt: '2027-01-01T00:00:00.000Z' });
    reply(204);
    store.setItemAsync.mockRejectedValue(new Error('keychain full'));
    await renderApp(<SignInScreen />);
    await submit('maya', 'pw');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [, init] = fetchMock.mock.calls[1];
    expect(init.method).toBe('DELETE');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer tok-new');
    expect(screen.getByText('status:signedOut')).toBeTruthy();
  });
});
