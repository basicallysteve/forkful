import NetInfo from '@react-native-community/netinfo';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';

import { OnlineProvider } from '@/lib/online';
import DailyLogScreen from '../app/(tabs)/log/[date]';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: '2026-12-08' }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(), configure: jest.fn() },
}));

type State = { isConnected: boolean | null; isInternetReachable: boolean | null };
const online: State = { isConnected: true, isInternetReachable: true };
const offline: State = { isConnected: false, isInternetReachable: false };
let emit: (state: State) => void;

const fetchMock = jest.fn();
let networkUp = true;
const calls = (prefix: string) => fetchMock.mock.calls.filter(([url]) => String(url).startsWith(prefix)).length;

const me = { id: '1', username: 'maya', mealSlots: [], nutritionGoal: null };
const log = {
  logDate: '2026-12-08', total: {},
  entries: [{
    id: 1, sourceType: 'food', foodId: 1, food: null, productId: null, product: null, nameSnapshot: 'Oatmeal',
    nutritionStatus: 'complete', amount: 1, unit: 'cup', logDate: '2026-12-08', mealSlot: 'Breakfast',
    calories: 300, protein: 10, carbs: 20, fat: 5, fiber: 3, dateAdded: '2026-12-08T09:00:00.000Z',
  }],
};

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetFoodLogStore();
  networkUp = true;
  (NetInfo.addEventListener as jest.Mock).mockImplementation((listener: (s: State) => void) => {
    emit = (state) => act(() => listener(state));
    return jest.fn();
  });
  fetchMock.mockImplementation(async (url: string) => {
    if (!networkUp) throw new TypeError('Network request failed');
    const body = String(url).startsWith('/api/users/me') ? me : log;
    return { ok: true, status: 200, json: async () => body };
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('daily log refetch on reconnect', () => {
  it('reloads the day and the profile once when the network returns after a failed load', async () => {
    networkUp = false;
    await render(<OnlineProvider><DailyLogScreen /></OnlineProvider>);
    await emit(offline);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(calls('/api/log')).toBe(1);
    expect(calls('/api/users/me')).toBe(1);

    networkUp = true;
    await emit(online);
    expect(await screen.findByText('Oatmeal')).toBeTruthy();
    expect(calls('/api/log')).toBe(2);
    expect(calls('/api/users/me')).toBe(2);
  });

  it('does not refetch while online, and repeated events do not duplicate the refetch', async () => {
    await render(<OnlineProvider><DailyLogScreen /></OnlineProvider>);
    expect(await screen.findByText('Oatmeal')).toBeTruthy();
    await emit(online);
    await emit(online);
    await waitFor(() => expect(calls('/api/log')).toBe(1));
    expect(calls('/api/users/me')).toBe(1);

    await emit(offline);
    await emit(offline);
    await emit(online);
    await emit(online);
    await emit(online);
    await waitFor(() => expect(calls('/api/log')).toBe(2));
    // The profile loaded fine, so it is not fetched again.
    expect(calls('/api/users/me')).toBe(1);
  });
});
