import { useRef, useState } from 'react';
import { errorMessageFor } from '@forkful/core/lib/api/errors';

type Status = 'idle' | 'saved' | 'error';

/**
 * Save-on-change state for one Profile section. `change` updates the value at once (optimistic) and
 * saves it. Saves run one at a time: taps made while one is in flight collapse into a single follow-up
 * save of the latest value, so no change is lost and no stale data is sent. On failure the value goes
 * back to the last saved one and `error` holds the message.
 */
export function useAutoSave<T>(initial: T, save: (value: T) => Promise<void>) {
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(initial);
  const saved = useRef(initial);
  const running = useRef(false);

  async function flush() {
    if (running.current) return;
    running.current = true;
    while (latest.current !== saved.current) {
      const sending = latest.current;
      try {
        await save(sending);
        saved.current = sending;
        if (latest.current === sending) setStatus('saved');
      } catch (err) {
        latest.current = saved.current;
        setValue(saved.current);
        setError(errorMessageFor(err, 'save your changes'));
        setStatus('error');
      }
    }
    running.current = false;
  }

  function change(next: T) {
    latest.current = next;
    setValue(next);
    setStatus('idle');
    setError(null);
    void flush();
  }

  return { value, change, saved: status === 'saved', error };
}
