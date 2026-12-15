import { act, render, screen, waitFor } from '@testing-library/react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';

import DailyLogScreen from '../app/(tabs)/log/[date]';

let mockDate = '2026-12-08';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: mockDate }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
}));

// A request that never answers on its own; it rejects with an AbortError only when its signal aborts, as fetch does.
type Pending = { url: string; signal: AbortSignal | undefined };
const pending: Pending[] = [];
const fetchMock = jest.fn((url: string, init?: RequestInit) => {
  pending.push({ url, signal: init?.signal ?? undefined });
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
  });
});
const requestFor = (prefix: string) => pending.filter((p) => p.url.startsWith(prefix));

beforeEach(() => {
  pending.length = 0;
  fetchMock.mockClear();
  resetApiClient();
  resetFoodLogStore();
  mockDate = '2026-12-08';
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('daily log aborts in-flight requests', () => {
  it('aborts the day request when the date changes, and the aborted one sets no error', async () => {
    const view = await render(<DailyLogScreen />);
    const first = requestFor('/api/log?')[0];
    expect(first.signal).toBeDefined();
    expect(first.signal?.aborted).toBe(false);

    mockDate = '2026-12-09';
    await act(async () => view.rerender(<DailyLogScreen />));
    expect(first.signal?.aborted).toBe(true);
    expect(requestFor('/api/log?')).toHaveLength(2);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('aborts the day and profile requests on unmount without an error or a state update warning', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const view = await render(<DailyLogScreen />);
    const day = requestFor('/api/log?')[0];
    const profile = requestFor('/api/users/me')[0];
    await view.unmount();
    expect(day.signal?.aborted).toBe(true);
    expect(profile.signal?.aborted).toBe(true);
    await act(async () => {});
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
