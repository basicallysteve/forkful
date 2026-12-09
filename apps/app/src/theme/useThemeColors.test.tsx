import { act, renderHook } from '@testing-library/react-native';

import { schemeKey, useThemeColors } from './ThemeProvider';
import { tokens } from './tokens.generated';

let scheme: 'light' | 'dark' | undefined = 'light';
const listeners = new Set<() => void>();

jest.mock('nativewind', () => {
  const actual = jest.requireActual('nativewind');
  const { useState, useEffect } = jest.requireActual('react');
  return {
    ...actual,
    useColorScheme: () => {
      const [, tick] = useState(0);
      useEffect(() => {
        const rerender = () => tick((n: number) => n + 1);
        listeners.add(rerender);
        return () => void listeners.delete(rerender);
      }, []);
      return { colorScheme: scheme };
    },
  };
});

function setScheme(next: typeof scheme) {
  scheme = next;
  act(() => listeners.forEach((fn) => fn()));
}

describe('schemeKey', () => {
  it('maps dark to dark and everything else to light', () => {
    expect(schemeKey('dark')).toBe('dark');
    expect(schemeKey('light')).toBe('light');
    expect(schemeKey(undefined)).toBe('light');
  });
});

describe('useThemeColors', () => {
  it('returns the light tokens for a light scheme', async () => {
    scheme = 'light';
    const { result } = await renderHook(() => useThemeColors());
    expect(result.current['fork-bg']).toBe(tokens.light['fork-bg']);
  });

  it('returns the dark tokens for a dark scheme', async () => {
    scheme = 'dark';
    const { result } = await renderHook(() => useThemeColors());
    expect(result.current['fork-bg']).toBe(tokens.dark['fork-bg']);
  });

  it('follows a scheme change', async () => {
    scheme = 'light';
    const { result } = await renderHook(() => useThemeColors());
    setScheme('dark');
    expect(result.current['fork-bg']).toBe(tokens.dark['fork-bg']);
    setScheme('light');
    expect(result.current['fork-bg']).toBe(tokens.light['fork-bg']);
  });
});
