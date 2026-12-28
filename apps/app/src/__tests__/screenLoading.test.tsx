import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import { resetApiClient } from '@forkful/core/lib/api/client';
import { resetFoodLogStore } from '@forkful/core/stores/foodLog';
import { resetPantryStore } from '@forkful/core/stores/pantry';

import { ScreenLoading } from '@/components/ScreenLoading';
import { OnlineProvider } from '@/lib/online';
import DailyLogScreen from '../app/(tabs)/log/[date]';
import PantryScreen from '../app/(tabs)/pantry';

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

  it('with Reduce Motion on, renders a static frame (no animation) that is still a labelled progressbar', async () => {
    reduceMotion(true);
    const loop = jest.spyOn(Animated, 'loop');
    const timing = jest.spyOn(Animated, 'timing');
    await render(<ScreenLoading label="Loading your pantry" />);
    await flush();
    await past(300);
    expect(screen.getByRole('progressbar', { name: 'Loading your pantry' })).toBeTruthy();
    expect(loop).not.toHaveBeenCalled();
    expect(timing).not.toHaveBeenCalled();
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
