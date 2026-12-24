import { useCallback, useEffect, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

const DEFAULT_MARGIN = 16;

type Options = {
  /** Gap kept between the field and the edges of the visible area. */
  margin?: number;
  /** The keyboard's height; a change while a field is focused reveals it again (the scroll area just resized). */
  keyboardHeight?: number;
  /** Any value that changes when the layout above or around the field shifts (for example a prompt appearing). */
  layoutKey?: unknown;
};

type FieldOptions = {
  /** Another registered name whose `onLayout` y is used when the field cannot be measured itself (a field inside a block). */
  layoutOf?: string;
};

type Measurable = { measureLayout?: (node: never, onSuccess: (x: number, y: number, width: number, height: number) => void, onFail?: () => void) => void };

/**
 * Reveals a focused input above the keyboard and Done bar. Attach `scrollRef` to the ScrollView and spread
 * `scrollViewProps` on it (it reports the visible height, which the keyboard shrinks, and the scroll offset), then
 * spread `fieldProps(name)` on each TextInput.
 *
 * It reveals the FIELD itself, by its bottom edge: the field is measured against the ScrollView's content
 * (`measureLayout`), so it may sit anywhere inside the content, even in a block taller than the visible area. The
 * scroll is the smallest one that leaves `margin` under the field, never past the field's top (a field taller than the
 * visible area is top-aligned), and none when the field is already fully visible. Until the visible height is known
 * (or when measuring is unavailable) it falls back to aligning the field's top, using its own `onLayout` y, or that of
 * `layoutOf`; that fallback needs the element to be a direct child of the content.
 */
export function useScrollInputIntoView({ margin = DEFAULT_MARGIN, keyboardHeight, layoutKey }: Options = {}) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const positions = useRef<Record<string, number>>({});
  const nodes = useRef<Record<string, Measurable | null>>({});
  const focused = useRef<{ name: string; layoutOf?: string } | null>(null);
  const visibleHeight = useRef(0);
  const offset = useRef(0);

  const reveal = useCallback((top: number, height: number) => {
    let y = offset.current;
    if (visibleHeight.current > 0) {
      // A field too tall to keep the full margin on both sides splits the spare room evenly, so neither side is flush.
      const gap = height >= visibleHeight.current ? margin : Math.min(margin, (visibleHeight.current - height) / 2);
      const bottom = top + height + gap;
      if (bottom > offset.current + visibleHeight.current) y = bottom - visibleHeight.current;
      if (top - gap < y) y = top - gap;
    } else {
      y = top - margin;
    }
    y = Math.max(0, y);
    if (visibleHeight.current > 0 && y === offset.current) return;
    scrollRef.current?.scrollTo({ y, animated: true });
  }, [margin]);

  const revealFocused = useCallback(() => {
    const current = focused.current;
    if (!current) return;
    const fallback = () => reveal(positions.current[current.layoutOf ?? current.name] ?? 0, 0);
    const node = scrollRef.current?.getInnerViewRef?.();
    const field = nodes.current[current.name];
    if (!node || !field?.measureLayout) return fallback();
    // On the new architecture measureLayout never calls onFail; that is safe here because both nodes are mounted
    // (the field is focused, the inner view is its ancestor), so the measure succeeds or the fallback above applies.
    field.measureLayout(node as never, (_x, y, _w, h) => reveal(y, h), fallback);
  }, [reveal]);

  useEffect(() => {
    revealFocused();
  }, [keyboardHeight, layoutKey, revealFocused]);

  const fieldProps = useCallback((name: string, { layoutOf }: FieldOptions = {}) => ({
    ref: (node: unknown) => { nodes.current[name] = node as Measurable | null; },
    onLayout: (e: LayoutChangeEvent) => { positions.current[name] = e.nativeEvent.layout.y; },
    onFocus: () => { focused.current = { name, layoutOf }; revealFocused(); },
    onBlur: () => { if (focused.current?.name === name) focused.current = null; },
  }), [revealFocused]);

  const scrollViewProps = {
    // The keyboard resizes the ScrollView, so the visible height is read from here and the focused field revealed again.
    onLayout: (e: LayoutChangeEvent) => { visibleHeight.current = e.nativeEvent.layout.height; revealFocused(); },
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { offset.current = e.nativeEvent.contentOffset.y; },
    // Content above the field growing or shrinking (an error line appearing) moves the field: reveal it again.
    onContentSizeChange: (_width?: number, _height?: number) => { revealFocused(); },
    scrollEventThrottle: 16,
  };

  return { scrollRef, fieldProps, scrollViewProps };
}
