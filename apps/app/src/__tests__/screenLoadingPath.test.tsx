import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { ScreenLoading } from '@/components/ScreenLoading';
import {
  BITE_OPACITY, FORK_HALF_LENGTH, FORK_OPACITY, FORK_TILT_DEG, FORK_X, FORK_Y, HEAP_HALF_WIDTH, HEAP_SCALE, KEYS, STILL_INDEX, SURFACE_Y,
} from '@/components/screenLoadingPath';

const rad = (deg: number) => (deg * Math.PI) / 180;
/** Where the tine tips are: the fork's centre plus its half length along its (rotated) axis. Tilt 0 points the tines straight down. */
const tip = (i: number) => ({
  x: FORK_X[i] - Math.sin(rad(FORK_TILT_DEG[i])) * FORK_HALF_LENGTH,
  y: FORK_Y[i] + Math.cos(rad(FORK_TILT_DEG[i])) * FORK_HALF_LENGTH,
});
const visible = KEYS.map((_, i) => i).filter((i) => FORK_OPACITY[i] === 1);
const lowest = visible.reduce((best, i) => (FORK_Y[i] > FORK_Y[best] ? i : best), visible[0]);

describe('the scoop path', () => {
  it('samples every channel at the same keys, from 0 to 1, with enough keys for a smooth curve', () => {
    expect(KEYS[0]).toBe(0);
    expect(KEYS[KEYS.length - 1]).toBe(1);
    expect(KEYS.length).toBeGreaterThanOrEqual(10);
    for (const channel of [FORK_X, FORK_Y, FORK_TILT_DEG, FORK_OPACITY, BITE_OPACITY, HEAP_SCALE]) expect(channel).toHaveLength(KEYS.length);
    KEYS.slice(1).forEach((k, i) => expect(k).toBeGreaterThan(KEYS[i]));
  });

  it('is a parabola: enters upper left, dips to one lowest point, leaves upper right', () => {
    const xs = visible.map((i) => FORK_X[i]);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(FORK_X[visible[0]]).toBeLessThan(FORK_X[lowest]);
    expect(FORK_X[visible[visible.length - 1]]).toBeGreaterThan(FORK_X[lowest]);
    const ys = visible.map((i) => FORK_Y[i]);
    const at = visible.indexOf(lowest);
    ys.slice(0, at + 1).forEach((y, i, a) => i > 0 && expect(y).toBeGreaterThan(a[i - 1]));
    ys.slice(at).forEach((y, i, a) => i > 0 && expect(y).toBeLessThan(a[i - 1]));
    // Symmetric about the vertex: the same height a step either side.
    expect(FORK_Y[visible[at - 1]]).toBeCloseTo(FORK_Y[visible[at + 1]], 0);
  });

  it('puts the tines inside the food at the lowest point, below its surface and over the heap', () => {
    expect(tip(lowest).y).toBeGreaterThan(SURFACE_Y + 6);
    expect(Math.abs(tip(lowest).x)).toBeLessThan(HEAP_HALF_WIDTH);
    // ... and starts and ends clear of it.
    expect(tip(visible[0]).y).toBeLessThan(SURFACE_Y);
    expect(tip(visible[visible.length - 1]).y).toBeLessThan(SURFACE_Y);
  });

  it('tilts along the path: forward as it dives, further up as it scoops out', () => {
    const tilts = visible.map((i) => FORK_TILT_DEG[i]);
    tilts.slice(1).forEach((t, i) => expect(t).toBeLessThanOrEqual(tilts[i]));
    expect(tilts[0]).toBeLessThan(0);
    expect(tilts[0]).toBeGreaterThan(-60);
    expect(FORK_TILT_DEG[lowest]).toBeLessThan(-60);
    expect(tilts[tilts.length - 1]).toBeLessThan(FORK_TILT_DEG[lowest]);
    // The tines lead the motion: tilt matches the path tangent (until the clamp that keeps the fork from flipping).
    for (const i of visible.slice(1, -1)) {
      const dx = FORK_X[i + 1] - FORK_X[i - 1];
      const dy = FORK_Y[i + 1] - FORK_Y[i - 1];
      const tangent = Math.max((Math.atan2(-dx, dy) * 180) / Math.PI, -115);
      expect(Math.abs(FORK_TILT_DEG[i] - tangent)).toBeLessThan(15);
    }
  });

  it('fades the fork in and out at the ends so the reset is not seen', () => {
    expect(FORK_OPACITY[0]).toBe(0);
    expect(FORK_OPACITY[KEYS.length - 1]).toBe(0);
    expect(visible.length).toBeGreaterThanOrEqual(8);
  });

  it('shows the bite on the tines for the whole exit, and not before the dip', () => {
    visible.forEach((i, n) => {
      if (i <= lowest) expect(BITE_OPACITY[i]).toBe(0);
      else if (n < visible.length) expect(BITE_OPACITY[i]).toBe(1);
    });
  });

  it('shrinks the heap while the bite is out, and restores it once the fork has left', () => {
    expect(HEAP_SCALE[0]).toBe(1);
    expect(HEAP_SCALE[KEYS.length - 1]).toBe(1);
    expect(Math.min(...HEAP_SCALE)).toBeLessThan(0.95);
    expect(HEAP_SCALE[lowest]).toBe(1);
    expect(HEAP_SCALE[visible[visible.length - 1]]).toBeLessThan(1);
  });

  it('has a still frame mid-scoop: after the dip, with the bite on', () => {
    expect(STILL_INDEX).toBeGreaterThan(lowest);
    expect(FORK_OPACITY[STILL_INDEX]).toBe(1);
    expect(BITE_OPACITY[STILL_INDEX]).toBe(1);
  });
});

describe('ScreenLoading under Reduce Motion', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('draws the fork mid-scoop with the bite on its tines', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await render(<ScreenLoading label="Loading your pantry" />);
    await act(async () => { jest.advanceTimersByTime(300); });
    expect(screen.getByRole('progressbar', { name: 'Loading your pantry' })).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByTestId('loader-bite').props.style).opacity).toBe(1);
    expect(screen.getByTestId('loader-fork')).toBeTruthy();
  });
});
