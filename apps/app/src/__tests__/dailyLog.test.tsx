import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';

import DailyLogScreen from '../app/(tabs)/log/[date]';

const mockPush = jest.fn();
let mockDate: string | undefined = '2026-12-08';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: mockDate }),
  useRouter: () => ({ push: mockPush }),
}));

const fetchMock = jest.fn();

const entry = (id: number, name: string, mealSlot: string, calories: number) => ({
  id, sourceType: 'food', foodId: id, food: null, productId: null, product: null, nameSnapshot: name,
  nutritionStatus: 'complete', amount: 1, unit: 'cup', logDate: '2026-12-08', mealSlot,
  calories, protein: 10, carbs: 20, fat: 5, fiber: 3, dateAdded: '2026-12-08T09:00:00.000Z',
});

const me = {
  id: '1', username: 'maya', mealSlots: ['Breakfast', 'Lunch'],
  nutritionGoal: { calories: 2000, protein: null, carbs: null, fat: null, fiber: null },
};

function route(log: { status: number; body: unknown }) {
  fetchMock.mockImplementation(async (url: string) => {
    const r = url.startsWith('/api/users/me') ? { status: 200, body: me } : log;
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetFoodLogStore();
  mockDate = '2026-12-08';
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('daily log screen', () => {
  it('shows a day with 2 entries under their Meal Slots, with totals against the Nutrition Goal', async () => {
    route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [entry(1, 'Oatmeal', 'Breakfast', 300), entry(2, 'Chicken salad', 'Lunch', 450)] } });
    await render(<DailyLogScreen />);
    expect(await screen.findByText('Oatmeal')).toBeTruthy();
    expect(screen.getByText('Chicken salad')).toBeTruthy();
    expect(screen.getByText('Breakfast')).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
    expect(screen.getByText('750 / 2000')).toBeTruthy();
    expect(screen.getByText('Protein')).toBeTruthy();
    expect(screen.getByText('20g')).toBeTruthy();
  });

  it('prev and next move the path to /log/YYYY-MM-DD', async () => {
    route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [] } });
    await render(<DailyLogScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Previous day' }));
    expect(mockPush).toHaveBeenLastCalledWith('/log/2026-12-07');
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));
    expect(mockPush).toHaveBeenLastCalledWith('/log/2026-12-09');
  });

  it('shows an empty state for an empty day', async () => {
    route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [] } });
    await render(<DailyLogScreen />);
    expect(await screen.findByText(/Nothing logged on Tue, Dec 8\./)).toBeTruthy();
  });

  it('shows the server message on a 500 instead of crashing', async () => {
    route({ status: 500, body: { error: 'Database is down' } });
    await render(<DailyLogScreen />);
    expect(await screen.findByText('Database is down')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Oatmeal')).toBeNull());
  });
});
