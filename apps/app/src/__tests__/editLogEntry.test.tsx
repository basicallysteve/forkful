import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';
import { formatLogDay } from '@forkful/core/utils/dateHelpers';

import DailyLogScreen from '../app/(tabs)/log/[date]';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: '2026-12-08' }),
  useRouter: () => ({ push: jest.fn(), setParams: jest.fn() }),
}));

const fetchMock = jest.fn();
const me = { id: '1', username: 'maya', mealSlots: ['Breakfast', 'Lunch'], nutritionGoal: null };
// 105 kcal per each.
const banana = { id: 5, name: 'Banana', calories: 105, protein: 1, carbs: 27, fat: 0, fiber: 3, servingSize: 1, servingUnit: 'each', measurements: [{ unit: 'each', gramsPerUnit: 118 }, { unit: 'g' }] };
const entry = (amount: number, calories: number, extra: Record<string, unknown> = {}) => ({
  id: 7, sourceType: 'food', foodId: 5, food: banana, productId: null, product: null, nameSnapshot: 'Banana',
  nutritionStatus: 'complete', amount, unit: 'each', logDate: '2026-12-08', mealSlot: 'Lunch',
  calories, protein: 1, carbs: 27, fat: 0, fiber: 3, dateAdded: '2026-12-08T09:00:00.000Z', ...extra,
});

let calls: { url: string; method?: string; body?: Record<string, unknown> }[];
let patchResult: { status: number; body: unknown };
let listed: unknown[];
let deleteStatus: number;
let restoreStatus: number;

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetFoodLogStore();
  calls = [];
  listed = [entry(1, 105)];
  deleteStatus = 200;
  restoreStatus = 200;
  patchResult = { status: 200, body: { ...entry(2, 210), clearedPantryItems: [], levelChanges: [] } };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const respond = (r: { status: number; body: unknown }) => ({ ok: r.status < 300, status: r.status, json: async () => r.body });
    if (url.startsWith('/api/users/me')) return respond({ status: 200, body: me });
    if (init?.method) calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body as string) : undefined });
    if (init?.method === 'PATCH') return respond(patchResult);
    if (init?.method === 'DELETE') return respond({ status: deleteStatus, body: deleteStatus === 200 ? {} : { error: 'Log entry not found' } });
    if (init?.method === 'POST' && url.endsWith('/restore')) return respond({ status: restoreStatus, body: restoreStatus === 200 ? (listed as { id: number }[]).find((e) => url.includes(`/${e.id}/`)) : { error: 'nope' } });
    return respond({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: listed } });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

async function openEdit() {
  await render(<DailyLogScreen />);
  await fireEvent.press(await screen.findByLabelText('Edit Banana'));
}

describe('edit a Food Log Entry', () => {
  it('saving quantity 1 to 2 updates the totals', async () => {
    await openEdit();
    expect(screen.getByText('To change the food itself, delete this entry and log it again.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    expect(screen.getByTestId('calorie-line').props.children).toContain('210');
    await act(async () => { await fireEvent.press(screen.getByText('Save')); });
    await waitFor(() => expect(screen.getByLabelText(/Calories 210/)).toBeTruthy());
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({ url: '/api/log/7', method: 'PATCH', body: { amount: 2, updatePantry: true } });
  });

  it('shows the server message when the entry was already deleted (404)', async () => {
    patchResult = { status: 404, body: { error: 'Log entry not found' } };
    await openEdit();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    await act(async () => { await fireEvent.press(screen.getByText('Save')); });
    expect(await screen.findByText('Log entry not found')).toBeTruthy();
  });

  it('blocks a zero amount', async () => {
    await openEdit();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '0');
    await act(async () => { await fireEvent.press(screen.getByText('Save')); });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
});

describe('edit: pantry and Log date', () => {
  it('sends updatePantry when the amount changes on an entry taken from the pantry', async () => {
    listed = [entry(1, 105, { pantryItemId: 3 })];
    await openEdit();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    await act(async () => { await fireEvent.press(screen.getByText('Save')); });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ amount: 2, updatePantry: true }));
  });

  it('does not send updatePantry when only the Meal Slot changes', async () => {
    listed = [entry(1, 105, { pantryItemId: 3 })];
    await openEdit();
    await fireEvent.press(screen.getByLabelText(/^Meal slot:/));
    await fireEvent.press(within(screen.getByLabelText('Meal slot')).getByRole('button', { name: 'Breakfast' }));
    await act(async () => { await fireEvent.press(screen.getByText('Save')); });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ mealSlot: 'Breakfast' }));
  });

  it('removes the row when the Log date moves off the viewed day', async () => {
    patchResult = { status: 200, body: { ...entry(1, 105, { logDate: '2026-12-09' }), clearedPantryItems: [], levelChanges: [] } };
    await openEdit();
    await fireEvent.press(screen.getByLabelText(/^Log date:/));
    await fireEvent.press(within(screen.getByLabelText('Log date')).getByRole('button', { name: formatLogDay('2026-12-09') }));
    await act(async () => { await fireEvent.press(screen.getByText('Save')); });
    await waitFor(() => expect(screen.queryByLabelText('Edit Banana')).toBeNull());
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ logDate: '2026-12-09' });
  });
});

describe('delete a Food Log Entry', () => {
  it('deletes at once without a confirm, then Undo restores it', async () => {
    await render(<DailyLogScreen />);
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await waitFor(() => expect(screen.queryByLabelText('Edit Banana')).toBeNull());
    expect(calls[0]).toMatchObject({ url: '/api/log/7', method: 'DELETE' });
    expect(screen.getByText('Deleted Banana · 1 each')).toBeTruthy();
    await act(async () => { await fireEvent.press(screen.getByLabelText('Undo')); });
    expect(await screen.findByLabelText('Edit Banana')).toBeTruthy();
    expect(calls[1]).toMatchObject({ url: '/api/log/7/restore', method: 'POST' });
  });

  it('puts the entry back and says so when the delete fails', async () => {
    await render(<DailyLogScreen />);
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === 'DELETE' ? { ok: false, status: 500, json: async () => ({}) } : original(url, init));
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    expect(await screen.findByText('Could not delete that entry. Please try again.')).toBeTruthy();
    expect(screen.getByLabelText('Edit Banana')).toBeTruthy();
  });

  it('a 404 on delete means it is already gone: the row stays removed, no error, nothing to undo (as on web)', async () => {
    deleteStatus = 404;
    await render(<DailyLogScreen />);
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await waitFor(() => expect(screen.queryByLabelText('Edit Banana')).toBeNull());
    expect(screen.queryByLabelText('Undo')).toBeNull();
    expect(screen.queryByText(/Could not delete/)).toBeNull();
  });

  it('a failed Undo shows an error and keeps Undo available', async () => {
    restoreStatus = 500;
    await render(<DailyLogScreen />);
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Undo')); });
    expect(await screen.findByText('Could not restore that entry. Please try again.')).toBeTruthy();
    expect(screen.getByLabelText('Undo')).toBeTruthy();
  });

  it('a second delete within the window stacks a second Undo bar', async () => {
    listed = [entry(1, 105), entry(1, 105, { id: 8, nameSnapshot: 'Apple' })];
    await render(<DailyLogScreen />);
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await act(async () => { await fireEvent.press(screen.getByLabelText('Delete Apple')); });
    expect(screen.getByText('Deleted Banana · 1 each')).toBeTruthy();
    expect(screen.getByText('Deleted Apple · 1 each')).toBeTruthy();
    expect(screen.getAllByLabelText('Undo')).toHaveLength(2);
  });
});
