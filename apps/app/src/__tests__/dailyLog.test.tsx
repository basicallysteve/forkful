import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';

import type { DailyLog, FoodLogEntry } from '@forkful/core/types/FoodLogEntry';
import DailyLogScreen from '../app/(tabs)/log/[date]';

const mockPush = jest.fn();
const mockSetParams = jest.fn();
const mockReplace = jest.fn();
let mockDate: string | undefined = '2026-12-08';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: mockDate }),
  useRouter: () => ({ push: mockPush, replace: mockReplace, setParams: mockSetParams }),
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

  it('prev, next and Back to today change the date param on this screen, never pushing another', async () => {
    route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [] } });
    await render(<DailyLogScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Previous day' }));
    expect(mockSetParams).toHaveBeenLastCalledWith({ date: '2026-12-07' });
    await fireEvent.press(screen.getByRole('button', { name: 'Next day' }));
    expect(mockSetParams).toHaveBeenLastCalledWith({ date: '2026-12-09' });
    await fireEvent.press(screen.getByRole('button', { name: 'Back to today' }));
    expect(mockSetParams).toHaveBeenLastCalledWith({ date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('fetches the profile once when the day changes, and the new day once', async () => {
    route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [] } });
    const view = await render(<DailyLogScreen />);
    await screen.findByText(/Nothing logged on/);
    const count = (prefix: string) => fetchMock.mock.calls.filter(([u]) => String(u).startsWith(prefix)).length;
    expect(count('/api/users/me')).toBe(1);
    mockDate = '2026-12-09';
    await act(async () => view.rerender(<DailyLogScreen />));
    mockDate = '2026-12-10';
    await act(async () => view.rerender(<DailyLogScreen />));
    expect(count('/api/users/me')).toBe(1);
    expect(count('/api/log?')).toBe(3);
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
    // Expo's native fetch rejects with a plain-named Error whose message starts 'fetch failed: ', not a TypeError.
    fetchMock.mockRejectedValue(new Error('fetch failed: Could not connect to the server.'));
    await render(<DailyLogScreen />);
    expect(await screen.findByText("Couldn't load this day's log")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.queryByText(/fetch failed/)).toBeNull();
  });

  describe('load failure card', () => {
    const callsTo = (prefix: string) => fetchMock.mock.calls.filter(([url]) => String(url).startsWith(prefix)).length;

    it('shows the server message under the headline on a 500', async () => {
      route({ status: 500, body: { error: 'Database is down' } });
      await render(<DailyLogScreen />);
      expect(await screen.findByText("Couldn't load this day's log")).toBeTruthy();
      expect(screen.getByText('Database is down')).toBeTruthy();
      expect(screen.getByRole('alert')).toBeTruthy();
    });

    const contentStyle = () => StyleSheet.flatten(screen.getByTestId('daily-log-scroll').props.contentContainerStyle);

    it('lets the content grow on a failure so the card centers', async () => {
      route({ status: 500, body: { error: 'Database is down' } });
      await render(<DailyLogScreen />);
      await screen.findByText('Database is down');
      expect(contentStyle()?.flexGrow).toBe(1);
    });

    it('does not change the content growth when the day loads', async () => {
      route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [entry(1, 'Oatmeal', 'Breakfast', 300)] } });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      expect(contentStyle()?.flexGrow).toBeUndefined();
    });

    it('Try again fetches the day once more and shows it when it loads', async () => {
      fetchMock.mockRejectedValue(new Error('fetch failed: Could not connect to the server.'));
      await render(<DailyLogScreen />);
      const retry = await screen.findByRole('button', { name: 'Try again' });
      const before = callsTo('/api/log');
      route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [entry(1, 'Oatmeal', 'Breakfast', 300)] } });
      await fireEvent.press(retry);
      expect(await screen.findByText('Oatmeal')).toBeTruthy();
      expect(callsTo('/api/log')).toBe(before + 1);
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('shows the loading animation, not the card, while the retry is in flight', async () => {
      fetchMock.mockRejectedValue(new Error('fetch failed: Could not connect to the server.'));
      await render(<DailyLogScreen />);
      const retry = await screen.findByRole('button', { name: 'Try again' });
      fetchMock.mockImplementation(() => new Promise(() => {}));
      await fireEvent.press(retry);
      expect(await screen.findByTestId('screen-loading')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
  });

  describe('totals carousel', () => {
    const day = { logDate: '2026-12-08', total: {}, entries: [entry(1, 'Oatmeal', 'Breakfast', 300), entry(2, 'Chicken salad', 'Lunch', 450)] };

    it('has one accessible card per macro in order, with the goal in the label when set', async () => {
      route({ status: 200, body: day });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      expect(screen.getByLabelText('Calories 750 of 2000 kcal, 1250 left')).toBeTruthy();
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
      await fireEvent(screen.getByTestId('totals-carousel'), 'layout', { nativeEvent: { layout: { width: 300, height: 60, x: 0, y: 0 } } });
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

    describe('goal progress', () => {
      const goalMe = (nutritionGoal: object) => ({ ...me, nutritionGoal });
      // Day totals: 750 kcal, 20g protein, 40g carbs, 10g fat, 6g fiber.
      const withGoals = async (goal: object) => {
        route({ status: 200, body: day }, { status: 200, body: goalMe(goal) });
        await render(<DailyLogScreen />);
        await screen.findByText('Oatmeal');
      };
      const fill = (k: string) => screen.getByTestId(`progress-fill-${k}`);

      it('shows a bar filled to total over goal and how much is left, in the label too', async () => {
        await withGoals({ calories: 3000, protein: null, carbs: null, fat: null, fiber: null });
        expect(fill('calories').props.style).toMatchObject({ width: '25%' });
        expect(screen.getByText('Calories · 2250 left')).toBeTruthy();
        expect(screen.getByLabelText('Calories 750 of 3000 kcal, 2250 left')).toBeTruthy();
      });

      it('has no bar, and no left or over text, for a macro without a goal', async () => {
        await withGoals({ calories: 3000, protein: null, carbs: null, fat: null, fiber: null });
        expect(screen.queryByTestId('progress-fill-protein')).toBeNull();
        expect(screen.queryByText(/Protein ·/)).toBeNull();
      });

      it('has no bars when the profile fails', async () => {
        route({ status: 200, body: day }, { status: 500, body: { error: 'down' } });
        await render(<DailyLogScreen />);
        await screen.findByText('Oatmeal');
        expect(screen.queryByTestId('progress-fill-calories')).toBeNull();
      });

      it('caps the fill at 100% and says how much is over, with the unit', async () => {
        await withGoals({ calories: 450, protein: 8, carbs: null, fat: null, fiber: null });
        expect(fill('calories').props.style).toMatchObject({ width: '100%' });
        expect(screen.getByText('Calories · 300 over')).toBeTruthy();
        expect(screen.getByText('Protein · 12g over')).toBeTruthy();
        expect(screen.getByLabelText('Calories 750 of 450 kcal, 300 over')).toBeTruthy();
      });

      it('turns amber over goal for Calories and Fat only', async () => {
        await withGoals({ calories: 450, protein: 8, carbs: 30, fat: 4, fiber: 2 });
        expect(fill('calories').props.className).toContain('bg-fork-warning');
        expect(fill('fat').props.className).toContain('bg-fork-warning');
        for (const k of ['protein', 'carbs', 'fiber']) expect(fill(k).props.className).toContain('bg-fork-accent-text');
      });

      it('rounds left and over to the macro\'s own precision, with no float noise', async () => {
        route({ status: 200, body: { logDate: '2026-12-08', total: {}, entries: [{ ...entry(1, 'Oatmeal', 'Breakfast', 300), protein: 0.7 }] } }, { status: 200, body: goalMe({ calories: null, protein: 1, carbs: null, fat: 0.5, fiber: null }) });
        await render(<DailyLogScreen />);
        await screen.findByText('Oatmeal');
        expect(screen.getByText('Protein · 0.3g left')).toBeTruthy();
        expect(screen.getByText('Fat · 4.5g over')).toBeTruthy();
      });

      it('shows calories as whole numbers, with the value, left text and label consistent, and an unrounded bar', async () => {
        // Wire shape of GET /api/log: DailyLog with ISO string dates (core's RawDailyLog).
        type Wire = Omit<DailyLog, 'entries'> & { entries: (Omit<FoodLogEntry, 'dateAdded'> & { dateAdded: string })[] };
        const e = { ...entry(1, 'Feast', 'Breakfast', 1643.5), protein: 10.5 };
        const body: Wire = { logDate: '2026-12-08', total: { calories: 1643.5, protein: 10.5, carbs: 20, fat: 5, fiber: 3 }, entries: [e as unknown as Wire['entries'][number]] };
        route({ status: 200, body }, { status: 200, body: goalMe({ calories: 2000, protein: 20, carbs: null, fat: null, fiber: null }) });
        await render(<DailyLogScreen />);
        await screen.findByText('Feast');
        expect(screen.getByText('1644 / 2000')).toBeTruthy();
        expect(screen.getByText('Calories · 356 left')).toBeTruthy();
        expect(screen.getByLabelText('Calories 1644 of 2000 kcal, 356 left')).toBeTruthy();
        expect(fill('calories').props.style).toMatchObject({ width: `${(1643.5 / 2000) * 100}%` });
        // Other macros keep their one-decimal grams.
        expect(screen.getByText('Protein · 9.5g left')).toBeTruthy();
      });

      it('treats a goal of 0 as no goal: plain value, no bar, no left or over text', async () => {
        await withGoals({ calories: 0, protein: null, carbs: null, fat: null, fiber: null });
        expect(screen.queryByTestId('progress-fill-calories')).toBeNull();
        expect(screen.queryByText(/Calories ·/)).toBeNull();
        expect(screen.getByText('750')).toBeTruthy();
        expect(screen.getByLabelText('Calories 750 kcal')).toBeTruthy();
      });

      it('shows a full bar and "0 left", not over, when the total equals the goal', async () => {
        await withGoals({ calories: 750, protein: null, carbs: null, fat: null, fiber: null });
        expect(fill('calories').props.style).toMatchObject({ width: '100%' });
        expect(fill('calories').props.className).toContain('bg-fork-accent-text');
        expect(screen.getByText('Calories · 0 left')).toBeTruthy();
        expect(screen.getByLabelText('Calories 750 of 750 kcal, 0 left')).toBeTruthy();
      });

      it('stays accent while under goal', async () => {
        await withGoals({ calories: 3000, protein: null, carbs: null, fat: null, fiber: null });
        expect(fill('calories').props.className).toContain('bg-fork-accent-text');
      });
    });

    it('draws the selected dot as a wider accent pill and gives every dot a 44pt touch target', async () => {
      route({ status: 200, body: day });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      const dot = screen.getByTestId('totals-dot-calories');
      expect(dot.props.className).toContain('bg-fork-accent-text');
      expect(dot.props.className).toContain('w-5');
      expect(screen.getByTestId('totals-dot-protein').props.className).toContain('bg-fork-border');
      expect(screen.getByTestId('totals-dot-protein').props.className).toContain('w-2');
      const flat = (id: string) => StyleSheet.flatten(screen.getByRole('button', { name: id }).props.style);
      expect(flat('Show Protein')).toMatchObject({ minWidth: 44, minHeight: 44 });
    });

    it('does not move the selected dot when tapped before the list has a width', async () => {
      route({ status: 200, body: day });
      await render(<DailyLogScreen />);
      await screen.findByText('Oatmeal');
      await fireEvent.press(screen.getByRole('button', { name: 'Show Fat' }));
      expect(screen.getByRole('button', { name: 'Show Calories' })).toBeSelected();
    });
  });
});
