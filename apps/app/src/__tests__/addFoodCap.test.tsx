import { fireEvent, render, screen } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';

import { OnlineProvider } from '@/lib/online';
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
// 105 kcal per each; 'slice' has no weight, so its calories cannot be computed.
const banana = {
  id: 5, name: 'Banana', calories: 105, protein: 1, carbs: 27, fat: 0, fiber: 3, servingSize: 1, servingUnit: 'each',
  measurements: [{ unit: 'each', gramsPerUnit: 118 }, { unit: 'g' }, { unit: 'slice' }],
};
const bananaBar = { id: 9, name: 'Banana bar', calories: 200, protein: 3, carbs: 30, fat: 8, fiber: 2, servingSize: 1, servingUnit: 'bar', measurements: [{ unit: 'bar' }] };
const oats = { ...banana, id: 6, name: 'Oats', calories: 380, servingSize: 100, servingUnit: 'g', measurements: [{ unit: 'g' }] };

const manyFoods = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: 100 + i, name: `Banana ${i + 1}`, calories: 105, protein: 1, carbs: 27, fat: 0, fiber: 3, servingSize: 1, servingUnit: 'each',
  measurements: [{ unit: 'each' }],
}));

async function searchWith(foods: unknown[]) {
  fetchMock.mockImplementation(async (url: string) => {
    const ok = (b: unknown) => ({ ok: true, status: 200, json: async () => b });
    if (url.startsWith('/api/users/me')) return ok(me);
    if (url.startsWith('/api/log/search')) return ok({ suggested: [], pantry: [], foods, products: [] });
    return ok({ logDate: '2026-12-08', total: {}, entries: [] });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  await render(<DailyLogScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Add food to Lunch' }));
  await fireEvent.changeText(screen.getByPlaceholderText('Search foods…'), 'banana');
  await screen.findByText('Banana 1');
}

const NOTE = 'Showing the top 20. Refine your search to narrow the list.';

beforeEach(() => {
  jest.resetAllMocks();
  resetApiClient();
  resetFoodLogStore();
});

describe('add food sheet: capped results note', () => {
  it('shows the note and lists only the top 20 when there are more than 20 Foods', async () => {
    await searchWith(manyFoods(21));
    expect(screen.getByText(NOTE)).toBeTruthy();
    expect(screen.getByText('Banana 20')).toBeTruthy();
    expect(screen.queryByText('Banana 21')).toBeNull();
  });

  it('shows no note at exactly 20 Foods', async () => {
    await searchWith(manyFoods(20));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.getByText('Banana 20')).toBeTruthy();
  });

  it('shows no note below the cap', async () => {
    await searchWith(manyFoods(3));
    expect(screen.queryByText(NOTE)).toBeNull();
  });
});
