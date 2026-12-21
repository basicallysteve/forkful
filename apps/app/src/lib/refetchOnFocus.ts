import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

/**
 * Runs `refetch` each time the screen's tab regains focus, not on the first focus (the mount fetch is already
 * running then). Tabs stay mounted, so this is what brings data changed elsewhere onto the screen.
 */
export function useRefetchOnFocus(refetch: () => void) {
  const latest = useRef(refetch);
  const first = useRef(true);
  useEffect(() => {
    latest.current = refetch;
  });
  useFocusEffect(
    useCallback(() => {
      if (first.current) first.current = false;
      else latest.current();
    }, []),
  );
}

export const REFRESH_FAILED = 'Could not refresh. Pull down to try again.';
