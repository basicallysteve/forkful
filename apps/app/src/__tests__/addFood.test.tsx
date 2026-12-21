import { Keyboard } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';
import { addDaysToLogDate, getTodayDateString } from '@forkful/core/utils/dateHelpers';
import { getUnitLabel } from '@forkful/core/utils/unitConversion';

import { OnlineProvider } from '@/lib/online';
import DailyLogScreen from '../app/(tabs)/log/[date]';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => jest.fn()), configure: jest.fn() },
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: '2026-12-08' }),
  useRouter: () => ({ push: jest.fn() }),
}));

const fetchMock = jest.fn();

const me = { id: '1', username: 'maya', mealSlots: ['Breakfast', 'Lunch'], nutritionGoal: null };
// 105 kcal per each; 'slice' has no weight, so its calories cannot be computed.
const banana = {
  id: 5, name: 'Banana', calories: 105, protein: 1, carbs: 27, fat: 0, fiber: 3, servingSize: 1, servingUnit: 'each',
  measurements: [{ unit: 'each', gramsPerUnit: 118 }, { unit: 'g' }, { unit: 'slice' }],
};
const bananaBar = { id: 9, name: 'Banana bar', calories: 200, protein: 3, carbs: 30, fat: 8, fiber: 2, servingSize: 1, servingUnit: 'bar', measurements: [{ unit: 'bar' }] };
const oats = { ...banana, id: 6, name: 'Oats', calories: 380, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }] };

const search = (extra: object = {}) => ({ suggested: [], pantry: [], foods: [banana], products: [bananaBar], ...extra });
const created = (body: Record<string, unknown>) => ({
  id: 77, sourceType: body.sourceType ?? 'food', foodId: body.foodId ?? null, food: null, productId: body.productId ?? null, product: null,
  nameSnapshot: 'Banana', nutritionStatus: 'complete', amount: body.amount, unit: body.unit, logDate: body.logDate, mealSlot: body.mealSlot,
  calories: 105, protein: 1, carbs: 27, fat: 0, fiber: 3, dateAdded: '2026-12-08T09:00:00.000Z',
});

let searchBody: unknown;
let posted: Record<string, unknown>[];
let signals: { url: string; signal?: AbortSignal | null }[];

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetFoodLogStore();
  searchBody = search();
  posted = [];
  signals = [];
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    if (url.startsWith('/api/users/me')) return ok(me);
    if (url.startsWith('/api/log/search')) {
      signals.push({ url, signal: init?.signal });
      return ok(searchBody);
    }
    if (url === '/api/log' && init?.method === 'POST') {
      const body = JSON.parse(init.body as string);
      posted.push(body);
      return ok(created(body));
    }
    return ok({ logDate: '2026-12-08', total: {}, entries: [] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

async function openSheet(slot = 'Lunch') {
  await render(<DailyLogScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: `Add food to ${slot}` }));
}

async function pickBanana(query = 'banana') {
  await openSheet();
  await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), query);
  await fireEvent.press(await screen.findByText('Banana'));
}

const row = (group: string) => screen.getByRole('button', { name: new RegExp(`^${group}:`) });
// A wheel is mounted only while its row is open; open it first when it is closed.
async function pick(group: string, label: string) {
  if (!screen.queryByLabelText(group)) await fireEvent.press(row(group));
  await fireEvent.press(within(screen.getByLabelText(group)).getByRole('button', { name: label }));
}

describe('add food sheet: search', () => {
  it('opens from a slot\'s Add food row, titled for that slot', async () => {
    await openSheet('Lunch');
    expect(screen.getByText('Add to Lunch')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search foods…')).toBeTruthy();
  });

  it('searches for the slot and lists Foods and Products as groups', async () => {
    await openSheet();
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
    expect(await screen.findByText('Banana')).toBeTruthy();
    expect(screen.getByText('Foods')).toBeTruthy();
    expect(screen.getByText('Products')).toBeTruthy();
    expect(screen.getByText('Banana bar')).toBeTruthy();
    expect(signals.some((s) => s.url.startsWith('/api/log/search?q=banana&slot=Lunch'))).toBe(true);
  });

  it('keeps the same search field (and Add food rows) while results load and after', async () => {
    await openSheet();
    const field = screen.getByPlaceholderText('Search foods…');
    await fireEvent.changeText(field, 'banana');
    expect(screen.getByPlaceholderText('Search foods…')).toBe(field);
    expect(screen.getByText('Searching…')).toBeTruthy();
    await screen.findByText('Banana');
    expect(screen.getByPlaceholderText('Search foods…')).toBe(field);
    expect(screen.getByRole('button', { name: 'Add food to Breakfast' })).toBeTruthy();
  });

  it('aborts the previous search when the query changes', async () => {
    await openSheet();
    const field = screen.getByPlaceholderText('Search foods…');
    await waitFor(() => expect(signals.length).toBeGreaterThan(0));
    const first = signals[0].signal;
    await fireEvent.changeText(field, 'banana');
    expect(first?.aborted).toBe(true);
  });

  it('shows Suggested for the slot first, with the last amount note', async () => {
    searchBody = search({ suggested: [{ name: 'Oats', food: oats, product: null, lastAmount: 40, lastUnit: 'g', lastLogDate: addDaysToLogDate(getTodayDateString(), -1), pantry: null, pantryTotal: null }] });
    await openSheet();
    expect(await screen.findByText('Suggested for Lunch')).toBeTruthy();
    expect(screen.getByText('Last entered: 40 grams · yesterday')).toBeTruthy();
  });

  it('a failed search shows a card with Try again that searches once more', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/log/search')) throw new TypeError('Network request failed');
      return { ok: true, status: 200, json: async () => (url.startsWith('/api/users/me') ? me : { logDate: '2026-12-08', total: {}, entries: [] }) };
    });
    await openSheet();
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
    expect(await screen.findByText('Check your connection and try again.')).toBeTruthy();
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => search() }));
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Banana')).toBeTruthy();
  });
});

describe('add food sheet: confirm and save', () => {
  it('shows amount 1, the first unit and the launching slot after picking a Food', async () => {
    await pickBanana();
    expect(screen.getByLabelText('Amount').props.value).toBe('1');
    expect(screen.getByRole('button', { name: `Unit: ${getUnitLabel('each')}` })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Meal slot: Lunch' })).toBeTruthy();
  });

  it('Save logs the entry to the chosen slot and the Daily Log shows it', async () => {
    await pickBanana();
    await pick('Meal slot', 'Breakfast');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ foodId: 5, amount: 1, unit: 'each', logDate: '2026-12-08', mealSlot: 'Breakfast' });
    await waitFor(() => expect(screen.queryByPlaceholderText('Search foods…')).toBeNull());
    expect(await screen.findByText('105 kcal')).toBeTruthy();
  });

  it('logs a Product by its productId', async () => {
    await openSheet();
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
    await fireEvent.press(await screen.findByText('Banana bar'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ sourceType: 'product', productId: 9, unit: 'bar', mealSlot: 'Lunch' });
  });

  it.each(['0', '', '-2', 'abc'])('amount "%s" disables Save', async (value) => {
    await pickBanana();
    await fireEvent.changeText(screen.getByLabelText('Amount'), value);
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(posted).toHaveLength(0);
  });

  it('a Suggested pick prefills the last amount and unit', async () => {
    searchBody = search({ foods: [], products: [], suggested: [{ name: 'Banana', food: banana, product: null, lastAmount: 118, lastUnit: 'g', lastLogDate: addDaysToLogDate(getTodayDateString(), -1), pantry: null, pantryTotal: null }] });
    await openSheet();
    await fireEvent.press(await screen.findByText('Banana'));
    expect(screen.getByLabelText('Amount').props.value).toBe('118');
    expect(screen.getByRole('button', { name: `Unit: ${getUnitLabel('g')}` })).toBeTruthy();
  });

  it('a failed save shows an error and keeps the sheet open', async () => {
    await pickBanana();
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({ error: 'Boom' }) }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByLabelText('Amount')).toBeTruthy();
  });
});

describe('add food sheet: calories and estimate', () => {
  it('shows a live calorie line that follows the amount and unit', async () => {
    await pickBanana();
    expect(screen.getByTestId('calorie-line').props.children).toBe('105 kcal');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    expect(screen.getByTestId('calorie-line').props.children).toBe('210 kcal');
    await pick('Unit', getUnitLabel('g'));
    await fireEvent.changeText(screen.getByLabelText('Amount'), '236');
    expect(screen.getByTestId('calorie-line').props.children).toBe('210 kcal');
  });

  it('shows no calorie line when the unit cannot convert, and offers Add your own estimate', async () => {
    await pickBanana();
    await pick('Unit', getUnitLabel('slice'));
    expect(screen.queryByTestId('calorie-line')).toBeNull();
    expect(screen.getByText('We cannot calculate calories for this unit.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add your own estimate' })).toBeTruthy();
  });

  it('sends the typed estimate as estimatedMacros, and needs calories first', async () => {
    await pickBanana();
    await pick('Unit', getUnitLabel('slice'));
    await fireEvent.press(screen.getByRole('button', { name: 'Add your own estimate' }));
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Calories'), '90');
    await fireEvent.changeText(screen.getByLabelText('Protein (g)'), '2.5');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ unit: 'slice', estimatedMacros: { calories: 90, protein: 2.5, carbs: 0, fat: 0, fiber: 0 } });
  });

  it('skipping the estimate sends none', async () => {
    await pickBanana();
    await pick('Unit', getUnitLabel('slice'));
    await fireEvent.press(screen.getByRole('button', { name: 'Add your own estimate' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Skip estimate' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).not.toHaveProperty('estimatedMacros');
  });
});

describe('add food sheet: review round 1', () => {
  it('switching to a convertible unit after opening the estimate re-enables Save; switching back needs it again', async () => {
    await pickBanana();
    await pick('Unit', getUnitLabel('slice'));
    await fireEvent.press(screen.getByRole('button', { name: 'Add your own estimate' }));
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(true);
    await pick('Unit', getUnitLabel('g'));
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(false);
    await pick('Unit', getUnitLabel('slice'));
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(true);
  });

  it('a convertible unit sends no estimatedMacros even after the estimate was opened on another unit', async () => {
    await pickBanana();
    await pick('Unit', getUnitLabel('slice'));
    await fireEvent.press(screen.getByRole('button', { name: 'Add your own estimate' }));
    await fireEvent.changeText(screen.getByLabelText('Calories'), '90');
    await pick('Unit', getUnitLabel('g'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).not.toHaveProperty('estimatedMacros');
  });

  it('a failed save keeps the sheet open and a retry logs exactly one entry', async () => {
    await pickBanana();
    const ok = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({ error: 'Boom' }) }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Could not log that. Please try again.')).toBeTruthy();
    expect(posted).toHaveLength(0);
    fetchMock.mockImplementation(ok);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    await waitFor(() => expect(screen.queryByLabelText('Amount')).toBeNull());
  });

  it('offline: shows the banner in the sheet and disables Save', async () => {
    let listener: (s: { isConnected: boolean; isInternetReachable: boolean }) => void = () => {};
    (NetInfo.addEventListener as jest.Mock).mockImplementation((l) => {
      listener = l;
      return jest.fn();
    });
    await render(<OnlineProvider><DailyLogScreen /></OnlineProvider>);
    await act(() => listener({ isConnected: true, isInternetReachable: true }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Add food to Lunch' }));
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
    await fireEvent.press(await screen.findByText('Banana'));
    await act(() => listener({ isConnected: false, isInternetReachable: false }));
    expect(screen.getAllByText("You're offline").length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(posted).toHaveLength(0);
  });

  it('a Product offers only its own measurements as units', async () => {
    searchBody = search({ products: [{ ...bananaBar, measurements: [{ unit: 'bar' }, { unit: 'g' }] }] });
    await openSheet();
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
    await fireEvent.press(await screen.findByText('Banana bar'));
    await fireEvent.press(row('Unit'));
    const unitGroup = within(screen.getByLabelText('Unit'));
    expect(unitGroup.getAllByRole('button').map((b) => b.props.accessibilityLabel ?? b.props.children)).toHaveLength(2);
    expect(unitGroup.getByRole('button', { name: getUnitLabel('bar') })).toBeTruthy();
    expect(unitGroup.getByRole('button', { name: getUnitLabel('g') })).toBeTruthy();
    expect(unitGroup.queryByRole('button', { name: getUnitLabel('each') })).toBeNull();
  });

  it('a stale search answer never replaces a newer one', async () => {
    const resolvers: Record<string, (v: unknown) => void> = {};
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      if (url.startsWith('/api/users/me')) return ok(me);
      if (url.startsWith('/api/log/search?q=')) {
        const q = new URL(url, 'http://x').searchParams.get('q')!;
        if (!q) return ok(search({ foods: [], products: [] }));
        // Ignore the abort so the old answer still arrives, as a slow network can.
        return new Promise((resolve) => { resolvers[q] = () => resolve(ok(q === 'ban' ? search({ foods: [{ ...banana, name: 'Old result' }], products: [] }) : search({ foods: [{ ...banana, name: 'New result' }], products: [] }))); });
      }
      return ok({ logDate: '2026-12-08', total: {}, entries: [] });
    });
    await openSheet();
    const field = screen.getByPlaceholderText('Search foods…');
    await fireEvent.changeText(field, 'ban');
    await waitFor(() => expect(resolvers.ban).toBeDefined());
    await fireEvent.changeText(field, 'bana');
    await waitFor(() => expect(resolvers.bana).toBeDefined());
    await act(async () => { resolvers.bana(null); });
    expect(await screen.findByText('New result')).toBeTruthy();
    await act(async () => { resolvers.ban(null); });
    expect(screen.queryByText('Old result')).toBeNull();
    expect(screen.getByText('New result')).toBeTruthy();
  });

  it('two Save presses in one tick send one request', async () => {
    await pickBanana();
    const save = screen.getByRole('button', { name: 'Save' });
    await act(async () => {
      fireEvent.press(save);
      fireEvent.press(save);
    });
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted).toHaveLength(1);
  });

  it('picking a result aborts the search still in flight', async () => {
    await pickBanana();
    const last = signals[signals.length - 1];
    expect(last.signal?.aborted).toBe(true);
  });
});

describe('add food sheet: one wheel at a time', () => {
  it('starts with both wheels closed', async () => {
    await pickBanana();
    expect(screen.queryByLabelText('Unit')).toBeNull();
    expect(screen.queryByLabelText('Meal slot')).toBeNull();
  });

  it('tapping a row opens its wheel and closes the other; tapping it again closes it', async () => {
    await pickBanana();
    await fireEvent.press(row('Unit'));
    expect(screen.getByLabelText('Unit')).toBeTruthy();
    await fireEvent.press(row('Meal slot'));
    expect(screen.queryByLabelText('Unit')).toBeNull();
    expect(screen.getByLabelText('Meal slot')).toBeTruthy();
    await fireEvent.press(row('Meal slot'));
    expect(screen.queryByLabelText('Meal slot')).toBeNull();
  });

  it('tapping Amount closes an open wheel', async () => {
    await pickBanana();
    await fireEvent.press(row('Unit'));
    await fireEvent(screen.getByLabelText('Amount'), 'focus');
    expect(screen.queryByLabelText('Unit')).toBeNull();
  });

  it('pressing Save closes an open wheel', async () => {
    await pickBanana();
    await fireEvent.press(row('Meal slot'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByLabelText('Meal slot')).toBeNull();
  });

  it('opening a wheel dismisses the keyboard', async () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await pickBanana();
    await fireEvent.press(row('Unit'));
    expect(dismiss).toHaveBeenCalled();
  });

  it('the row shows the picked value', async () => {
    await pickBanana();
    await pick('Meal slot', 'Breakfast');
    expect(screen.getByRole('button', { name: 'Meal slot: Breakfast' })).toBeTruthy();
  });
});

describe('add food sheet: messages and keyboard', () => {
  it('shows the unit warning and estimate link while both wheels are closed', async () => {
    await pickBanana();
    await pick('Unit', getUnitLabel('slice'));
    await fireEvent.press(row('Unit'));
    expect(screen.queryByLabelText('Unit')).toBeNull();
    expect(screen.getByText('We cannot calculate calories for this unit.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add your own estimate' })).toBeTruthy();
  });

  it('puts the save error above the Save bar, outside the scrolling form', async () => {
    await pickBanana();
    fetchMock.mockImplementation(async () => ({ ok: false, status: 500, json: async () => ({ error: 'Boom' }) }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Could not log that. Please try again.');
    expect(within(screen.getByTestId('save-bar')).getByText('Could not log that. Please try again.')).toBeTruthy();
  });

  it('offers a Done button above the keyboard that dismisses it', async () => {
    const handlers: [string, (e: { endCoordinates: { height: number } }) => void][] = [];
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: () => void) => {
      handlers.push([event, cb]);
      return { remove: jest.fn() };
    }) as never);
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    await pickBanana();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    await act(async () => { handlers.filter(([e]) => /Show$/.test(e)).forEach(([, cb]) => cb({ endCoordinates: { height: 300 } })); });
    dismiss.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(dismiss).toHaveBeenCalled();
  });

  it('shows no empty header for a single result group', async () => {
    searchBody = search({ products: [] });
    await openSheet();
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
    await screen.findByText('Banana');
    expect(screen.getAllByRole('header').filter((h) => !h.props.children)).toHaveLength(0);
  });

  it('hints to type when there is nothing to show before searching', async () => {
    searchBody = search({ foods: [], products: [] });
    await openSheet();
    expect(await screen.findByText('Type to search')).toBeTruthy();
  });
});

describe('add food sheet: keyboard layout and taps', () => {
  it('lifts the Save bar by the keyboard height so Save stays above the keyboard', async () => {
    const handlers: [string, (e: { endCoordinates: { height: number } }) => void][] = [];
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: never) => {
      handlers.push([event, cb]);
      return { remove: jest.fn() };
    }) as never);
    await pickBanana();
    await act(async () => { handlers.filter(([e]) => /Show$/.test(e)).forEach(([, cb]) => cb({ endCoordinates: { height: 300 } })); });
    expect(screen.getByTestId('save-bar').props.style).toMatchObject({ paddingBottom: 308 });
    await act(async () => { handlers.filter(([e]) => /Hide$/.test(e)).forEach(([, cb]) => cb({ endCoordinates: { height: 0 } })); });
    expect(screen.getByTestId('save-bar').props.style).toBeUndefined();
  });

  it('the result list and the form let the first tap through while the keyboard is up', async () => {
    await openSheet();
    await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
    await screen.findByText('Banana');
    const persists = () => JSON.stringify(screen.toJSON(), (k, v) => (k === 'refreshControl' ? undefined : v)).includes('"keyboardShouldPersistTaps":"always"');
    expect(persists()).toBe(true);
    await fireEvent.press(screen.getByText('Banana'));
    expect(persists()).toBe(true);
  });
});
