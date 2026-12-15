import { act, renderHook } from '@testing-library/react-native';

import { useAutoSave } from './useAutoSave';

const CLEAR_MS = 2500;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('useAutoSave saved indicator', () => {
  it('clears "saved" 2.5 seconds after a save finishes', async () => {
    const { result } = renderHook(() => useAutoSave('a', async () => {}));
    act(() => result.current.change('b'));
    await settle();
    expect(result.current.saved).toBe(true);

    act(() => jest.advanceTimersByTime(CLEAR_MS - 1));
    expect(result.current.saved).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(result.current.saved).toBe(false);
  });

  it('clears it at once on a new edit', async () => {
    let release: () => void = () => {};
    const save = jest.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));
    const { result } = renderHook(() => useAutoSave('a', save));
    act(() => result.current.change('b'));
    await settle();
    expect(result.current.saved).toBe(true);
    act(() => result.current.change('c'));
    expect(result.current.saved).toBe(false);
    act(() => release());
    await settle();
  });

  it('restarts the 2.5 seconds when a second save finishes while the timer runs', async () => {
    const { result } = renderHook(() => useAutoSave('a', async () => {}));
    act(() => result.current.change('b'));
    await settle();
    act(() => jest.advanceTimersByTime(2000));
    act(() => result.current.change('c'));
    await settle();
    expect(result.current.saved).toBe(true);
    act(() => jest.advanceTimersByTime(2000));
    expect(result.current.saved).toBe(true);
    act(() => jest.advanceTimersByTime(500));
    expect(result.current.saved).toBe(false);
  });

  it('does not hide an error and keeps it after the timer would have fired', async () => {
    const save = jest.fn().mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useAutoSave('a', save));
    act(() => result.current.change('b'));
    await settle();
    expect(result.current.error).not.toBeNull();
    act(() => jest.advanceTimersByTime(CLEAR_MS * 2));
    expect(result.current.error).not.toBeNull();
    expect(result.current.saved).toBe(false);
  });

  it('a failed save after a saved one drops the pending clear without hiding the error', async () => {
    const save = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('boom'));
    const { result } = renderHook(() => useAutoSave('a', save));
    act(() => result.current.change('b'));
    await settle();
    act(() => result.current.change('c'));
    await settle();
    expect(result.current.error).not.toBeNull();
    act(() => jest.advanceTimersByTime(CLEAR_MS * 2));
    expect(result.current.error).not.toBeNull();
  });

  it('leaves no timer running after unmount', async () => {
    const { result, unmount } = renderHook(() => useAutoSave('a', async () => {}));
    act(() => result.current.change('b'));
    await settle();
    expect(jest.getTimerCount()).toBe(1);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});
