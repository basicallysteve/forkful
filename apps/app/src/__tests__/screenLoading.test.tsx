import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, StyleSheet } from 'react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';
import { resetPantryStore } from '@forkful/core/stores/pantry';

import { logoSource } from '@/components/ForkfulLogo';
import { ScreenLoading } from '@/components/ScreenLoading';
import { OnlineProvider } from '@/lib/online';
import DailyLogScreen from '../app/(tabs)/log/[date]';
import PantryScreen from '../app/(tabs)/pantry';

let mockScheme: 'light' | 'dark' = 'light';
jest.mock('nativewind', () => ({
  ...jest.requireActual('nativewind'),
  useColorScheme: () => ({ colorScheme: mockScheme }),
}));
const GLOW = {
  light: require('../assets/forkful-glow-light.png') as number,
  dark: require('../assets/forkful-glow-dark.png') as number,
};

let mockDate = '2026-12-08';
jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ date: mockDate }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }),
  useFocusEffect: jest.fn(),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => jest.fn()), configure: jest.fn() },
}));

const reduceMotion = (on: boolean) => jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);
const flush = () => act(async () => {});
const past = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

beforeEach(() => {
  mockScheme = 'light';
  jest.useFakeTimers();
  reduceMotion(false);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('ScreenLoading', () => {
  it('keeps its centered box but shows nothing before the delay, so a fast load does not flash', async () => {
    await render(<ScreenLoading label="Loading your pantry" />);
    await flush();
    const box = screen.getByTestId('screen-loading');
    expect(box.props.className).toContain('flex-1');
    expect(box.props.className).toContain('items-center');
    expect(box.props.className).toContain('justify-center');
    expect(screen.queryByRole('progressbar')).toBeNull();
    await past(299);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('shows a progressbar named by the label once about 300 ms have passed', async () => {
    await render(<ScreenLoading label="Loading your pantry" />);
    await flush();
    await past(300);
    expect(screen.getByRole('progressbar', { name: 'Loading your pantry' })).toBeTruthy();
    expect(screen.getByTestId('screen-loading')).toBeTruthy();
  });

  it('never shows if it unmounts before the delay', async () => {
    const view = await render(<ScreenLoading label="Loading your pantry" />);
    await view.unmount();
    await past(1000);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it.each(['light', 'dark'] as const)('draws the Forkful logo for the %s scheme over a glow layer', async (scheme) => {
    mockScheme = scheme;
    await render(<ScreenLoading label="Loading your pantry" />);
    await flush();
    await past(300);
    expect(screen.getByTestId('loader-bulb').props.source).toBe(logoSource(scheme));
    expect(screen.getByTestId('loader-glow').props.source).toBe(GLOW[scheme]);
    expect(GLOW.light).not.toBe(GLOW.dark);
  });

  it('pulses the logo between about 30% and full opacity over 1.6 s, glowing only near full brightness', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    const interpolate = jest.spyOn(Animated.Value.prototype, 'interpolate');
    await render(<ScreenLoading label="Loading your pantry" />);
    await flush();
    await past(300);
    expect(timing).toHaveBeenCalled();
    const [progress, config] = timing.mock.calls[0] as [Animated.Value, Animated.TimingAnimationConfig];
    expect(config.duration).toBe(1600);
    expect(config.useNativeDriver).toBe(true);
    // Native-driven opacity is not re-rendered into props, so read the interpolations the component built.
    const values = interpolate.mock.results.map((r) => r.value as { __getValue(): number });
    const ranges = interpolate.mock.calls.map(([config]) => config.outputRange as number[]);
    const of = (min: number) => values[ranges.findIndex((range) => Math.min(...range) === min)];
    const at = (testID: string, p: number) => {
      progress.setValue(p);
      return of(testID === 'loader-bulb' ? 0.3 : 0).__getValue();
    };
    // Dim at both ends of the loop (no pop on restart), brightest in the middle, smooth in between.
    expect(at('loader-bulb', 0)).toBeCloseTo(0.3, 2);
    expect(at('loader-bulb', 1)).toBeCloseTo(0.3, 2);
    expect(at('loader-bulb', 0.5)).toBeCloseTo(1, 2);
    expect(at('loader-bulb', 0.25)).toBeGreaterThan(0.3);
    expect(at('loader-bulb', 0.25)).toBeLessThan(1);
    expect(at('loader-bulb', 0.25)).toBeCloseTo(at('loader-bulb', 0.75), 2);
    // The glow is off when dim, full at full brightness, and lags the logo (only glows near the top).
    expect(at('loader-glow', 0)).toBeCloseTo(0, 2);
    expect(at('loader-glow', 0.5)).toBeCloseTo(1, 2);
    expect(at('loader-glow', 0.25)).toBeLessThan(at('loader-bulb', 0.25) - 0.1);
  });

  it('loops the animation, and stops it on unmount', async () => {
    const stop = jest.fn();
    const start = jest.fn();
    const loop = jest.spyOn(Animated, 'loop').mockReturnValue({ start, stop, reset: jest.fn() } as unknown as Animated.CompositeAnimation);
    const view = await render(<ScreenLoading label="Loading your pantry" />);
    await flush();
    await past(300);
    expect(loop).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalled();
    await view.unmount();
    expect(stop).toHaveBeenCalled();
  });

  it('with Reduce Motion on, shows the logo steady at full brightness with its glow, and starts no animation', async () => {
    reduceMotion(true);
    const loop = jest.spyOn(Animated, 'loop');
    const timing = jest.spyOn(Animated, 'timing');
    await render(<ScreenLoading label="Loading your pantry" />);
    await flush();
    await past(300);
    expect(screen.getByRole('progressbar', { name: 'Loading your pantry' })).toBeTruthy();
    expect(loop).not.toHaveBeenCalled();
    expect(timing).not.toHaveBeenCalled();
    expect(StyleSheet.flatten(screen.getByTestId('loader-bulb').props.style).opacity).toBe(1);
    expect(StyleSheet.flatten(screen.getByTestId('loader-glow').props.style).opacity).toBe(1);
  });
});

describe('screens that use useScreenLoad show it instead of the loading text', () => {
  beforeEach(() => {
    resetApiClient();
    resetFoodLogStore();
    resetPantryStore();
    mockDate = '2026-12-08';
    globalThis.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch;
  });

  it('Pantry', async () => {
    await render(<OnlineProvider><PantryScreen /></OnlineProvider>);
    await flush();
    expect(screen.getByTestId('screen-loading')).toBeTruthy();
    await past(300);
    expect(screen.getByRole('progressbar', { name: 'Loading your pantry' })).toBeTruthy();
    expect(screen.queryByText(/Loading your pantry/)).toBeNull();
  });

  it("Log (today's)", async () => {
    mockDate = new Date().toISOString().slice(0, 10);
    await render(<DailyLogScreen />);
    await flush();
    await past(300);
    expect(screen.getByRole('progressbar', { name: /^Loading (today’s|this day’s) log$/ })).toBeTruthy();
    expect(screen.getByTestId('screen-loading')).toBeTruthy();
  });

  it('Log (another day)', async () => {
    mockDate = '2020-01-02';
    await render(<DailyLogScreen />);
    await flush();
    await past(300);
    expect(screen.getByRole('progressbar', { name: 'Loading this day’s log' })).toBeTruthy();
  });
});
