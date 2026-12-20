import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetPantryStore } from '@forkful/core/stores/pantry';

import { OnlineProvider } from '@/lib/online';
import PantryScreen from '../app/(tabs)/pantry';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => jest.fn()), configure: jest.fn() },
}));

// The native iOS date picker does not render in Jest. The stand-in is a button that picks 31 Dec 2026.
jest.mock('@expo/ui/community/datetime-picker', () => {
  const { Pressable, Text } = jest.requireActual('react-native');
  const DateTimePicker = ({ onValueChange }: { onValueChange: (e: unknown, d: Date) => void }) => (
    <Pressable accessibilityRole="button" accessibilityLabel="Pick expiry" onPress={() => onValueChange({ nativeEvent: {} }, new Date(2026, 11, 31))}>
      <Text>Pick expiry</Text>
    </Pressable>
  );
  // The package exports it both ways; the app imports the named one (the default import trips import/no-named-as-default).
  return { __esModule: true, default: DateTimePicker, DateTimePicker };
});

const fetchMock = jest.fn();
const yogurt = {
  id: 3, name: 'Greek yogurt', calories: 100, protein: 10, carbs: 4, fat: 0, fiber: 0, servingSize: 100, servingUnit: 'g',
  measurements: [{ unit: 'g' }, { unit: 'cup', gramsPerUnit: 245 }],
};
const listed = (id: number, extra: Record<string, unknown> = {}) => ({
  id, sourceType: 'food', food: { id: 3, name: 'Greek yogurt' }, addedDate: '2026-12-19T00:00:00.000Z', frozenDate: null, fillLevel: null,
  expirationDate: null, originalSize: { size: 2, unit: 'cup' }, currentSize: { size: 2, unit: 'cup' }, ...extra,
});

let stored: unknown[];
let posted: Record<string, unknown>[];
let postFails: boolean;
let searchBody: unknown;
let getCount: number;

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetPantryStore();
  stored = [];
  posted = [];
  postFails = false;
  searchBody = { suggested: [], pantry: [], foods: [yogurt], products: [] };
  getCount = 0;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const ok = (body: unknown, status = 200) => ({ ok: true, status, json: async () => body });
    if (url.startsWith('/api/log/search')) return ok(searchBody);
    if (url.startsWith('/api/pantry') && init?.method === 'POST') {
      if (postFails) return { ok: false, status: 500, json: async () => ({ error: 'boom' }) };
      const body = JSON.parse(init.body as string);
      posted.push(body);
      const item = listed(100 + posted.length, { fillLevel: body.fillLevel ?? null, expirationDate: body.expirationDate ? `${body.expirationDate}T00:00:00.000Z` : null });
      stored.push(item);
      return ok(item, 201);
    }
    getCount += 1;
    return ok(stored);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  (NetInfo.addEventListener as jest.Mock).mockImplementation(() => jest.fn());
});

const renderScreen = () => render(<OnlineProvider><PantryScreen /></OnlineProvider>);
async function openAndPick() {
  await renderScreen();
  await fireEvent.press(await screen.findByRole('button', { name: 'Add pantry item' }));
  await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'yogurt');
  await fireEvent.press(await screen.findByRole('button', { name: 'Greek yogurt' }));
}
const save = () => screen.getByRole('button', { name: 'Save' });
// A wheel is mounted only while its row is open.
async function pick(group: string, label: string) {
  if (!screen.queryByLabelText(group)) await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${group}:`) }));
  await fireEvent.press(within(screen.getByLabelText(group)).getByRole('button', { name: label }));
}

describe('Pantry add sheet', () => {
  it('opens from the header Add control and from the empty state, each a button', async () => {
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add your first item' }));
    expect(screen.getByPlaceholderText('Search foods…')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Add pantry item' })).toBeTruthy();
  });

  it('searches foods first, then shows the amount, unit and track-by fields', async () => {
    await openAndPick();
    expect(screen.getByLabelText('Amount')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Unit:/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Exact' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fill level' })).toBeTruthy();
  });

  it('disables Save while the amount is empty or not above zero', async () => {
    await openAndPick();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '');
    expect(save().props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Amount'), '0');
    expect(save().props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    expect(save().props.accessibilityState.disabled).toBe(false);
  });

  it('saves Greek yogurt, 2 cup, with the picked expiry, then reloads the list to show it', async () => {
    await openAndPick();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    await pick('Unit', 'cups');
    await fireEvent.press(screen.getByRole('button', { name: 'Add expiry date' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pick expiry' }));
    const before = getCount;
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      sourceType: 'food', foodId: 3, originalSizeAmount: 2, originalSizeUnit: 'cup', currentSizeAmount: 2, currentSizeUnit: 'cup', expirationDate: '2026-12-31',
    });
    expect(posted[0].fillLevel).toBeUndefined();
    expect(await screen.findByTestId('pantry-row-101')).toBeTruthy();
    expect(getCount).toBeGreaterThan(before);
    expect(screen.queryByPlaceholderText('Search foods…')).toBeNull();
  });

  it('leaves the expiry out when none is picked', async () => {
    await openAndPick();
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].expirationDate).toBeNull();
  });

  it('tracks by Fill level: Full by default, saving the chosen level and its estimate', async () => {
    await openAndPick();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    await fireEvent.press(screen.getByRole('button', { name: 'Fill level' }));
    expect(screen.getByRole('button', { name: 'Level: Full' })).toBeTruthy();
    expect(screen.getByLabelText('Original size')).toBeTruthy();
    await pick('Level', 'Almost empty');
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ fillLevel: 'almost_empty', originalSizeAmount: 2, currentSizeAmount: 0.3 });
  });

  it('adds a duplicate as its own item, as the web does (it never merges)', async () => {
    await openAndPick();
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(1));
    await fireEvent.press(await screen.findByRole('button', { name: 'Add pantry item' }));
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'yogurt');
    await fireEvent.press(await screen.findByRole('button', { name: 'Greek yogurt' }));
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(2));
    expect(await screen.findAllByText('Greek yogurt')).toHaveLength(2);
  });

  it('keeps the sheet open and says so when the save fails', async () => {
    await openAndPick();
    postFails = true;
    await fireEvent.press(save());
    expect(await screen.findByText('Could not add that. Please try again.')).toBeTruthy();
    expect(screen.getByLabelText('Amount')).toBeTruthy();
    await act(async () => {});
  });

  it('offers a food already in the pantry (it sits only in the pantry bucket) and adds a second item', async () => {
    searchBody = {
      suggested: [{ name: 'Greek yogurt', food: yogurt, product: null, lastAmount: 1, lastUnit: 'cup', lastLogDate: '2026-12-18', pantry: null, pantryTotal: null }],
      pantry: [
        { pantryItemId: 9, name: 'Greek yogurt', food: yogurt, product: null, amountLeft: 2, unit: 'cup', expirationDate: null, frozen: false },
        { pantryItemId: 10, name: 'Bar', food: null, product: { id: 4, name: 'Bar' }, amountLeft: 1, unit: 'bar', expirationDate: null, frozen: false },
      ],
      foods: [],
      products: [{ id: 4, name: 'Bar' }],
    };
    await openAndPick();
    expect(posted).toHaveLength(0);
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ sourceType: 'food', foodId: 3 });
    expect(posted[0].pantryItemId).toBeUndefined();
  });

  it('lists a food once and no products or prepared meals', async () => {
    searchBody = {
      suggested: [{ name: 'Greek yogurt', food: yogurt, product: null, lastAmount: 1, lastUnit: 'cup', lastLogDate: '2026-12-18', pantry: null, pantryTotal: null }],
      pantry: [
        { pantryItemId: 9, name: 'Greek yogurt', food: yogurt, product: null, amountLeft: 2, unit: 'cup', expirationDate: null, frozen: false },
        { pantryItemId: 10, name: 'Bar', food: null, product: { id: 4, name: 'Bar' }, amountLeft: 1, unit: 'bar', expirationDate: null, frozen: false },
      ],
      foods: [yogurt],
      products: [{ id: 4, name: 'Bar' }],
    };
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add pantry item' }));
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'yogurt');
    expect(await screen.findAllByRole('button', { name: 'Greek yogurt' })).toHaveLength(1);
    expect(screen.queryByText('Bar')).toBeNull();
  });

  it('keeps the expiry unset until a date is picked, and Clear removes it', async () => {
    await openAndPick();
    await fireEvent.press(screen.getByRole('button', { name: 'Add expiry date' }));
    expect(screen.queryByText(/^Expires/)).toBeNull();
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].expirationDate).toBeNull();
  });

  it('shows a picked expiry as a formatted date, and Clear drops it', async () => {
    await openAndPick();
    await fireEvent.press(screen.getByRole('button', { name: 'Add expiry date' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pick expiry' }));
    expect(screen.getByText('Expires Dec 31, 2026')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Clear expiry date' }));
    expect(screen.queryByText(/^Expires/)).toBeNull();
    await fireEvent.press(save());
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0].expirationDate).toBeNull();
  });
});
