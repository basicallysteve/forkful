import { StyleSheet } from 'react-native';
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
let pantryUnit: string;
let deleteStatus: number;
let restoreStatus: number;

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetFoodLogStore();
  calls = [];
  listed = [entry(1, 105)];
  pantryUnit = 'each';
  deleteStatus = 200;
  restoreStatus = 200;
  patchResult = { status: 200, body: { ...entry(2, 210), clearedPantryItems: [], levelChanges: [] } };
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const respond = (r: { status: number; body: unknown }) => ({ ok: r.status < 300, status: r.status, json: async () => r.body });
    if (url.startsWith('/api/users/me')) return respond({ status: 200, body: me });
    if (url.startsWith('/api/pantry')) return respond({ status: 200, body: [{ id: 3, fillLevel: null, currentSize: { size: 5, unit: pantryUnit }, addedDate: '2026-12-01T00:00:00.000Z', expirationDate: null, frozenDate: null }] });
    if (init?.method) calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body as string) : undefined });
    if (init?.method === 'PATCH') return respond(patchResult);
    if (init?.method === 'DELETE') return respond({ status: deleteStatus, body: deleteStatus === 200 ? {} : { error: 'Log entry not found' } });
    if (init?.method === 'POST' && url.endsWith('/restore')) return respond({ status: restoreStatus, body: restoreStatus === 200 ? (listed as { id: number }[]).find((e) => url.includes(`/${e.id}/`)) : { error: 'nope' } });
    return respond({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: listed } });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

// A horizontal drag on a row, built as the touch history React Native's PanResponder reads (dx = to - from).
const history = (t: number, prev: number, cur: number) => ({
  touchHistory: {
    touchBank: [{ touchActive: true, startPageX: 100, startPageY: 0, startTimeStamp: 1, previousPageX: prev, previousPageY: 0, previousTimeStamp: t - 1, currentPageX: cur, currentPageY: 0, currentTimeStamp: t }],
    indexOfSingleActiveTouch: 0, mostRecentTimeStamp: t, numberActiveTouches: 1,
  },
});
async function swipe(id: number, from: number, to: number) {
  const row = screen.getByTestId(`entry-row-${id}`);
  await act(async () => {
    row.props.onMoveShouldSetResponderCapture(history(2, from, from + (to - from) / 4));
    expect(row.props.onMoveShouldSetResponder(history(2, from, from + (to - from) / 4))).toBe(true);
    row.props.onResponderGrant(history(3, from, from));
    row.props.onResponderMove(history(4, from, to));
    row.props.onResponderRelease(history(5, to, to));
  });
}
const swipeLeft = (id = 7) => swipe(id, 300, 100);
const swipeRight = (id = 7) => swipe(id, 100, 300);

async function openEdit() {
  await render(<DailyLogScreen />);
  await swipeLeft();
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
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({ url: '/api/log/7', method: 'PATCH', body: { amount: 2 } });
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

describe('swipe to reveal Edit and Delete', () => {
  it('hides the buttons until a left swipe, which reveals both and acts on nothing', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    expect(screen.queryByLabelText('Edit Banana')).toBeNull();
    await swipeLeft();
    expect(screen.getByLabelText('Edit Banana')).toBeTruthy();
    expect(screen.getByLabelText('Delete Banana')).toBeTruthy();
    expect(calls).toEqual([]);
    expect(screen.queryByText('Edit entry')).toBeNull();
  });

  it('shows Edit and Delete inline in the same row, beside the content, as web does', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    expect(screen.queryByTestId('entry-actions-7')).toBeNull();
    await swipeLeft();
    const row = screen.getByTestId('entry-row-7');
    const actions = within(row).getByTestId('entry-actions-7');
    // Both buttons live in one actions strip inside the row container, a sibling of the content (not a line below it).
    expect(within(actions).getByLabelText('Edit Banana')).toBeTruthy();
    expect(within(actions).getByLabelText('Delete Banana')).toBeTruthy();
    expect(within(actions).getByText('Edit')).toBeTruthy();
    expect(within(actions).getByText('Delete')).toBeTruthy();
    expect(actions.parent).toBe(screen.getByTestId('entry-content-7').parent);
    // The strip is laid over the row's right edge, so it adds no height: the row does not grow or push rows below.
    const style = StyleSheet.flatten(actions.props.style);
    expect(style.position).toBe('absolute');
    expect(style.top).toBe(0);
    expect(style.bottom).toBe(0);
    expect(style.right).toBe(0);
  });

  it('keeps amount and kcal visible when open: content stops short of the strip and the amount and kcal wrap below the name', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    const closed = StyleSheet.flatten(screen.getByTestId('entry-content-7').props.style) ?? {};
    expect(closed.paddingRight ?? 0).toBe(0);
    await swipeLeft();
    const content = StyleSheet.flatten(screen.getByTestId('entry-content-7').props.style);
    const strip = StyleSheet.flatten(screen.getByTestId('entry-actions-7').props.style);
    // Nothing slides under the strip; the content's right padding clears it (web: 156px for two 72px buttons).
    expect(content.transform).toBeUndefined();
    expect(content.paddingRight).toBe(156);
    expect(content.paddingRight).toBeGreaterThanOrEqual(strip.width);
    // The name takes the full narrowed width; amount and kcal wrap to the line below.
    expect(StyleSheet.flatten(screen.getByTestId('entry-main-7').props.style).flexWrap).toBe('wrap');
    expect(StyleSheet.flatten(screen.getByText('Banana').props.style).width).toBe('100%');
    expect(screen.getByText('105 kcal')).toBeTruthy();
    expect(screen.getByText('1 each')).toBeTruthy();
  });

  it('when open the name cannot shrink or grow, so its 100% basis forces amount and kcal onto the next line', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    // Closed: the name keeps its flex-1 className and has no inline override.
    expect(screen.getByText('Banana').props.style).toBeUndefined();
    expect(screen.getByText('Banana').props.className).toContain('flex-1');
    await swipeLeft();
    const name = StyleSheet.flatten(screen.getByText('Banana').props.style);
    expect(name.flexShrink).toBe(0);
    expect(name.flexGrow).toBe(0);
    expect(name.flexBasis).toBe('100%');
  });

  it('the row wrapper is accessible so VoiceOver can offer the actions while it is closed', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    expect(screen.getByTestId('entry-row-7').props.accessible).toBe(true);
  });

  it('a right swipe closes the row', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    await swipeLeft();
    await swipeRight();
    expect(screen.queryByLabelText('Edit Banana')).toBeNull();
  });

  it('a tap elsewhere closes the row', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    await swipeLeft();
    await fireEvent(screen.getByTestId('daily-log-scroll'), 'touchStart');
    expect(screen.queryByLabelText('Edit Banana')).toBeNull();
  });

  it('tapping Edit closes the row and it stays closed after the sheet closes', async () => {
    await openEdit();
    expect(screen.getByText('Edit entry')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cancel'));
    expect(screen.queryByLabelText('Edit Banana')).toBeNull();
  });

  it('exposes Edit and Delete as accessibility actions without swiping', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    const row = screen.getByTestId('entry-row-7');
    expect(row.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['edit', 'delete']);
    await act(async () => { row.props.onAccessibilityAction({ nativeEvent: { actionName: 'edit' } }); });
    expect(screen.getByText('Edit entry')).toBeTruthy();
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

  it('saves without updatePantry when the new unit cannot convert to the pantry unit', async () => {
    pantryUnit = 'cup';
    listed = [entry(1, 105, { pantryItemId: 3 })];
    await openEdit();
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    await act(async () => { await fireEvent.press(screen.getByText('Save')); });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ amount: 2 }));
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
  it('keeps the Undo bar outside the scrolling list so it is visible wherever the row was', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    await swipeLeft();
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    expect(await screen.findByLabelText('Undo')).toBeTruthy();
    expect(within(screen.getByTestId('daily-log-scroll')).queryByLabelText('Undo')).toBeNull();
  });

  it('deletes at once without a confirm, then Undo restores it', async () => {
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    await swipeLeft();
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await waitFor(() => expect(screen.queryByLabelText('Edit Banana')).toBeNull());
    expect(calls[0]).toMatchObject({ url: '/api/log/7', method: 'DELETE' });
    expect(screen.getByText('Deleted Banana · 1 each')).toBeTruthy();
    await act(async () => { await fireEvent.press(screen.getByLabelText('Undo')); });
    expect(await screen.findByTestId('entry-row-7')).toBeTruthy();
    expect(calls[1]).toMatchObject({ url: '/api/log/7/restore', method: 'POST' });
  });

  it('puts the entry back and says so when the delete fails', async () => {
    await render(<DailyLogScreen />);
    const original = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === 'DELETE' ? { ok: false, status: 500, json: async () => ({}) } : original(url, init));
    await screen.findByText('Banana');
    await swipeLeft();
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    expect(await screen.findByText('Could not delete that entry. Please try again.')).toBeTruthy();
    expect(screen.getByTestId('entry-row-7')).toBeTruthy();
  });

  it('a 404 on delete means it is already gone: the row stays removed, no error, nothing to undo (as on web)', async () => {
    deleteStatus = 404;
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    await swipeLeft();
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await waitFor(() => expect(screen.queryByLabelText('Edit Banana')).toBeNull());
    expect(screen.queryByLabelText('Undo')).toBeNull();
    expect(screen.queryByText(/Could not delete/)).toBeNull();
  });

  it('a failed Undo shows an error and keeps Undo available', async () => {
    restoreStatus = 500;
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    await swipeLeft();
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Undo')); });
    expect(await screen.findByText('Could not restore that entry. Please try again.')).toBeTruthy();
    expect(screen.getByLabelText('Undo')).toBeTruthy();
  });

  it('a second delete within the window stacks a second Undo bar', async () => {
    listed = [entry(1, 105), entry(1, 105, { id: 8, nameSnapshot: 'Apple' })];
    await render(<DailyLogScreen />);
    await screen.findByText('Banana');
    await swipeLeft();
    await act(async () => { await fireEvent.press(await screen.findByLabelText('Delete Banana')); });
    await swipeLeft(8);
    await act(async () => { await fireEvent.press(screen.getByLabelText('Delete Apple')); });
    expect(screen.getByText('Deleted Banana · 1 each')).toBeTruthy();
    expect(screen.getByText('Deleted Apple · 1 each')).toBeTruthy();
    expect(screen.getAllByLabelText('Undo')).toHaveLength(2);
  });
});
