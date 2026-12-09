import { act, renderHook } from '@testing-library/react-native';

import { schemeKey, useThemeColors } from './ThemeProvider';
import { tokens } from './tokens.generated';

let mockScheme: 'light' | 'dark' | undefined = 'light';
const mockListeners = new Set<() => void>();

jest.mock('nativewind', () => {
  const actual = jest.requireActual('nativewind');
  const { useState, useEffect } = jest.requireActual('react');
  return {
    ...actual,
    useColorScheme: () => {
      const [, tick] = useState(0);
      useEffect(() => {
        const rerender = () => tick((n: number) => n + 1);
        mockListeners.add(rerender);
        return () => void mockListeners.delete(rerender);
      }, []);
      return { colorScheme: mockScheme };
    },
  };
});

async function setScheme(next: typeof mockScheme) {
  mockScheme = next;
  await act(async () => mockListeners.forEach((fn) => fn()));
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
    mockScheme = 'light';
    const { result } = await renderHook(() => useThemeColors());
    expect(result.current['fork-bg']).toBe(tokens.light['fork-bg']);
  });

  it('returns the dark tokens for a dark scheme', async () => {
    mockScheme = 'dark';
    const { result } = await renderHook(() => useThemeColors());
    expect(result.current['fork-bg']).toBe(tokens.dark['fork-bg']);
  });

  it('follows a scheme change', async () => {
    mockScheme = 'light';
    const { result } = await renderHook(() => useThemeColors());
    await setScheme('dark');
    expect(result.current['fork-bg']).toBe(tokens.dark['fork-bg']);
    await setScheme('light');
    expect(result.current['fork-bg']).toBe(tokens.light['fork-bg']);
  });
});
