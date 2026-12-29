import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { PASSWORD_RULE_ERROR } from '@forkful/core/utils/password';

import ProfileScreen from '../app/(tabs)/profile';

jest.mock('@/lib/auth', () => ({
  API_URL: 'https://eatforkful.test',
  useAuth: () => ({ signOut: jest.fn() }),
}));

let mockOnline = true;
jest.mock('@/lib/online', () => ({ ...jest.requireActual('@/lib/online'), useOnline: () => mockOnline }));

const fetchMock = jest.fn();

const profile = {
  id: '7', username: 'maya', email: 'maya@example.com', hasPassword: true,
  cuisinePreferences: [], dietaryRestrictions: [], mealSlots: [], avatarUrl: null,
  marketingEmailOptIn: false, recipeSuggestionFrequency: 'weekly', pantryExpirationFrequency: 'daily',
  enableShoppingListPricingCollection: false, nutritionGoal: null,
};

// Placeholder values for the test only; they are not real credentials.
const CURRENT = 'Old-pass-1!';
const STRONG = 'New-pass-2@';

type Reply = { status: number; body?: unknown };
let me: typeof profile;
let patchReply: (body: Record<string, unknown>) => Reply;

function patches() {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([url, init]) => ({ url: url as string, body: JSON.parse(init.body) }));
}

async function fill(current: string, next: string, confirm: string) {
  await fireEvent.changeText(await screen.findByLabelText('Current password'), current);
  await fireEvent.changeText(screen.getByLabelText('New password'), next);
  await fireEvent.changeText(screen.getByLabelText('Confirm new password'), confirm);
}

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  me = profile;
  mockOnline = true;
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  patchReply = () => ({ status: 200, body: { ok: true } });
  fetchMock.mockImplementation(async (_url: string, init?: { method?: string; body?: string }) => {
    const r = init?.method === 'PATCH' ? patchReply(JSON.parse(init.body!)) : { status: 200, body: me };
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  });
});

describe('profile password change', () => {
  it('shows server-side strength error for a weak password (aaaaaaaa)', async () => {
    // Mirrors PATCH /api/users/[id]: a weak newPassword is a 400 with PASSWORD_RULE_ERROR.
    patchReply = () => ({ status: 400, body: { error: PASSWORD_RULE_ERROR } });
    await render(<ProfileScreen />);
    await fill(CURRENT, 'aaaaaaaa', 'aaaaaaaa');
    await fireEvent.press(screen.getByRole('button', { name: 'Update Password' }));
    expect(await screen.findByText(PASSWORD_RULE_ERROR)).toBeTruthy();
    expect(patches()).toEqual([{ url: '/api/users/7', body: { action: 'password', currentPassword: CURRENT, newPassword: 'aaaaaaaa' } }]);
    expect(screen.queryByText('Saved ✓')).toBeNull();
  });

  it('sends a strong password, shows Saved and clears the fields', async () => {
    await render(<ProfileScreen />);
    await fill(CURRENT, STRONG, STRONG);
    await fireEvent.press(screen.getByRole('button', { name: 'Update Password' }));
    expect(await screen.findByText('Saved ✓')).toBeTruthy();
    expect(patches()).toEqual([{ url: '/api/users/7', body: { action: 'password', currentPassword: CURRENT, newPassword: STRONG } }]);
    expect(screen.getByLabelText('Current password').props.value).toBe('');
    expect(screen.getByLabelText('New password').props.value).toBe('');
    expect(screen.getByLabelText('Confirm new password').props.value).toBe('');
  });

  it('shows the server message when the current password is wrong', async () => {
    patchReply = () => ({ status: 400, body: { error: 'Current password is incorrect' } });
    await render(<ProfileScreen />);
    await fill('wrong', STRONG, STRONG);
    await fireEvent.press(screen.getByRole('button', { name: 'Update Password' }));
    expect(await screen.findByText('Current password is incorrect')).toBeTruthy();
  });

  it('disables Update Password until all fields are filled and the two new passwords match', async () => {
    await render(<ProfileScreen />);
    const button = async () => screen.getByRole('button', { name: 'Update Password' });
    await screen.findByLabelText('Current password');
    expect(await button()).toBeDisabled();
    await fill(CURRENT, STRONG, 'different');
    expect(await button()).toBeDisabled();
    expect(screen.getByText('Passwords do not match.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), STRONG);
    expect(await button()).toBeEnabled();
    expect(screen.queryByText('Passwords do not match.')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Current password'), '');
    expect(await button()).toBeDisabled();
    expect(patches()).toEqual([]);
  });

  it('hides the passwords by default and toggles each field with its own show/hide button', async () => {
    await render(<ProfileScreen />);
    const current = await screen.findByLabelText('Current password');
    expect(current.props.secureTextEntry).toBe(true);
    expect(screen.getByLabelText('New password').props.secureTextEntry).toBe(true);
    expect(screen.getByLabelText('Confirm new password').props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Show new password' }));
    expect(screen.getByLabelText('New password').props.secureTextEntry).toBe(false);
    expect(screen.getByLabelText('Current password').props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Hide new password' }));
    expect(screen.getByLabelText('New password').props.secureTextEntry).toBe(true);
  });

  it('hides the whole section for OAuth-only users (no password)', async () => {
    me = { ...profile, hasPassword: false };
    await render(<ProfileScreen />);
    expect(await screen.findByText('maya')).toBeTruthy();
    expect(screen.queryByText('Password')).toBeNull();
    expect(screen.queryByLabelText('Current password')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Update Password' })).toBeNull();
  });

  it('shows the section for users with a password', async () => {
    await render(<ProfileScreen />);
    expect(await screen.findByRole('header', { name: 'Password' })).toBeTruthy();
  });

  it('disables Update Password while offline even when the form is valid', async () => {
    mockOnline = false;
    await render(<ProfileScreen />);
    await fill(CURRENT, STRONG, STRONG);
    expect(screen.getByRole('button', { name: 'Update Password' })).toBeDisabled();
  });

  it('keeps taps working with a field focused and lifts content above the keyboard', async () => {
    await render(<ProfileScreen />);
    await screen.findByLabelText('Current password');
    // Walk up from a field to the ScrollView that holds it.
    let scroll = screen.getByLabelText('Current password').parent;
    while (scroll && scroll.props.keyboardShouldPersistTaps === undefined) scroll = scroll.parent;
    expect(scroll).toBeTruthy();
    expect(scroll!.props.keyboardShouldPersistTaps).toBe('handled');
    expect(scroll!.props.automaticallyAdjustKeyboardInsets).toBe(true);
  });

  it('never writes the passwords to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    await render(<ProfileScreen />);
    await fill(CURRENT, STRONG, STRONG);
    await fireEvent.press(screen.getByRole('button', { name: 'Update Password' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    expect(logged).not.toContain(CURRENT);
    expect(logged).not.toContain(STRONG);
    spies.forEach((s) => s.mockRestore());
  });
});
