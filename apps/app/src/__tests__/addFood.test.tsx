import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';
import { addDaysToLogDate, getTodayDateString } from '@forkful/core/utils/dateHelpers';
import { getUnitLabel } from '@forkful/core/utils/unitConversion';

import DailyLogScreen from '../app/(tabs)/log/[date]';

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

const pick = (group: string, label: string) => fireEvent.press(within(screen.getByLabelText(group)).getByRole('button', { name: label }));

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
    expect((screen.getByLabelText('Amount') as { props: { value: string } }).props.value).toBe('1');
    expect(within(screen.getByLabelText('Unit')).getByRole('button', { name: getUnitLabel('each') }).props.accessibilityState.selected).toBe(true);
    expect(within(screen.getByLabelText('Meal slot')).getByRole('button', { name: 'Lunch' }).props.accessibilityState.selected).toBe(true);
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
    expect((screen.getByLabelText('Amount') as { props: { value: string } }).props.value).toBe('118');
    expect(within(screen.getByLabelText('Unit')).getByRole('button', { name: getUnitLabel('g') }).props.accessibilityState.selected).toBe(true);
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
