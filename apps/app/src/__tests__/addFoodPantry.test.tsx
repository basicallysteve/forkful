import { ScrollView } from 'react-native';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';
import { getUnitLabel } from '@forkful/core/utils/unitConversion';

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
const oats = {
  id: 6, name: 'Oats', calories: 380, protein: 13, carbs: 66, fat: 7, fiber: 10, servingSize: 100, servingUnit: 'g',
  measurements: [{ unit: 'g' }, { unit: 'slice' }],
};
const pantryOats = { pantryItemId: 31, name: 'Oats', food: oats, product: null, amountLeft: 500, unit: 'g', expirationDate: null, frozen: false };
const pantryMeal = {
  pantryItemId: 40, name: 'Chili', food: null, product: null, amountLeft: 3, unit: 'serving', expirationDate: null, frozen: false,
  preparedMeal: { recipeId: 2, perServing: { calories: 400, protein: 20, carbs: 40, fat: 10, fiber: 5 }, nutritionStatus: 'complete' },
};
const pantryLevel = { ...pantryOats, pantryItemId: 32, amountLeft: 0, fillLevel: 'partially_used' };

let searchBody: unknown;
let posted: Record<string, unknown>[];
let createResponse: { status: number; body: unknown } | null;

beforeEach(() => {
  fetchMock.mockReset();
  resetApiClient();
  resetFoodLogStore();
  posted = [];
  createResponse = null;
  searchBody = { suggested: [], pantry: [pantryOats], foods: [], products: [] };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
    if (url.startsWith('/api/users/me')) return reply(200, me);
    if (url.startsWith('/api/log/search')) return reply(200, searchBody);
    if (url === '/api/log' && init?.method === 'POST') {
      const body = JSON.parse(init.body as string);
      posted.push(body);
      if (createResponse) return reply(createResponse.status, createResponse.body);
      return reply(200, { id: 77, sourceType: body.sourceType ?? 'food', nameSnapshot: 'Oats', nutritionStatus: 'complete', amount: body.amount, unit: body.unit, logDate: body.logDate, mealSlot: body.mealSlot, calories: 1, protein: 1, carbs: 1, fat: 1, fiber: 1, dateAdded: '2026-12-08T09:00:00.000Z' });
    }
    return reply(200, { logDate: '2026-12-08', total: {}, entries: [] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

async function openAndPick(name: string) {
  await render(<DailyLogScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Add food to Lunch' }));
  await fireEvent.press(await screen.findByText(name));
}

const takeSwitch = (label: string) => screen.getByLabelText(label);

describe('add food sheet: In your pantry', () => {
  it('lists an In your pantry group with what is left, above Foods', async () => {
    searchBody = { suggested: [], pantry: [pantryOats], foods: [{ ...oats, id: 7, name: 'Rice' }], products: [] };
    await render(<DailyLogScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Add food to Lunch' }));
    const header = await screen.findByText('In your pantry');
    expect(screen.getByText('500 grams left')).toBeTruthy();
    const names = screen.getAllByRole('header').map((h) => h.props.children);
    expect(names.indexOf('In your pantry')).toBeLessThan(names.indexOf('Foods'));
    expect(header).toBeTruthy();
  });

  it('puts the switch and over-stock note after every other input, directly above Save', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    const order: string[] = [];
    const walk = (node: unknown) => {
      if (!node || typeof node === 'string') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const n = node as { props?: Record<string, unknown>; children?: unknown };
      const label = n.props?.accessibilityLabel;
      if (typeof label === 'string') order.push(label);
      if (Array.isArray(n.children) && typeof n.children[0] === 'string' && n.children[0].startsWith('Only ')) order.push('overstock');
      if (Array.isArray(n.children) && n.children[0] === 'Save') order.push('Save');
      walk(n.children);
    };
    walk(screen.toJSON());
    const at = (l: string) => order.findIndex((x) => x === l || x.startsWith(`${l}:`));
    const sw = at('Take from pantry');
    expect(sw).toBeGreaterThan(-1);
    for (const other of ['Amount', 'Unit', 'Meal slot']) expect(at(other)).toBeLessThan(sw);
    expect(order.indexOf('overstock')).toBeGreaterThan(sw);
    expect(order.indexOf('overstock')).toBeLessThan(at('Save'));
  });

  it('picking a row takes from the pantry by default and sends the pantryItemId', async () => {
    await openAndPick('Oats');
    expect(takeSwitch('Take from pantry: Oats, 500 grams left').props.value).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ foodId: 6, pantryItemId: 31, amount: 1, unit: 'g', mealSlot: 'Lunch' });
  });

  it('unticking the switch logs without taking from the pantry', async () => {
    await openAndPick('Oats');
    await fireEvent(takeSwitch('Take from pantry: Oats, 500 grams left'), 'valueChange', false);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).not.toHaveProperty('pantryItemId');
  });

  it('offers only units convertible to the pantry unit while ticked', async () => {
    await openAndPick('Oats');
    await fireEvent.press(screen.getByRole('button', { name: /^Unit:/ }));
    const wheel = within(screen.getByLabelText('Unit'));
    expect(wheel.getByRole('button', { name: getUnitLabel('kg') })).toBeTruthy();
    expect(wheel.queryByRole('button', { name: getUnitLabel('slice') })).toBeNull();
    await fireEvent(takeSwitch('Take from pantry: Oats, 500 grams left'), 'valueChange', false);
    expect(within(screen.getByLabelText('Unit')).getByRole('button', { name: getUnitLabel('slice') })).toBeTruthy();
  });

  it('warns above Save when the amount is more than is left', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    expect(screen.getByText('Only 500 grams left.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '500');
    expect(screen.queryByText(/^Only /)).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('defaults to "I used it all up" and sends no pantryRemainingAmount', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    expect(screen.getByRole('radio', { name: 'I used it all up' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'I still have some left:' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByLabelText('Amount left').props.editable).toBe(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).not.toHaveProperty('pantryRemainingAmount');
  });

  it('sends pantryRemainingAmount when "still have some left" is chosen with an amount', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
    expect(screen.getByLabelText('Amount left').props.editable).toBe(true);
    expect(screen.getByLabelText('Amount left').props.maxLength).toBeGreaterThan(0);
    await fireEvent.changeText(screen.getByLabelText('Amount left'), '12.5');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ pantryItemId: 31, amount: 600, pantryRemainingAmount: 12.5 });
  });

  it('accepts 0 and the full amount left', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
    for (const v of ['0', '500']) {
      await fireEvent.changeText(screen.getByLabelText('Amount left'), v);
      expect(screen.queryByText('Enter an amount from 0 to 500.')).toBeNull();
      expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState?.disabled).toBeFalsy();
    }
  });

  it.each([['negative', '-1'], ['more than is left', '501'], ['not a number', 'abc'], ['huge', '1e21'], ['infinite', 'Infinity']])(
    'blocks Save with a message when the amount left is %s',
    async (_label, value) => {
      await openAndPick('Oats');
      await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
      await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
      await fireEvent.changeText(screen.getByLabelText('Amount left'), value);
      expect(screen.getByText('Enter an amount from 0 to 500.').props.accessibilityRole).toBe('alert');
      expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
      expect(posted).toHaveLength(0);
    },
  );

  it('blocks Save while the amount left is blank, without showing the message (as on web)', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
    expect(screen.queryByText('Enter an amount from 0 to 500.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' }).props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(posted).toHaveLength(0);
  });

  it('puts the message above the radios so the keyboard cannot cover it', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
    await fireEvent.changeText(screen.getByLabelText('Amount left'), '-1');
    const order: string[] = [];
    const walk = (node: unknown) => {
      if (!node || typeof node === 'string') return;
      if (Array.isArray(node)) return node.forEach(walk);
      const n = node as { props?: Record<string, unknown>; children?: unknown };
      if (Array.isArray(n.children) && n.children[0] === 'Enter an amount from 0 to 500.') order.push('message');
      if (n.props?.accessibilityRole === 'radio') order.push(String(n.props.accessibilityLabel));
      walk(n.children);
    };
    walk(screen.toJSON());
    expect(order.indexOf('message')).toBeGreaterThan(-1);
    expect(order.indexOf('message')).toBeLessThan(order.indexOf('I used it all up'));
  });

  it('scrolls the Amount left field into view above the keyboard when it is focused', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
    const prompt = screen.getByTestId('over-amount-prompt');
    await fireEvent(prompt, 'layout', { nativeEvent: { layout: { x: 0, y: 320, width: 300, height: 180 } } });
    scrollTo.mockClear();
    await fireEvent(screen.getByLabelText('Amount left'), 'focus');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ y: 320 - 16, animated: true });
    scrollTo.mockRestore();
  });

  it('scrolls the Amount field into view when it is focused', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo');
    await openAndPick('Oats');
    await fireEvent(screen.getByLabelText('Amount'), 'layout', { nativeEvent: { layout: { x: 0, y: 90, width: 300, height: 48 } } });
    scrollTo.mockClear();
    await fireEvent(screen.getByLabelText('Amount'), 'focus');
    expect(scrollTo).toHaveBeenCalledWith({ y: 90 - 16, animated: true });
    scrollTo.mockRestore();
  });

  it('forgets the answer when the amount no longer goes over', async () => {
    await openAndPick('Oats');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
    await fireEvent.changeText(screen.getByLabelText('Amount left'), '5');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '100');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '600');
    expect(screen.getByRole('radio', { name: 'I used it all up' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).not.toHaveProperty('pantryRemainingAmount');
  });

  it('shows the server message when the save is rejected', async () => {
    createResponse = { status: 400, body: { error: 'That pantry item is no longer available.' } };
    await openAndPick('Oats');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That pantry item is no longer available.')).toBeTruthy();
    expect(screen.getByLabelText('Amount')).toBeTruthy();
  });

  it('a Fill Level item shows its level, never warns, and still sends the pantryItemId', async () => {
    searchBody = { suggested: [], pantry: [pantryLevel], foods: [], products: [] };
    await openAndPick('Oats');
    expect(takeSwitch('Take from pantry: Oats, Partially used').props.value).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Amount'), '900');
    expect(screen.queryByText(/^Only /)).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ pantryItemId: 32, amount: 900 });
  });
});

describe('add food sheet: Prepared Meal from the pantry', () => {
  beforeEach(() => { searchBody = { suggested: [], pantry: [pantryMeal], foods: [], products: [] }; });

  it('logs in servings, always from the pantry, with no switch or Unit picker', async () => {
    await openAndPick('Chili');
    expect(screen.getByText('serving')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Unit:/ })).toBeNull();
    expect(screen.queryByLabelText(/^Take from pantry/)).toBeNull();
    expect(screen.getByText('3 servings left in your pantry')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ sourceType: 'prepared_meal', pantryItemId: 40, amount: 1, unit: 'serving' });
    expect(posted[0]).not.toHaveProperty('foodId');
  });

  it('shows the calories for the amount and warns past what is left', async () => {
    await openAndPick('Chili');
    expect(screen.getByTestId('calorie-line').props.children).toBe('400 kcal');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '4');
    expect(screen.getByText('Only 3 servings left.')).toBeTruthy();
  });

  it('asks the same question and sends pantryRemainingAmount for a Prepared Meal', async () => {
    await openAndPick('Chili');
    await fireEvent.changeText(screen.getByLabelText('Amount'), '4');
    expect(screen.getByRole('radio', { name: 'I used it all up' }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'I still have some left:' }));
    await fireEvent.changeText(screen.getByLabelText('Amount left'), '4');
    expect(screen.getByText('Enter an amount from 0 to 3.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Amount left'), '1');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ sourceType: 'prepared_meal', pantryItemId: 40, amount: 4, pantryRemainingAmount: 1 });
  });
});

describe('add food sheet: a stocked suggestion (issue 799)', () => {
  const stockedSuggestion = (extra: object = {}) => ({
    name: 'Oats', food: oats, product: null, lastAmount: 40, lastUnit: 'g', lastLogDate: '2026-12-08',
    pantry: pantryOats, pantryTotal: 500, ...extra,
  });

  it('picking it keeps Take from pantry ticked, prefills the last amount and sends the pantryItemId', async () => {
    searchBody = { suggested: [stockedSuggestion()], pantry: [], foods: [], products: [] };
    await openAndPick('Oats');
    expect(takeSwitch('Take from pantry: Oats, 500 grams left').props.value).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ foodId: 6, pantryItemId: 31, amount: 40, unit: 'g', mealSlot: 'Lunch' });
  });

  it('keeps the last amount in its own unit when that unit converts to the pantry unit', async () => {
    searchBody = { suggested: [stockedSuggestion({ lastAmount: 0.1, lastUnit: 'kg' })], pantry: [], foods: [], products: [] };
    await openAndPick('Oats');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ pantryItemId: 31, amount: 0.1, unit: 'kg' });
  });

  it('converts a last amount through the unit\'s own gramsPerUnit calibration into the pantry unit', async () => {
    // QA data shape: cup is a standard unit with a gramsPerUnit calibration and the Food has no density, so convertFoodAmount gives null.
    const cupOats = { ...oats, measurements: [{ unit: 'g' }, { unit: 'cup', gramsPerUnit: 150 }] };
    const stocked = { ...pantryOats, food: cupOats };
    searchBody = { suggested: [stockedSuggestion({ food: cupOats, pantry: stocked, lastAmount: 2, lastUnit: 'cup' })], pantry: [], foods: [], products: [] };
    await openAndPick('Oats');
    expect(takeSwitch('Take from pantry: Oats, 500 grams left').props.value).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ pantryItemId: 31, amount: 300, unit: 'g' });
  });

  it('a suggestion with lastAmount 0 is picked like a plain pantry row', async () => {
    searchBody = { suggested: [stockedSuggestion({ lastAmount: 0, lastUnit: 'kg' })], pantry: [], foods: [], products: [] };
    await openAndPick('Oats');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ pantryItemId: 31, amount: 1, unit: 'g' });
  });

  it('a suggestion without stock still logs plainly with no switch', async () => {
    searchBody = { suggested: [stockedSuggestion({ pantry: null, pantryTotal: null })], pantry: [], foods: [], products: [] };
    await openAndPick('Oats');
    expect(screen.queryByLabelText(/^Take from pantry/)).toBeNull();
  });
});
