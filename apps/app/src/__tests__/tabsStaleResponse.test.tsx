import { act, render } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore, useFoodLogStore } from '@forkful/core/stores/foodLog';
import { resetPantryStore, usePantryStore } from '@forkful/core/stores/pantry';

import { OnlineProvider } from '@/lib/online';
import DailyLogScreen from '../app/(tabs)/log/[date]';
import PantryScreen from '../app/(tabs)/pantry';

let mockDate = '2026-12-08';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: mockDate }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => jest.fn()), configure: jest.fn() },
}));

// Requests that answer only when the test says so, and ignore their abort signal (a response that arrives late).
type Held = { url: string; answer: (body: unknown) => void };
const held: Held[] = [];
const fetchMock = jest.fn((url: string) => new Promise((resolve) => {
  held.push({ url, answer: (body) => resolve({ ok: true, status: 200, json: async () => body }) });
}));
const heldFor = (prefix: string) => held.filter((h) => h.url.startsWith(prefix));

beforeEach(() => {
  held.length = 0;
  fetchMock.mockClear();
  resetApiClient();
  resetFoodLogStore();
  resetPantryStore();
  mockDate = '2026-12-08';
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('a response that arrives after its request was aborted', () => {

  it('Pantry: ignores a stale list that lands after unmount, even when it has items', async () => {
    const view = await render(<OnlineProvider><PantryScreen /></OnlineProvider>);
    const request = heldFor('/api/pantry')[0];
    await view.unmount();
    const stale = { id: 9, sourceType: 'food', food: { id: 9, name: 'Stale' }, addedDate: '2026-12-01T00:00:00.000Z', frozenDate: null, fillLevel: null, status: 'good', expirationDate: null, originalSize: { size: 1, unit: 'cup' }, currentSize: { size: 1, unit: 'cup' } };
    await act(async () => request.answer([stale]));
    expect(usePantryStore.getState().items).toHaveLength(0);
  });

  it('Log: an older day that answers last does not replace the day on screen', async () => {
    const view = await render(<DailyLogScreen />);
    mockDate = '2026-12-09';
    await act(async () => view.rerender(<DailyLogScreen />));
    const [first, second] = heldFor('/api/log?');
    await act(async () => second.answer({ logDate: '2026-12-09', total: {}, entries: [] }));
    await act(async () => first.answer({ logDate: '2026-12-08', total: {}, entries: [] }));
    expect(useFoodLogStore.getState().logDate).toBe('2026-12-09');
  });
});

describe('the loading text is centered like the load failure card', () => {
  const centered = (el: { props: { className?: string } }) => {
    expect(el.props.className).toContain('flex-1');
    expect(el.props.className).toContain('items-center');
    expect(el.props.className).toContain('justify-center');
  };

  it('Pantry', async () => {
    const { findByTestId } = await render(<OnlineProvider><PantryScreen /></OnlineProvider>);
    centered(await findByTestId('screen-loading'));
  });

  it('Log', async () => {
    const { findByTestId } = await render(<DailyLogScreen />);
    centered(await findByTestId('screen-loading'));
  });
});
