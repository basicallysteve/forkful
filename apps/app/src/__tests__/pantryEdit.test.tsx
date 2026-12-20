import { Keyboard, PixelRatio, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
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
  return { __esModule: true, default: DateTimePicker, DateTimePicker };
});

const fetchMock = jest.fn();
const yogurt = { id: 3, name: 'Greek yogurt', servingUnit: 'g', measurements: [{ unit: 'g' }, { unit: 'cup', gramsPerUnit: 245 }] };
const make = (id: number, extra: Record<string, unknown> = {}) => ({
  id, sourceType: 'food', food: { ...yogurt, id, name: `Item ${id}` }, addedDate: '2026-12-01T00:00:00.000Z', frozenDate: null, fillLevel: null, status: 'good',
  expirationDate: '2027-01-15T00:00:00.000Z', originalSize: { size: 4, unit: 'cup' }, currentSize: { size: 3, unit: 'cup' }, ...extra,
});

let server: Record<string, unknown>[];
let removed: Record<string, unknown>[];
let calls: { method: string; url: string; body?: Record<string, unknown> }[];
let failWrites: boolean;
let failPut: boolean;
let hold: Promise<void> | null;
let release: () => void;

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetPantryStore();
  server = [make(1), make(2, { fillLevel: 'partially_used', currentSize: { size: 2, unit: 'cup' } }), make(3, { frozenDate: '2026-12-10T00:00:00.000Z' })];
  removed = [];
  calls = [];
  failWrites = false;
  failPut = false;
  hold = null;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const ok = (body: unknown, status = 200) => ({ ok: true, status, json: async () => body });
    const method = init?.method ?? 'GET';
    if (method === 'GET') return ok(server);
    if (hold) await hold;
    if (failWrites) return { ok: false, status: 500, json: async () => ({ error: 'boom' }) };
    const id = Number(url.split('/')[3]);
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ method, url, body });
    const found = server.find((i) => i.id === id);
    if (url.endsWith('/restore')) {
      const back = removed.find((i) => i.id === id)!;
      server = [...server, back];
      removed = removed.filter((i) => i.id !== id);
      return ok({ ...back, currentSize: { size: 0, unit: (back.currentSize as { unit: string }).unit } });
    }
    if (method === 'DELETE') {
      removed.push(found!);
      server = server.filter((i) => i.id !== id);
      return { ok: true, status: 204, json: async () => ({}) };
    }
    if (method === 'PUT' && failPut) return { ok: false, status: 500, json: async () => ({ error: 'boom' }) };
    if (body.currentSizeAmount === 0) {
      removed.push(found!);
      server = server.filter((i) => i.id !== id);
      return ok({ ...found, currentSize: { size: 0, unit: 'cup' }, clearedPantryItems: [{ id, name: `Item ${id}` }] });
    }
    const merged = { ...found, ...(body.currentSizeAmount !== undefined ? { currentSize: { size: body.currentSizeAmount, unit: body.currentSizeUnit ?? 'cup' } } : {}), ...(body.fillLevel !== undefined ? { fillLevel: body.fillLevel } : {}) };
    server = server.map((i) => (i.id === id ? merged : i));
    return ok(merged);
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

const renderScreen = () => render(<OnlineProvider><PantryScreen /></OnlineProvider>);
const openItem = async (id: number) => {
  await renderScreen();
  await fireEvent.press(await screen.findByTestId(`pantry-row-${id}`));
};
const save = () => screen.getByRole('button', { name: 'Save' });
const StyleSheetFlatten = (s: unknown) => StyleSheet.flatten(s as never);
const writes = () => calls.filter((c) => c.method === 'PUT');
async function pick(group: string, label: string) {
  if (!screen.queryByLabelText(group)) await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${group}:`) }));
  await fireEvent.press(within(screen.getByLabelText(group)).getByRole('button', { name: label }));
}

describe('Pantry edit sheet', () => {
  it('opens when a row is tapped and shows that item', async () => {
    await openItem(1);
    expect(screen.getByText('Edit pantry item')).toBeTruthy();
    expect(screen.getByLabelText('Amount').props.value).toBe('3');
  });

  it('changing the Fill Level persists it and reloads the list', async () => {
    await openItem(2);
    expect(screen.getByLabelText('Original size').props.value).toBe('4');
    await pick('Level', 'Almost empty');
    await fireEvent.press(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ fillLevel: 'almost_empty', originalSizeAmount: 4, currentSizeUnit: 'cup' });
    await waitFor(() => expect(screen.queryByText('Edit pantry item')).toBeNull());
    expect(await screen.findByText('Almost empty')).toBeTruthy();
  });

  it('saves a new exact amount and unit', async () => {
    await openItem(1);
    await fireEvent.changeText(screen.getByLabelText('Amount'), '1.5');
    await pick('Unit', 'grams');
    await fireEvent.press(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ currentSizeAmount: 1.5, currentSizeUnit: 'g' });
  });

  it('disables Save for an empty or zero amount', async () => {
    await openItem(1);
    await fireEvent.changeText(screen.getByLabelText('Amount'), '0');
    expect(save().props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText('Amount'), '');
    expect(save().props.accessibilityState.disabled).toBe(true);
  });

  it('sets the expiry from the picker and clears it again', async () => {
    await openItem(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Change expiry date' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Pick expiry' }));
    await fireEvent.press(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ expirationDate: '2026-12-31' });
  });

  it('clears the expiry', async () => {
    await openItem(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Change expiry date' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Clear expiry date' }));
    await fireEvent.press(save());
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0].body).toMatchObject({ expirationDate: null });
  });

  it('freezes an item from the edit sheet, and thaws a frozen one', async () => {
    await openItem(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Freeze' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(typeof writes()[0].body?.frozenDate).toBe('string');
    await waitFor(() => expect(screen.queryByText('Edit pantry item')).toBeNull());
    await fireEvent.press(screen.getByTestId('pantry-row-3'));
    await fireEvent.press(screen.getByRole('button', { name: 'Thaw' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1].body).toEqual({ frozenDate: null });
  });

  it('keeps freeze and thaw off the list rows', async () => {
    await renderScreen();
    await screen.findByTestId('pantry-row-1');
    expect(screen.queryByRole('button', { name: 'Freeze' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Thaw' })).toBeNull();
  });

  it('shows a message and stays open when a save fails, and blocks a second tap while saving', async () => {
    await openItem(1);
    failWrites = true;
    await fireEvent.changeText(screen.getByLabelText('Amount'), '2');
    await fireEvent.press(save());
    expect(await screen.findByText('Could not save that. Please try again.')).toBeTruthy();
    expect(screen.getByText('Edit pantry item')).toBeTruthy();
    failWrites = false;
    hold = new Promise<void>((resolve) => { release = resolve; });
    // The save is held open: the button is disabled while it is in flight, and one request is sent.
    const first = fireEvent.press(save());
    const saving = await screen.findByRole('button', { name: 'Saving…' });
    expect(saving.props.accessibilityState.disabled).toBe(true);
    release();
    await first;
    await waitFor(() => expect(writes()).toHaveLength(1));
  });

  it('uses an item up, then Undo brings it back at its old amount', async () => {
    await openItem(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Use it up' }));
    await waitFor(() => expect(writes()[0]?.body).toMatchObject({ currentSizeAmount: 0 }));
    expect(await screen.findByText('Item 1 used up')).toBeTruthy();
    expect(screen.queryByTestId('pantry-row-1')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByTestId('pantry-row-1')).toBeTruthy();
    expect(calls.some((c) => c.url.endsWith('/api/pantry/1/restore'))).toBe(true);
    expect(writes()[1].body).toMatchObject({ currentSizeAmount: 3, currentSizeUnit: 'cup' });
    expect(screen.queryByText('Item 1 used up')).toBeNull();
  });

  it('removes an item, then Undo restores it', async () => {
    await openItem(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/pantry/1')).toBe(true));
    expect(await screen.findByText('Removed Item 1')).toBeTruthy();
    expect(screen.queryByTestId('pantry-row-1')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByTestId('pantry-row-1')).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/pantry/1/restore')).toBe(true);
  });

  it('keeps the item and shows a message when removing fails', async () => {
    await openItem(1);
    failWrites = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('Could not remove that. Please try again.')).toBeTruthy();
    expect(screen.getByText('Edit pantry item')).toBeTruthy();
  });

  it('drops the Undo bar after its window passes', async () => {
    jest.useFakeTimers();
    try {
      await openItem(1);
      await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
      expect(await screen.findByText('Removed Item 1')).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(6100); });
      expect(screen.queryByText('Removed Item 1')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('Undo of a used-up item that fails after the restore reloads the list and retries only the size write', async () => {
    await openItem(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Use it up' }));
    expect(await screen.findByText('Item 1 used up')).toBeTruthy();
    failPut = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Could not restore Item 1. Please try again.')).toBeTruthy();
    // The restore went through, so the list is reloaded and shows the item again.
    expect(await screen.findByTestId('pantry-row-1')).toBeTruthy();
    expect(calls.filter((c) => c.url.endsWith('/restore'))).toHaveLength(1);
    // The Undo bar stays so the User can retry.
    failPut = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(writes().filter((c) => c.body?.currentSizeAmount === 3)).toHaveLength(2));
    expect(calls.filter((c) => c.url.endsWith('/restore'))).toHaveLength(1);
    await waitFor(() => expect(screen.queryByText('Could not restore Item 1. Please try again.')).toBeNull());
  });

  it.each(['Use it up', 'Remove'])('sends one write when %s is pressed twice before the first resolves', async (name) => {
    await openItem(1);
    hold = new Promise<void>((resolve) => { release = resolve; });
    const button = screen.getByRole('button', { name });
    // Both presses land in one batch, before `busy` has re-rendered the buttons as disabled.
    await act(async () => {
      fireEvent.press(button);
      fireEvent.press(button);
    });
    release();
    await waitFor(() => expect(screen.queryByText('Edit pantry item')).toBeNull());
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(1);
  });

  describe('large text', () => {
    afterEach(() => { jest.restoreAllMocks(); });
    const direction = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)?.flexDirection;

    it('keeps the actions in one row at the default text size', async () => {
      jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
      await openItem(1);
      expect(direction('edit-actions')).toBe('row');
    });

    it('stacks the actions and lets the header title shrink at accessibility text sizes, so Cancel stays whole', async () => {
      jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2.5);
      await openItem(1);
      expect(direction('edit-actions')).toBe('column');
      expect(StyleSheet.flatten(screen.getByTestId('edit-header-title').props.style)?.flexShrink).toBe(1);
      expect(StyleSheet.flatten(screen.getByRole('button', { name: 'Cancel' }).props.style)?.flexShrink).toBe(0);
    });
  });

  describe('keyboard', () => {
    // Keyboard is mocked in jest, so capture the listeners the sheet registers and call them as iOS would.
    const handlers: Record<string, (e: unknown) => void> = {};
    beforeEach(() => {
      jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: (e: unknown) => void) => { handlers[event] = cb; return { remove: jest.fn() }; }) as never);
    });
    afterEach(() => { jest.restoreAllMocks(); });
    const showKeyboard = () => act(() => { handlers.keyboardWillShow({ endCoordinates: { height: 300 } }); });
    it.each([['exact', 1, 'Amount'], ['level', 2, 'Original size']])('lifts the Save bar and offers Done while the keyboard is up (%s)', async (_n, id, field) => {
      await openItem(id as number);
      expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
      await fireEvent(screen.getByLabelText(field as string), 'focus');
      await showKeyboard();
      expect(StyleSheetFlatten(screen.getByTestId('save-bar').props.style)).toMatchObject({ paddingBottom: 308 });
      const dismiss = jest.spyOn(Keyboard, 'dismiss');
      await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
      expect(dismiss).toHaveBeenCalled();
      await act(() => { handlers.keyboardWillHide({}); });
      expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    });
  });

  describe('tracking switch', () => {
    it('offers Exact and Fill level chips, selected to match the item', async () => {
      await openItem(2);
      expect(screen.getByRole('button', { name: 'Fill level' }).props.accessibilityState.selected).toBe(true);
      expect(screen.getByRole('button', { name: 'Exact' }).props.accessibilityState.selected).toBe(false);
    });

    it('has no switch for a Prepared Meal', async () => {
      server = [{ ...make(1), sourceType: 'recipe', food: undefined, recipeNameSnapshot: 'Lemon chicken' }];
      await openItem(1);
      expect(screen.queryByRole('button', { name: 'Fill level' })).toBeNull();
    });

    it('Exact to Fill level suggests the level from the share left and keeps a valid amount', async () => {
      await openItem(1);
      await fireEvent.press(screen.getByRole('button', { name: 'Fill level' }));
      expect(screen.getByRole('button', { name: 'Level: Partially used' })).toBeTruthy();
      expect(screen.getByLabelText('Original size').props.value).toBe('4');
      await fireEvent.press(save());
      await waitFor(() => expect(writes()).toHaveLength(1));
      expect(writes()[0].body).toMatchObject({ fillLevel: 'partially_used', currentSizeAmount: 3, currentSizeUnit: 'cup', originalSizeAmount: 4, originalSizeUnit: 'cup' });
    });

    it('Exact to Fill level lets the level set the amount when the typed amount is in another unit', async () => {
      await openItem(1);
      await pick('Unit', 'grams');
      await fireEvent.press(screen.getByRole('button', { name: 'Fill level' }));
      await fireEvent.press(save());
      await waitFor(() => expect(writes()).toHaveLength(1));
      expect(writes()[0].body).toMatchObject({ fillLevel: 'partially_used', currentSizeUnit: 'cup' });
      expect(writes()[0].body?.currentSizeAmount).toBeUndefined();
    });

    it('Fill level to Exact keeps the item amount when the level and original are untouched', async () => {
      await openItem(2);
      await fireEvent.press(screen.getByRole('button', { name: 'Exact' }));
      expect(screen.getByLabelText('Amount').props.value).toBe('2');
      await fireEvent.press(save());
      await waitFor(() => expect(writes()).toHaveLength(1));
      expect(writes()[0].body).toMatchObject({ fillLevel: null, currentSizeAmount: 2, currentSizeUnit: 'cup', originalSizeAmount: 4 });
    });

    it('Fill level to Exact prefills the estimate of a changed level, in the original unit', async () => {
      await openItem(2);
      await pick('Level', 'Almost empty');
      await fireEvent.press(screen.getByRole('button', { name: 'Exact' }));
      expect(screen.getByLabelText('Amount').props.value).toBe('0.6');
      await fireEvent.press(save());
      await waitFor(() => expect(writes()).toHaveLength(1));
      expect(writes()[0].body).toMatchObject({ fillLevel: null, currentSizeAmount: 0.6, currentSizeUnit: 'cup' });
    });
  });
});
