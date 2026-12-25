import NetInfo from '@react-native-community/netinfo';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { OnlineProvider } from '@/lib/online';
import { useScreenLoad } from '@/lib/useScreenLoad';

// `refocus()` runs the latest focus effect again, as returning to the tab does; the first run is the mount focus.
let mockFocus: (() => void) | null = null;
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return {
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

type NetState = { isConnected: boolean | null; isInternetReachable: boolean | null };
let emit: (state: NetState) => void;
const offline: NetState = { isConnected: false, isInternetReachable: false };
const online: NetState = { isConnected: true, isInternetReachable: true };

// Each call to `load` is one request: it stays pending until the test settles it, and rejects with an
// AbortError when its signal aborts, as fetch does.
type Request = { signal: AbortSignal; resolve: () => void; reject: (err: unknown) => void };
let requests: Request[] = [];
const load = jest.fn((signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  requests.push({ signal, resolve, reject });
  signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
}));
const wrapper = ({ children }: { children: ReactNode }) => <OnlineProvider>{children}</OnlineProvider>;
const setup = async (initialKey = 'a') => await renderHook(({ k }: { k: string }) => useScreenLoad(k, load), { wrapper, initialProps: { k: initialKey } });
const last = () => requests[requests.length - 1];
const refocus = () => act(() => { mockFocus?.(); });

beforeEach(() => {
  jest.resetAllMocks();
  requests = [];
  mockFocus = null;
  load.mockImplementation((signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    requests.push({ signal, resolve, reject });
    signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
  }));
  (NetInfo.addEventListener as jest.Mock).mockImplementation((listener: (s: NetState) => void) => {
    emit = (state) => act(() => listener(state));
    return jest.fn();
  });
});

describe('useScreenLoad first load', () => {
  it('is loading until the first load resolves, then ready', async () => {
    const { result } = await setup();
    expect(result.current.status).toBe('loading');
    expect(requests).toHaveLength(1);
    await act(async () => last().resolve());
    expect(result.current).toMatchObject({ status: 'ready', error: null, refreshing: false, refreshError: false });
  });

  it('surfaces a first-load failure as error, and retry loads again with the loading state', async () => {
    const { result } = await setup();
    const failure = new TypeError('Network request failed');
    await act(async () => last().reject(failure));
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(failure);

    await act(() => result.current.retry());
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
    expect(requests).toHaveLength(2);
    await act(async () => last().resolve());
    expect(result.current.status).toBe('ready');
  });
});

describe('useScreenLoad key changes', () => {
  it('counts a key change as a first load and aborts the request for the old key', async () => {
    const { result, rerender } = await setup('a');
    await act(async () => last().resolve());
    expect(result.current.status).toBe('ready');
    const [first] = requests;

    await rerender({ k: 'b' });
    expect(result.current.status).toBe('loading');
    expect(result.current.refreshing).toBe(false);
    expect(requests).toHaveLength(2);
    expect(first.signal.aborted).toBe(true);
  });

  it('aborts the in-flight load on a key change and the aborted one sets no error', async () => {
    const { result, rerender } = await setup('a');
    const [first] = requests;
    expect(first.signal.aborted).toBe(false);

    await rerender({ k: 'b' });
    await act(async () => {});
    expect(first.signal.aborted).toBe(true);
    expect(result.current.status).toBe('loading');
    expect(result.current.error).toBeNull();
  });

  it('never lets a stale response overwrite the newer key', async () => {
    const { result, rerender } = await setup('a');
    const [stale] = requests;
    await rerender({ k: 'b' });
    await act(async () => stale.resolve());
    expect(result.current.status).toBe('loading');
    await act(async () => last().resolve());
    expect(result.current.status).toBe('ready');
  });

  it('shows a failure of the new key as error, not as a refresh error, even after the old key loaded', async () => {
    const { result, rerender } = await setup('a');
    await act(async () => last().resolve());
    await rerender({ k: 'b' });
    await act(async () => last().reject(new Error('boom')));
    expect(result.current.status).toBe('error');
    expect(result.current.refreshError).toBe(false);
  });

  it('aborts the in-flight load on unmount', async () => {
    const { unmount } = await setup();
    const [first] = requests;
    await unmount();
    expect(first.signal.aborted).toBe(true);
  });
});

describe('useScreenLoad refresh', () => {
  it('keeps ready while refreshing, and refreshing is true until the refresh settles', async () => {
    const { result } = await setup();
    await act(async () => last().resolve());
    await act(() => result.current.refresh());
    expect(result.current).toMatchObject({ status: 'ready', refreshing: true });
    expect(requests).toHaveLength(2);
    await act(async () => last().resolve());
    expect(result.current).toMatchObject({ status: 'ready', refreshing: false, refreshError: false });
  });

  it('keeps the data (ready) and sets refreshError when a refresh fails, then clears it on success', async () => {
    const { result } = await setup();
    await act(async () => last().resolve());
    await act(() => result.current.refresh());
    await act(async () => last().reject(new TypeError('Network request failed')));
    expect(result.current).toMatchObject({ status: 'ready', error: null, refreshing: false, refreshError: true });

    await act(() => result.current.refresh());
    await act(async () => last().resolve());
    expect(result.current.refreshError).toBe(false);
  });

  it('aborts the previous request when a newer refresh starts, and the aborted one sets no error', async () => {
    const { result } = await setup();
    await act(async () => last().resolve());
    await act(() => result.current.refresh());
    const older = last();
    await act(() => result.current.refresh());
    expect(older.signal.aborted).toBe(true);
    await act(async () => {});
    expect(result.current.refreshError).toBe(false);
    await act(async () => last().resolve());
    expect(result.current).toMatchObject({ status: 'ready', refreshing: false, refreshError: false });
  });

  it('never lets a stale refresh response overwrite a newer failure', async () => {
    const { result } = await setup();
    await act(async () => last().resolve());
    await act(() => result.current.refresh());
    const older = last();
    await act(() => result.current.refresh());
    await act(async () => last().reject(new Error('boom')));
    await act(async () => older.resolve());
    expect(result.current.refreshError).toBe(true);
  });
});

describe('useScreenLoad refetch on focus', () => {
  it('does not load a second time on the first focus', async () => {
    await setup();
    await act(async () => {});
    expect(requests).toHaveLength(1);
  });

  it('reloads when the tab regains focus without showing the loading state', async () => {
    const { result } = await setup();
    await act(async () => last().resolve());
    await refocus();
    expect(requests).toHaveLength(2);
    expect(result.current.status).toBe('ready');
    await act(async () => last().resolve());
    expect(result.current.status).toBe('ready');
  });

  it('keeps the data and sets refreshError when a focus reload fails, then clears it on the next focus', async () => {
    const { result } = await setup();
    await act(async () => last().resolve());
    await refocus();
    await act(async () => last().reject(new TypeError('Network request failed')));
    expect(result.current).toMatchObject({ status: 'ready', refreshError: true });
    await refocus();
    await act(async () => last().resolve());
    expect(result.current.refreshError).toBe(false);
  });
});

describe('useScreenLoad refetch on reconnect', () => {
  it('reloads once when the network returns after a failed first load', async () => {
    const { result } = await setup();
    await emit(offline);
    await act(async () => last().reject(new TypeError('Network request failed')));
    expect(result.current.status).toBe('error');
    await emit(online);
    expect(requests).toHaveLength(2);
    await act(async () => last().resolve());
    expect(result.current.status).toBe('ready');
  });

  it('does not reload on the first load', async () => {
    await setup();
    await act(async () => {});
    expect(requests).toHaveLength(1);
  });
});

describe('useScreenLoad key round trips and robustness', () => {
  it('shows an error, with a working retry, when a key that loaded before fails after another key failed', async () => {
    const { result, rerender } = await setup('a');
    await act(async () => last().resolve());
    await rerender({ k: 'b' });
    await act(async () => last().reject(new Error('b failed')));
    await rerender({ k: 'a' });
    const failure = new TypeError('Network request failed');
    await act(async () => last().reject(failure));
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(failure);
    expect(result.current.refreshError).toBe(false);

    await act(async () => result.current.retry());
    expect(result.current.status).toBe('loading');
    await act(async () => last().resolve());
    expect(result.current.status).toBe('ready');
  });

  it('shows an error when the key goes a to b to a before b settles and a then fails', async () => {
    const { result, rerender } = await setup('a');
    await act(async () => last().resolve());
    await rerender({ k: 'b' });
    await rerender({ k: 'a' });
    await act(async () => last().reject(new Error('a failed')));
    expect(result.current.status).toBe('error');
    await act(async () => result.current.retry());
    await act(async () => last().resolve());
    expect(result.current.status).toBe('ready');
  });

  it('clears a stale refreshError and refreshing when the key changes', async () => {
    const { result, rerender } = await setup('a');
    await act(async () => last().resolve());
    await act(async () => result.current.refresh());
    await act(async () => last().reject(new Error('boom')));
    expect(result.current.refreshError).toBe(true);
    await act(async () => result.current.refresh());
    expect(result.current.refreshing).toBe(true);
    await rerender({ k: 'b' });
    expect(result.current).toMatchObject({ status: 'loading', refreshing: false, refreshError: false });
  });

  it('turns a synchronous throw from load into a first-load error', async () => {
    const failure = new Error('sync');
    load.mockImplementationOnce(() => { throw failure; });
    const { result } = await setup();
    await act(async () => {});
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe(failure);
  });
});
