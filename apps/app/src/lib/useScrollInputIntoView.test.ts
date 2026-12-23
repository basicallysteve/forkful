import { act, renderHook } from '@testing-library/react-native';

import { useScrollInputIntoView } from './useScrollInputIntoView';

const layout = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 300, height: 48 } } }) as never;

function setup(initial: { keyboardHeight?: number; layoutKey?: unknown } = {}) {
  const scrollTo = jest.fn();
  const hook = renderHook((props: { keyboardHeight?: number; layoutKey?: unknown }) => useScrollInputIntoView(props), { initialProps: initial });
  (hook.result.current.scrollRef as { current: unknown }).current = { scrollTo };
  return { ...hook, scrollTo };
}

describe('useScrollInputIntoView', () => {
  it('scrolls to a focused field minus the margin', () => {
    const { result, scrollTo } = setup();
    const field = result.current.fieldProps('amount');
    act(() => { field.onLayout(layout(200)); field.onFocus(); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 184, animated: true });
  });

  it('never scrolls above the top', () => {
    const { result, scrollTo } = setup();
    const field = result.current.fieldProps('amount');
    act(() => { field.onLayout(layout(5)); field.onFocus(); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it('keeps each field on its own position', () => {
    const { result, scrollTo } = setup();
    const a = result.current.fieldProps('a');
    const b = result.current.fieldProps('b');
    act(() => { a.onLayout(layout(100)); b.onLayout(layout(400)); b.onFocus(); });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 384, animated: true });
  });

  it('scrolls again when the keyboard height or layout key changes while a field is focused', () => {
    const { result, rerender, scrollTo } = setup({ keyboardHeight: 0, layoutKey: false });
    const field = result.current.fieldProps('amount');
    act(() => { field.onLayout(layout(300)); field.onFocus(); });
    scrollTo.mockClear();
    rerender({ keyboardHeight: 336, layoutKey: false });
    expect(scrollTo).toHaveBeenCalledWith({ y: 284, animated: true });
    scrollTo.mockClear();
    rerender({ keyboardHeight: 336, layoutKey: true });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('does not scroll on a keyboard change once the field is blurred', () => {
    const { result, rerender, scrollTo } = setup({ keyboardHeight: 0 });
    const field = result.current.fieldProps('amount');
    act(() => { field.onLayout(layout(300)); field.onFocus(); field.onBlur(); });
    scrollTo.mockClear();
    rerender({ keyboardHeight: 336 });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does nothing without a ScrollView ref', () => {
    const { result } = renderHook(() => useScrollInputIntoView({}));
    const field = result.current.fieldProps('amount');
    expect(() => act(() => { field.onLayout(layout(300)); field.onFocus(); })).not.toThrow();
  });
});
