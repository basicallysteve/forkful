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
    const { result } = await renderHook(() => useAutoSave<string>('a', async () => {}));
    await act(async () => { result.current.change('b'); });
    await settle();
    expect(result.current.saved).toBe(true);

    await act(async () => { jest.advanceTimersByTime(CLEAR_MS - 1); });
    expect(result.current.saved).toBe(true);
    await act(async () => { jest.advanceTimersByTime(1); });
    expect(result.current.saved).toBe(false);
  });

  it('clears it at once on a new edit', async () => {
    let release: () => void = () => {};
    const save = jest.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));
    const { result } = await renderHook(() => useAutoSave<string>('a', save));
    await act(async () => { result.current.change('b'); });
    await settle();
    expect(result.current.saved).toBe(true);
    await act(async () => { result.current.change('c'); });
    expect(result.current.saved).toBe(false);
    await act(async () => { release(); });
    await settle();
  });

  it('restarts the 2.5 seconds when a second save finishes while the timer runs', async () => {
    const { result } = await renderHook(() => useAutoSave<string>('a', async () => {}));
    await act(async () => { result.current.change('b'); });
    await settle();
    await act(async () => { jest.advanceTimersByTime(2000); });
    await act(async () => { result.current.change('c'); });
    await settle();
    expect(result.current.saved).toBe(true);
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(result.current.saved).toBe(true);
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(result.current.saved).toBe(false);
  });

  it('does not hide an error and keeps it after the timer would have fired', async () => {
    const save = jest.fn().mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => useAutoSave<string>('a', save));
    await act(async () => { result.current.change('b'); });
    await settle();
    expect(result.current.error).not.toBeNull();
    await act(async () => { jest.advanceTimersByTime(CLEAR_MS * 2); });
    expect(result.current.error).not.toBeNull();
    expect(result.current.saved).toBe(false);
  });

  it('a failed save after a saved one drops the pending clear without hiding the error', async () => {
    const save = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('boom'));
    const { result } = await renderHook(() => useAutoSave<string>('a', save));
    await act(async () => { result.current.change('b'); });
    await settle();
    await act(async () => { result.current.change('c'); });
    await settle();
    expect(result.current.error).not.toBeNull();
    await act(async () => { jest.advanceTimersByTime(CLEAR_MS * 2); });
    expect(result.current.error).not.toBeNull();
  });

  it('cancels the pending clear timer on unmount', async () => {
    const setSpy = jest.spyOn(global, 'setTimeout');
    const clearSpy = jest.spyOn(global, 'clearTimeout');
    const { result, unmount } = await renderHook(() => useAutoSave<string>('a', async () => {}));
    await act(async () => { result.current.change('b'); });
    await settle();
    const call = setSpy.mock.calls.findIndex(([, ms]) => ms === CLEAR_MS);
    expect(call).toBeGreaterThanOrEqual(0);
    const timerId = setSpy.mock.results[call].value;
    await act(async () => { unmount(); });
    expect(clearSpy).toHaveBeenCalledWith(timerId);
    setSpy.mockRestore();
    clearSpy.mockRestore();
  });

  it('starts no timer when a save resolves after unmount', async () => {
    let release: () => void = () => {};
    const save = jest.fn(() => new Promise<void>((r) => { release = r; }));
    const setSpy = jest.spyOn(global, 'setTimeout');
    const { result, unmount } = await renderHook(() => useAutoSave<string>('a', save));
    await act(async () => { result.current.change('b'); });
    await act(async () => { unmount(); });
    setSpy.mockClear();
    await act(async () => { release(); });
    await settle();
    expect(setSpy.mock.calls.some(([, ms]) => ms === CLEAR_MS)).toBe(false);
    setSpy.mockRestore();
  });
});
