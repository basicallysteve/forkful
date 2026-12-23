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

// Reveal the field itself, by its bottom edge, once the visible height is known (#843 round 5).
describe('useScrollInputIntoView: reveal the field, not its block', () => {
  async function revealSetup(visibleHeight: number, field: { y: number; height: number }, offset = 0) {
    const scrollTo = jest.fn();
    const hook = await renderHook(() => useScrollInputIntoView({}));
    const inner = {};
    (hook.result.current.scrollRef as { current: unknown }).current = { scrollTo, getInnerViewRef: () => inner };
    const props = hook.result.current.fieldProps('amountLeft', { layoutOf: 'prompt' });
    // The field's position within the scroll content, as measureLayout reports it (relative to the inner view).
    const measureLayout = jest.fn((node: unknown, ok: (x: number, y: number, w: number, h: number) => void) => ok(0, field.y, 200, field.height));
    (props as unknown as { ref: (n: unknown) => void }).ref({ measureLayout });
    await act(async () => {
      hook.result.current.scrollViewProps.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: visibleHeight } } } as never);
      if (offset) hook.result.current.scrollViewProps.onScroll({ nativeEvent: { contentOffset: { x: 0, y: offset } } } as never);
    });
    return { props, scrollTo, measureLayout, inner };
  }

  it('aligns the field bottom plus the margin with the bottom of a short visible area', async () => {
    // A 114pt visible area and a prompt block whose field sits at 500 to 548: the block top (400) must not win.
    const { props, scrollTo, measureLayout, inner } = await revealSetup(114, { y: 500, height: 48 });
    await act(async () => { props.onFocus(); });
    expect(measureLayout.mock.calls[0][0]).toBe(inner);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ y: 500 + 48 + 16 - 114, animated: true });
  });

  it('never scrolls past the field top when the field is taller than the visible area', async () => {
    const { props, scrollTo } = await revealSetup(40, { y: 500, height: 48 });
    await act(async () => { props.onFocus(); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 500 - 16, animated: true });
  });

  it('keeps a margin under a field that sits flush against the bottom of the visible area', async () => {
    // Amount field at 140 to 188 in a 190pt area: only 2pt of room, so it moves up to leave 16.
    const { props, scrollTo } = await revealSetup(190, { y: 140, height: 48 });
    await act(async () => { props.onFocus(); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 140 + 48 + 16 - 190, animated: true });
  });

  it('does not scroll when the field is already fully visible with its margin', async () => {
    const { props, scrollTo } = await revealSetup(400, { y: 100, height: 48 });
    await act(async () => { props.onFocus(); });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls back up to a field above the current scroll offset', async () => {
    const { props, scrollTo } = await revealSetup(300, { y: 100, height: 48 }, 250);
    await act(async () => { props.onFocus(); });
    expect(scrollTo).toHaveBeenCalledWith({ y: 100 - 16, animated: true });
  });
});
