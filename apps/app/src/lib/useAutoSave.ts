import { useEffect, useRef, useState } from 'react';
import { errorMessageFor } from '@forkful/core/lib/api/errors';

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** How long "Saved ✓" stays on screen after the last save finishes. */
export const SAVED_VISIBLE_MS = 2500;

type Status = 'idle' | 'saved' | 'error';

/**
 * Save-on-change state for one Profile section. `change` updates the value at once (optimistic) and
 * saves it. Saves run one at a time: taps made while one is in flight collapse into a single follow-up
 * save of the latest value, so no change is lost and no stale data is sent. On failure the value goes
 * back to the last saved one and `error` holds the message; a tap made while that save was in flight is
 * dropped with it (the screen shows the last saved state, never a half-applied one). A save is skipped
 * when the latest value equals the last saved one (compared by value, as the values are plain JSON).
 * "Saved" clears itself after 2.5 seconds; a new edit or a failure clears it at once.
 */
export function useAutoSave<T>(initial: T, save: (value: T) => Promise<void>) {
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(initial);
  const saved = useRef(initial);
  const running = useRef(false);
  const unmounted = useRef(false);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function cancelClear() {
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = null;
  }

  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      cancelClear();
    };
  }, []);

  function showSaved() {
    if (unmounted.current) return;
    cancelClear();
    setStatus('saved');
    clearTimer.current = setTimeout(() => {
      clearTimer.current = null;
      setStatus('idle');
    }, SAVED_VISIBLE_MS);
  }

  async function flush() {
    if (running.current) return;
    running.current = true;
    while (!sameValue(latest.current, saved.current)) {
      const sending = latest.current;
      try {
        await save(sending);
        saved.current = sending;
        if (sameValue(latest.current, sending)) showSaved();
      } catch (err) {
        latest.current = saved.current;
        setValue(saved.current);
        cancelClear();
        setError(errorMessageFor(err, 'save your changes'));
        setStatus('error');
      }
    }
    running.current = false;
  }

  function change(next: T) {
    latest.current = next;
    setValue(next);
    cancelClear();
    setStatus('idle');
    setError(null);
    void flush();
  }

  return { value, change, saved: status === 'saved', error };
}
