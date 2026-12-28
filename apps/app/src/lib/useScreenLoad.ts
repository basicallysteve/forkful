import { useCallback, useEffect, useRef, useState } from 'react';

import { useRefetchOnReconnect } from '@/lib/online';
import { useRefetchOnFocus } from '@/lib/refetchOnFocus';

export type ScreenLoad = {
  /** `loading` is a first load (including a changed `key`); `error` is a first load that failed. */
  status: 'loading' | 'ready' | 'error';
  /** What the first load threw (the screen words it, e.g. with `loadFailureMessage`); null otherwise. */
  error: unknown;
  /** A pull-to-refresh is running (drives `RefreshControl`). Focus and reconnect reloads do not set it. */
  refreshing: boolean;
  /** A reload after the first load failed. The old data stays on screen; show a line, not the failure card. */
  refreshError: boolean;
  /** Reload in the background after a write (no spinner, data and status kept; a failure sets `refreshError`). */
  reload: () => void;
  /** Pull-to-refresh: reloads, keeping the data and the ready status. */
  refresh: () => void;
  /** Try again after a failed first load: shows the loading state and loads once more. */
  retry: () => void;
};

type Settled = { key: string; error: unknown } | null;

/**
 * Owns one screen's load: the reload counter, the AbortController, first load versus refresh, and the reloads
 * when the tab regains focus (not its first focus) and when the network comes back.
 *
 * `load(signal)` fetches and writes the result into its store; throw to fail. It must pass `signal` to the request.
 * It is read through a ref, so it may be an inline function. A new `key` (say, the viewed day) is a first load.
 * An in-flight load is aborted on a key change, on unmount and by a newer reload; an aborted or superseded load
 * never sets state.
 */
export function useScreenLoad(key: string, load: (signal: AbortSignal) => Promise<unknown>): ScreenLoad {
  const [settled, setSettled] = useState<Settled>(null);
  const [reloads, setReloads] = useState(0);
  // Keyed, so a refresh flag from another key is ignored without resetting state inside an effect.
  const [refreshState, setRefresh] = useState<{ key: string; refreshing: boolean; failed: boolean } | null>(null);
  // The key whose data is on screen; a different key is a first load, so a refresh failure never applies to it.
  const loadedKey = useRef<string | null>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });

  const reload = useCallback(() => setReloads((n) => n + 1), []);
  useRefetchOnReconnect(reload);
  useRefetchOnFocus(reload);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    if (loadedKey.current !== null && loadedKey.current !== key) {
      loadedKey.current = null;
    }
    let request: Promise<unknown>;
    try {
      request = Promise.resolve(latest.current(signal));
    } catch (err) {
      request = Promise.reject(err);
    }
    request
      .then(() => {
        if (signal.aborted) return;
        loadedKey.current = key;
        setSettled({ key, error: null });
        setRefresh({ key, refreshing: false, failed: false });
      })
      .catch((err: unknown) => {
        if (signal.aborted) return;
        if (loadedKey.current === key) setRefresh({ key, refreshing: false, failed: true });
        else setSettled({ key, error: err ?? new Error('Load failed') });
      });
    return () => controller.abort();
  }, [key, reloads]);

  const refresh = useCallback(() => {
    setRefresh({ key, refreshing: true, failed: false });
    reload();
  }, [key, reload]);
  const retry = useCallback(() => {
    setSettled(null);
    reload();
  }, [reload]);

  const current = settled?.key === key ? settled : null;
  const mine = refreshState?.key === key ? refreshState : null;
  const status = current === null ? 'loading' : current.error === null ? 'ready' : 'error';
  return { status, error: current?.error ?? null, refreshing: mine?.refreshing ?? false, refreshError: mine?.failed ?? false, reload, refresh, retry };
}
