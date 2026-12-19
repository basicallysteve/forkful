import NetInfo from '@react-native-community/netinfo';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetPantryStore } from '@forkful/core/stores/pantry';

import { OnlineProvider } from '@/lib/online';
import PantryScreen from '../app/(tabs)/pantry';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(), configure: jest.fn() },
}));

type State = { isConnected: boolean | null; isInternetReachable: boolean | null };
let emit: (state: State) => void;

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

const base = { sourceType: 'food', addedDate: '2026-12-01T00:00:00.000Z', frozenDate: null, fillLevel: null, status: 'good' };
const item = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  ...base, id, food: { id, name }, expirationDate: inDays(30),
  originalSize: { size: 2, unit: 'cup' }, currentSize: { size: 1, unit: 'cup' }, ...extra,
});
const items = [
  item(1, 'Greek yogurt', { expirationDate: inDays(30) }),
  item(2, 'Milk', { expirationDate: inDays(3) }),
  item(3, 'Spinach', { expirationDate: inDays(-2) }),
  item(4, 'Rice', { expirationDate: null, fillLevel: 'partially_used' }),
  item(5, 'Peas', { frozenDate: '2026-12-10T00:00:00.000Z', expirationDate: null }),
  { ...item(6, 'x', { expirationDate: inDays(40) }), sourceType: 'recipe', food: undefined, recipeNameSnapshot: 'Lemon chicken' },
];

const fetchMock = jest.fn();
let body: unknown = items;
beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetPantryStore();
  body = items;
  (NetInfo.addEventListener as jest.Mock).mockImplementation((listener: (s: State) => void) => {
    emit = (state) => act(() => listener(state));
    return jest.fn();
  });
  fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: async () => body }));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

const renderScreen = () => render(<OnlineProvider><PantryScreen /></OnlineProvider>);
const names = () => screen.getAllByTestId(/^pantry-row-/).map((r) => within(r).getAllByTestId('pantry-name')[0].props.children);

describe('Pantry screen (read)', () => {
  it('replaces the coming soon placeholder with the items', async () => {
    await renderScreen();
    expect(await screen.findByText('Greek yogurt')).toBeTruthy();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });

  it('shows quantity as current / original with unit', async () => {
    await renderScreen();
    const row = await screen.findByTestId('pantry-row-1');
    expect(within(row).getByText('1 cup / 2 cups')).toBeTruthy();
  });

  it('shows a Fill Level item as words, not an amount', async () => {
    await renderScreen();
    const row = await screen.findByTestId('pantry-row-4');
    expect(within(row).getByText('Partially used')).toBeTruthy();
    expect(within(row).queryByText(/cup/)).toBeNull();
  });

  it('shows the expiry status per the Status Legend, plus Frozen and Prepared', async () => {
    await renderScreen();
    expect(within(await screen.findByTestId('pantry-row-1')).getByText('Good')).toBeTruthy();
    expect(within(screen.getByTestId('pantry-row-2')).getByText('Expiring soon')).toBeTruthy();
    expect(within(screen.getByTestId('pantry-row-3')).getByText('Expired')).toBeTruthy();
    expect(within(screen.getByTestId('pantry-row-5')).getByText('Frozen')).toBeTruthy();
    const meal = screen.getByTestId('pantry-row-6');
    expect(within(meal).getByText('Lemon chicken')).toBeTruthy();
    expect(within(meal).getByText('Prepared')).toBeTruthy();
  });

  it('filters by search: "yog" leaves only Greek yogurt', async () => {
    await renderScreen();
    await screen.findByText('Greek yogurt');
    await fireEvent.changeText(screen.getByLabelText('Search pantry'), 'yog');
    expect(names()).toEqual(['Greek yogurt']);
  });

  it('filters by status', async () => {
    await renderScreen();
    await screen.findByText('Greek yogurt');
    await fireEvent.press(screen.getByRole('button', { name: 'Expired' }));
    expect(names()).toEqual(['Spinach']);
    await fireEvent.press(screen.getByRole('button', { name: 'All' }));
    expect(names()).toHaveLength(6);
  });

  it('sorts by expiration by default (no expiration last) and by name on request', async () => {
    await renderScreen();
    await screen.findByText('Greek yogurt');
    expect(names()).toEqual(['Spinach', 'Milk', 'Greek yogurt', 'Lemon chicken', 'Peas', 'Rice']);
    await fireEvent.press(screen.getByRole('button', { name: 'Name' }));
    expect(names()).toEqual(['Greek yogurt', 'Lemon chicken', 'Milk', 'Peas', 'Rice', 'Spinach']);
  });

  it('shows plain empty-state text with no add button for an empty pantry', async () => {
    body = [];
    await renderScreen();
    expect(await screen.findByText('Add your first item')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /add/i })).toBeNull();
  });

  it('shows no-match text, not the empty state, when a filter hides everything', async () => {
    await renderScreen();
    await screen.findByText('Greek yogurt');
    await fireEvent.changeText(screen.getByLabelText('Search pantry'), 'zzz');
    expect(screen.getByText('No items match')).toBeTruthy();
    expect(screen.queryByText('Add your first item')).toBeNull();
  });

  it('gives touch targets of at least 44pt to the filter and sort buttons', async () => {
    await renderScreen();
    await screen.findByText('Greek yogurt');
    for (const name of ['All', 'Good', 'Expiring soon', 'Expired', 'Expiration', 'Name']) {
      expect(screen.getByRole('button', { name }).props.style).toEqual(expect.objectContaining({ minHeight: 44 }));
    }
  });
});

describe('Pantry chips', () => {
  it('sizes every chip in a row equally (flex 1), stretched to one height, and lets labels wrap instead of clipping', async () => {
    await renderScreen();
    await screen.findByText('Greek yogurt');
    for (const name of ['All', 'Good', 'Expiring soon', 'Expired', 'Expiration', 'Name']) {
      const chip = screen.getByRole('button', { name });
      expect(chip.props.style).toEqual(expect.objectContaining({ flex: 1, minHeight: 44 }));
      expect(within(chip).getByText(name).props.numberOfLines).toBeUndefined();
    }
    for (const id of ['pantry-status-chips', 'pantry-sort-chips']) {
      expect(screen.getByTestId(id).props.className).toContain('items-stretch');
    }
  });
});

describe('Pantry screen loading', () => {
  it('shows the failure card and loads again on Try again', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderScreen();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('Could not load your pantry')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Greek yogurt')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reloads once when the network returns after a failed load', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await renderScreen();
    await emit({ isConnected: false, isInternetReachable: false });
    expect(await screen.findByRole('alert', { name: /could not load/i })).toBeTruthy();
    await emit({ isConnected: true, isInternetReachable: true });
    expect(await screen.findByText('Greek yogurt')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('aborts the in-flight request on unmount without an error', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      signals.push(init?.signal ?? undefined);
      return new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    });
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const view = await renderScreen();
    expect(signals[0]).toBeDefined();
    view.unmount();
    await waitFor(() => expect(signals[0]?.aborted).toBe(true));
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
