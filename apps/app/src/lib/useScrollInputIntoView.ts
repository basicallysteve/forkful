import { useCallback, useEffect, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';

const DEFAULT_MARGIN = 16;

type Options = {
  /** Gap kept above the focused field. */
  margin?: number;
  /** The keyboard's height; a change while a field is focused scrolls it into view again (the scroll area just resized). */
  keyboardHeight?: number;
  /** Any value that changes when the layout above or around the field shifts (for example a prompt appearing). */
  layoutKey?: unknown;
};

/**
 * Scrolls a focused input into view above the keyboard and Done bar. Attach `scrollRef` to the ScrollView and spread
 * `fieldProps(name)` on each TextInput. A field must be a direct child of the ScrollView's content (or sit in a
 * wrapper that is), since `onLayout` reports its y within its parent.
 */
export function useScrollInputIntoView({ margin = DEFAULT_MARGIN, keyboardHeight, layoutKey }: Options = {}) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef<Record<string, number>>({});
  const focused = useRef<string | null>(null);

  const scrollTo = useCallback((name: string) => {
    scrollRef.current?.scrollTo({ y: Math.max(0, (positions.current[name] ?? 0) - margin), animated: true });
  }, [margin]);

  useEffect(() => {
    if (focused.current !== null) scrollTo(focused.current);
  }, [keyboardHeight, layoutKey, scrollTo]);

  const fieldProps = useCallback((name: string) => ({
    onLayout: (e: LayoutChangeEvent) => { positions.current[name] = e.nativeEvent.layout.y; },
    onFocus: () => { focused.current = name; scrollTo(name); },
    onBlur: () => { if (focused.current === name) focused.current = null; },
  }), [scrollTo]);

  return { scrollRef, fieldProps };
}
