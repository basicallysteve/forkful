import { act, renderHook } from '@testing-library/react-native';

import { useScrollInputIntoView } from './useScrollInputIntoView';

const layout = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 300, height: 48 } } }) as never;

async function setup(initial: { keyboardHeight?: number; layoutKey?: unknown } = {}) {
  const scrollTo = jest.fn();
  const hook = await renderHook((props: { keyboardHeight?: number; layoutKey?: unknown }) => useScrollInputIntoView(props), { initialProps: initial });
  (hook.result.current.scrollRef as { current: unknown }).current = { scrollTo };
  return { ...hook, scrollTo };
}

describe('useScrollInputIntoView', () => {
  it('scrolls to a focused field minus the margin', async () => {
    const { result, scrollTo } = await setup();
    const field = result.current.fieldProps('amount');
    await act(async () => { field.onLayout(layout(200)); field.onFocus(); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 184, animated: true });
  });

  it('never scrolls above the top', async () => {
    const { result, scrollTo } = await setup();
    const field = result.current.fieldProps('amount');
    await act(async () => { field.onLayout(layout(5)); field.onFocus(); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });

  it('keeps each field on its own position', async () => {
    const { result, scrollTo } = await setup();
    const a = result.current.fieldProps('a');
    const b = result.current.fieldProps('b');
    await act(async () => { a.onLayout(layout(100)); b.onLayout(layout(400)); b.onFocus(); });
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 384, animated: true });
  });

  it('scrolls again when the keyboard height or layout key changes while a field is focused', async () => {
    const { result, rerender, scrollTo } = await setup({ keyboardHeight: 0, layoutKey: false });
    const field = result.current.fieldProps('amount');
    await act(async () => { field.onLayout(layout(300)); field.onFocus(); });
    scrollTo.mockClear();
    await rerender({ keyboardHeight: 336, layoutKey: false });
    expect(scrollTo).toHaveBeenCalledWith({ y: 284, animated: true });
    scrollTo.mockClear();
    await rerender({ keyboardHeight: 336, layoutKey: true });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('does not scroll on a keyboard change once the field is blurred', async () => {
    const { result, rerender, scrollTo } = await setup({ keyboardHeight: 0 });
    const field = result.current.fieldProps('amount');
    await act(async () => { field.onLayout(layout(300)); field.onFocus(); field.onBlur(); });
    scrollTo.mockClear();
    await rerender({ keyboardHeight: 336 });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('does nothing without a ScrollView ref', async () => {
    const { result } = await renderHook(() => useScrollInputIntoView({}));
    const field = result.current.fieldProps('amount');
    await act(async () => { field.onLayout(layout(300)); field.onFocus(); });
  });
});
