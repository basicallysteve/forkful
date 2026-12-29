import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';

import ProfileScreen from '../app/(tabs)/profile';

jest.mock('@/lib/auth', () => ({
  API_URL: 'https://eatforkful.test',
  useAuth: () => ({ signOut: jest.fn() }),
}));

const fetchMock = jest.fn();
const openURL = jest.spyOn(Linking, 'openURL');

const profile = {
  id: '7', username: 'maya', email: 'maya@example.com', hasPassword: true,
  cuisinePreferences: ['Italian'], dietaryRestrictions: ['Vegan'], mealSlots: ['Breakfast'], avatarUrl: null,
  marketingEmailOptIn: true, recipeSuggestionFrequency: 'weekly', pantryExpirationFrequency: 'daily',
  enableShoppingListPricingCollection: false, nutritionGoal: null,
};

type Reply = { status: number; body?: unknown };
let patchReply: (body: Record<string, unknown>) => Reply | Promise<Reply>;

function patches() {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([url, init]) => ({ url: url as string, body: JSON.parse(init.body) }));
}

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  openURL.mockResolvedValue(undefined);
  patchReply = () => ({ status: 200, body: { ok: true } });
  fetchMock.mockImplementation(async (_url: string, init?: { method?: string; body?: string }) => {
    const r = init?.method === 'PATCH' ? await patchReply(JSON.parse(init.body!)) : { status: 200, body: profile };
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  });
});

describe('profile screen', () => {
  it('shows the username and renders chips, switches and pickers from the profile', async () => {
    await render(<ProfileScreen />);
    expect(await screen.findByText('maya')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Italian' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Mexican' })).not.toBeSelected();
    expect(screen.getByRole('button', { name: 'Vegan' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Low-Carb' })).not.toBeSelected();
    expect(screen.getByRole('switch', { name: 'News and marketing emails' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Enable pricing/expiration collection' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Recipe suggestions: Weekly' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Pantry expiry reminders: Daily' })).toBeChecked();
  });

  it('saves a cuisine tap with both lists and shows Saved', async () => {
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mexican' }));
    expect(screen.getByRole('button', { name: 'Mexican' })).toBeSelected();
    await waitFor(() => expect(patches()).toEqual([{
      url: '/api/users/7',
      body: { action: 'preferences', cuisinePreferences: ['Italian', 'Mexican'], dietaryRestrictions: ['Vegan'] },
    }]));
    expect(await screen.findByText('Saved ✓')).toBeTruthy();
  });

  it('sends marketingEmailOptIn false with both frequencies when the switch goes off', async () => {
    await render(<ProfileScreen />);
    await fireEvent(await screen.findByRole('switch', { name: 'News and marketing emails' }), 'valueChange', false);
    await waitFor(() => expect(patches()).toEqual([{
      url: '/api/users/7',
      body: { action: 'emailPreferences', marketingEmailOptIn: false, recipeSuggestionFrequency: 'weekly', pantryExpirationFrequency: 'daily' },
    }]));
    expect(await screen.findByText('Saved ✓')).toBeTruthy();
  });

  it('saves a frequency change', async () => {
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Pantry expiry reminders: Never' }));
    await waitFor(() => expect(patches()[0].body).toEqual({
      action: 'emailPreferences', marketingEmailOptIn: true, recipeSuggestionFrequency: 'weekly', pantryExpirationFrequency: 'never',
    }));
  });

  it('saves the pricing collection switch', async () => {
    await render(<ProfileScreen />);
    await fireEvent(await screen.findByRole('switch', { name: 'Enable pricing/expiration collection' }), 'valueChange', true);
    await waitFor(() => expect(patches()).toEqual([{
      url: '/api/users/7',
      body: { action: 'shoppingPreferences', enableShoppingListPricingCollection: true },
    }]));
  });

  it('toggles the pricing switch and saves when its label is tapped', async () => {
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByText('Enable pricing/expiration collection'));
    await waitFor(() => expect(patches()).toEqual([{
      url: '/api/users/7',
      body: { action: 'shoppingPreferences', enableShoppingListPricingCollection: true },
    }]));
    expect(await screen.findByText('Saved ✓')).toBeTruthy();
  });

  it('toggles the marketing switch when its label is tapped', async () => {
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByText('News and marketing emails'));
    await waitFor(() => expect(patches()).toEqual([{
      url: '/api/users/7',
      body: { action: 'emailPreferences', marketingEmailOptIn: false, recipeSuggestionFrequency: 'weekly', pantryExpirationFrequency: 'daily' },
    }]));
  });

  it('exposes one switch per row, named by its label', async () => {
    await render(<ProfileScreen />);
    expect(await screen.findAllByRole('switch', { name: 'Enable pricing/expiration collection' })).toHaveLength(1);
    expect(screen.getAllByRole('switch', { name: 'News and marketing emails' })).toHaveLength(1);
  });

  it('reverts the control and shows the server message when a save fails', async () => {
    patchReply = () => ({ status: 400, body: { error: 'Invalid cuisine' } });
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mexican' }));
    expect(await screen.findByText('Invalid cuisine')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mexican' })).not.toBeSelected();
    expect(screen.queryByText('Saved ✓')).toBeNull();
  });

  it('reverts a switch and shows the connection message when fetch fails', async () => {
    // The App's runtime fetch is Expo's: its FetchError is a plain Error whose message is 'fetch failed: ...' (expo/src/winter/fetch/FetchErrors.ts).
    fetchMock.mockImplementation(async (_url: string, init?: { method?: string }) => {
      if (init?.method === 'PATCH') throw new Error('fetch failed: Could not connect to the server.');
      return { ok: true, status: 200, json: async () => profile };
    });
    await render(<ProfileScreen />);
    await fireEvent(await screen.findByRole('switch', { name: 'News and marketing emails' }), 'valueChange', false);
    expect(await screen.findByText('Could not save your changes. Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'News and marketing emails' })).toBeChecked();
  });

  it('serialises rapid taps and ends with the latest state', async () => {
    let release: () => void = () => {};
    const first = new Promise<Reply>((resolve) => { release = () => resolve({ status: 200, body: { ok: true } }); });
    let n = 0;
    patchReply = () => (n++ === 0 ? first : { status: 200, body: { ok: true } });
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mexican' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Asian' }));
    expect(patches()).toHaveLength(1);
    release();
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1].body.cuisinePreferences).toEqual(['Italian', 'Mexican', 'Asian']);
  });

  it('reverts to the last saved state when a save fails while another tap is pending', async () => {
    let fail: () => void = () => {};
    const first = new Promise<Reply>((resolve) => { fail = () => resolve({ status: 400, body: { error: 'Invalid cuisine' } }); });
    let n = 0;
    patchReply = () => (n++ === 0 ? first : { status: 200, body: { ok: true } });
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mexican' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Asian' }));
    fail();
    expect(await screen.findByText('Invalid cuisine')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Italian' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Mexican' })).not.toBeSelected();
    expect(screen.getByRole('button', { name: 'Asian' })).not.toBeSelected();
    expect(patches()).toHaveLength(1);
  });

  it('does not send a save when taps return the section to what was just saved', async () => {
    let release: () => void = () => {};
    const first = new Promise<Reply>((resolve) => { release = () => resolve({ status: 200, body: { ok: true } }); });
    patchReply = () => first;
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Mexican' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mexican' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mexican' }));
    release();
    expect(await screen.findByText('Saved ✓')).toBeTruthy();
    expect(patches()).toHaveLength(1);
  });

  it('shows an error line when the website cannot be opened', async () => {
    openURL.mockRejectedValue(new Error('No app can open this URL'));
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Close account' }));
    expect(await screen.findByText("Couldn't open the website. Try again.")).toBeTruthy();
  });

  it('opens the web profile page from Close account', async () => {
    await render(<ProfileScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Close account' }));
    expect(openURL).toHaveBeenCalledWith('https://eatforkful.test/profile');
  });

  it('still offers Sign out when the profile fails to load', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({ error: 'Profile down' }) }));
    await render(<ProfileScreen />);
    expect(await screen.findByText("Couldn't load your profile")).toBeTruthy();
    expect(screen.getByText('Could not load your profile because something went wrong on our side. Please try again in a moment.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('shows the headline and the short connection line when the request cannot connect', async () => {
    fetchMock.mockRejectedValue(new Error('fetch failed: Could not connect to the server.'));
    await render(<ProfileScreen />);
    expect(await screen.findByText("Couldn't load your profile")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('offers Try again on a load error, refetches on press and shows the profile on success', async () => {
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({ error: 'Profile down' }) }));
    await render(<ProfileScreen />);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    const callsBefore = fetchMock.mock.calls.length;
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => profile }));
    await fireEvent.press(retry);
    expect(fetchMock.mock.calls.length).toBe(callsBefore + 1);
    expect(await screen.findByText('maya')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('shows the bulb loader, labelled "Loading your profile", on the first load', async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await render(<ProfileScreen />);
    expect(screen.getByTestId('screen-loading')).toBeTruthy();
    expect(await screen.findByRole('progressbar', { name: 'Loading your profile' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('removes the loader once the profile arrives', async () => {
    await render(<ProfileScreen />);
    expect(await screen.findByText('maya')).toBeTruthy();
    expect(screen.queryByTestId('screen-loading')).toBeNull();
  });
});
