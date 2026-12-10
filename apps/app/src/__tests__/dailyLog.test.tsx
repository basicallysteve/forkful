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

function route(log: { status: number; body: unknown }, profile: { status: number; body: unknown } = { status: 200, body: me }) {
  fetchMock.mockImplementation(async (url: string) => {
    const r = url.startsWith('/api/users/me') ? profile : log;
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

  it('still shows the day\'s entries with plain totals when the profile fails', async () => {
    route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [entry(1, 'Oatmeal', 'Breakfast', 300)] } }, { status: 500, body: { error: 'Profile down' } });
    await render(<DailyLogScreen />);
    expect(await screen.findByText('Oatmeal')).toBeTruthy();
    expect(screen.getByText('300')).toBeTruthy();
    expect(screen.queryByText('Profile down')).toBeNull();
  });

  it('fetches the profile once while stepping between days', async () => {
    route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [] } });
    const ui = <DailyLogScreen />;
    await render(ui);
    await screen.findByText(/Nothing logged on Tue, Dec 8\./);
    mockDate = '2026-12-09';
    await screen.rerender(<DailyLogScreen />);
    await screen.findByText(/Nothing logged on Wed, Dec 9\./);
    const profileCalls = fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/users/me'));
    expect(profileCalls).toHaveLength(1);
  });

  it('shows friendly text, not transport text, when the request itself fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed: Could not connect to the server.'));
    await render(<DailyLogScreen />);
    expect(await screen.findByText('Could not load this day\u2019s log. Check your connection and try again.')).toBeTruthy();
    expect(screen.queryByText(/fetch failed/)).toBeNull();
  });

  describe('totals carousel', () => {
    const day = { logDate: '2026-12-08', total: {}, entries: [entry(1, 'Oatmeal', 'Breakfast', 300), entry(2, 'Chicken salad', 'Lunch', 450)] };

    it('has one accessible card per macro in order, with the goal in the label when set', async () => {
      route({ status: 200, body: day });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      expect(screen.getByLabelText('Calories 750 of 2000 kcal')).toBeTruthy();
      expect(screen.getByLabelText('Protein 20 g')).toBeTruthy();
      expect(screen.getByLabelText('Carbs 40 g')).toBeTruthy();
      expect(screen.getByLabelText('Fat 10 g')).toBeTruthy();
      expect(screen.getByLabelText('Fiber 6 g')).toBeTruthy();
    });

    it('falls back to plain labels when the profile fails', async () => {
      route({ status: 200, body: day }, { status: 500, body: { error: 'down' } });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      expect(screen.getByLabelText('Calories 750 kcal')).toBeTruthy();
    });

    it('shows a dot button per card with the first selected, and tapping a dot selects that card', async () => {
      route({ status: 200, body: day });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      expect(screen.getAllByRole('button', { name: /^Show / })).toHaveLength(5);
      expect(screen.getByRole('button', { name: 'Show Calories' })).toBeSelected();
      await fireEvent.press(screen.getByRole('button', { name: 'Show Protein' }));
      expect(screen.getByRole('button', { name: 'Show Protein' })).toBeSelected();
      expect(screen.getByRole('button', { name: 'Show Calories' })).not.toBeSelected();
    });

    it('moves the selected dot when the user swipes to another card', async () => {
      route({ status: 200, body: day });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      const list = screen.getByTestId('totals-carousel');
      await fireEvent(list, 'layout', { nativeEvent: { layout: { width: 300, height: 60, x: 0, y: 0 } } });
      await fireEvent(list, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 600, y: 0 }, layoutMeasurement: { width: 300, height: 60 }, contentSize: { width: 1500, height: 60 } } });
      expect(screen.getByRole('button', { name: 'Show Carbs' })).toBeSelected();
    });
  });
});
