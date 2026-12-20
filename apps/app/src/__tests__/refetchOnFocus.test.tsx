import NetInfo from '@react-native-community/netinfo';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';
import { resetPantryStore } from '@forkful/core/stores/pantry';

import { OnlineProvider } from '@/lib/online';
import DailyLogScreen from '../app/(tabs)/log/[date]';
import PantryScreen from '../app/(tabs)/pantry';

// A screen's focus effect runs on mount (its first focus); `refocus()` runs the latest one again, as returning to the tab does.
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useLocalSearchParams: () => ({ date: '2026-12-08' }),
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
    useFocusEffect: (cb: () => void) => {
      mockFocus = cb;
      useEffect(() => cb(), [cb]);
    },
  };
});
jest.unmock('@/lib/refetchOnFocus');

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(), configure: jest.fn() },
}));

const refocus = () => act(() => { mockFocus?.(); });

const pantryItem = (id: number, name: string) => ({
  id, sourceType: 'food', addedDate: '2026-12-01T00:00:00.000Z', frozenDate: null, fillLevel: null, status: 'good',
  food: { id, name }, expirationDate: '2027-02-01T00:00:00.000Z',
  originalSize: { size: 2, unit: 'cup' }, currentSize: { size: 1, unit: 'cup' },
});
const logEntry = (id: number, name: string) => ({
  id, sourceType: 'food', foodId: 1, food: null, productId: null, product: null, nameSnapshot: name,
  nutritionStatus: 'complete', amount: 1, unit: 'cup', logDate: '2026-12-08', mealSlot: 'Breakfast',
  calories: 300, protein: 10, carbs: 20, fat: 5, fiber: 3, dateAdded: '2026-12-08T09:00:00.000Z',
});

const fetchMock = jest.fn();
let pantry: unknown[] = [];
let entries: unknown[] = [];
let failing = false;
const calls = (prefix: string) => fetchMock.mock.calls.filter(([url]) => String(url).startsWith(prefix)).length;

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetPantryStore();
  resetFoodLogStore();
  mockFocus = null;
  failing = false;
  pantry = [pantryItem(1, 'Yogurt')];
  entries = [logEntry(1, 'Oatmeal')];
  (NetInfo.addEventListener as jest.Mock).mockImplementation(() => jest.fn());
  fetchMock.mockImplementation(async (url: string) => {
    const u = String(url);
    if (u.startsWith('/api/users/me')) return { ok: true, status: 200, json: async () => ({ id: '1', username: 'maya', mealSlots: [], nutritionGoal: null }) };
    if (failing) throw new TypeError('Network request failed');
    const body = u.startsWith('/api/pantry') ? pantry : { logDate: '2026-12-08', total: {}, entries };
    return { ok: true, status: 200, json: async () => body };
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

const pull = (scroll: { props: Record<string, any> }) => act(async () => { scroll.props.refreshControl.props.onRefresh(); }); // eslint-disable-line @typescript-eslint/no-explicit-any

describe('Pantry tab', () => {
  const renderScreen = () => render(<OnlineProvider><PantryScreen /></OnlineProvider>);

  it('does not fetch a second time on its first focus', async () => {
    await renderScreen();
    expect(await screen.findByText('Yogurt')).toBeTruthy();
    expect(calls('/api/pantry')).toBe(1);
  });

  it('refetches when the tab regains focus and shows new items without a loading flash', async () => {
    await renderScreen();
    await screen.findByText('Yogurt');
    pantry = [pantryItem(1, 'Yogurt'), pantryItem(2, 'Spinach')];
    await refocus();
    expect(calls('/api/pantry')).toBe(2);
    expect(screen.getByText('Yogurt')).toBeTruthy();
    expect(screen.queryByText(/Loading your pantry/)).toBeNull();
    expect(await screen.findByText('Spinach')).toBeTruthy();
  });

  it('refetches on pull-to-refresh', async () => {
    await renderScreen();
    await screen.findByText('Yogurt');
    pantry = [pantryItem(2, 'Spinach')];
    await pull(screen.getByTestId('pantry-scroll'));
    expect(calls('/api/pantry')).toBe(2);
    expect(await screen.findByText('Spinach')).toBeTruthy();
  });

  it('keeps the list and shows an error when a refresh fails', async () => {
    await renderScreen();
    await screen.findByText('Yogurt');
    failing = true;
    await pull(screen.getByTestId('pantry-scroll'));
    expect(await screen.findByText(/Could not refresh/)).toBeTruthy();
    expect(screen.getByText('Yogurt')).toBeTruthy();
    expect(screen.queryByText('Could not load your pantry')).toBeNull();
  });

  it('clears the refresh error once a later refresh works', async () => {
    await renderScreen();
    await screen.findByText('Yogurt');
    failing = true;
    await refocus();
    await screen.findByText(/Could not refresh/);
    failing = false;
    await refocus();
    await waitFor(() => expect(screen.queryByText(/Could not refresh/)).toBeNull());
  });
});

describe('Daily Log tab', () => {
  const renderScreen = () => render(<OnlineProvider><DailyLogScreen /></OnlineProvider>);

  it('does not fetch a second time on its first focus', async () => {
    await renderScreen();
    expect(await screen.findByText('Oatmeal')).toBeTruthy();
    expect(calls('/api/log')).toBe(1);
  });

  it('refetches when the tab regains focus and shows new entries without a loading flash', async () => {
    await renderScreen();
    await screen.findByText('Oatmeal');
    entries = [logEntry(1, 'Oatmeal'), logEntry(2, 'Toast')];
    await refocus();
    expect(calls('/api/log')).toBe(2);
    expect(screen.getByText('Oatmeal')).toBeTruthy();
    expect(screen.queryByText(/Loading/)).toBeNull();
    expect(await screen.findByText('Toast')).toBeTruthy();
  });

  it('refetches on pull-to-refresh', async () => {
    await renderScreen();
    await screen.findByText('Oatmeal');
    entries = [logEntry(2, 'Toast')];
    await pull(screen.getByTestId('daily-log-scroll'));
    expect(calls('/api/log')).toBe(2);
    expect(await screen.findByText('Toast')).toBeTruthy();
  });

  it('keeps the entries and shows an error when a refresh fails', async () => {
    await renderScreen();
    await screen.findByText('Oatmeal');
    failing = true;
    await pull(screen.getByTestId('daily-log-scroll'));
    expect(await screen.findByText(/Could not refresh/)).toBeTruthy();
    expect(screen.getByText('Oatmeal')).toBeTruthy();
  });
});
