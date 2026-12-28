import { act, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { ScreenLoading } from '@/components/ScreenLoading';
import { tokens } from '@/theme/tokens.generated';
import {
  BITE_OPACITY, BITE_TOKEN, FORK_HALF_LENGTH, FORK_HEAD, FRONT_EDGE_Y, HEAP_TOKEN, RIM_Y, FORK_OPACITY, FORK_TILT_DEG, FORK_X, FORK_Y, HEAP_HALF_WIDTH, HEAP_SCALE, KEYS, STILL_INDEX, SURFACE_Y,
} from '@/components/screenLoadingPath';

const rad = (deg: number) => (deg * Math.PI) / 180;
/** Where the tine tips are: the fork's centre plus its half length along its (rotated) axis. Tilt 0 points the tines straight down. */
const tip = (i: number) => ({
  x: FORK_X[i] - Math.sin(rad(FORK_TILT_DEG[i])) * FORK_HALF_LENGTH,
  y: FORK_Y[i] + Math.cos(rad(FORK_TILT_DEG[i])) * FORK_HALF_LENGTH,
});
const visible = KEYS.map((_, i) => i).filter((i) => FORK_OPACITY[i] === 1);
/** The fork's axis, handle to tip, in degrees below horizontal (90 = tip straight down, negative = tip up-right). */
const axis = (i: number) => FORK_TILT_DEG[i] + 90;
const lowest = visible.reduce((best, i) => (tip(i).y > tip(best).y ? i : best), visible[0]);
const exit = visible.filter((i) => i > lowest);

describe('the scoop path', () => {
  it('samples every channel at the same keys, from 0 to 1, with enough keys for a smooth curve', () => {
    expect(KEYS[0]).toBe(0);
    expect(KEYS[KEYS.length - 1]).toBe(1);
    expect(KEYS.length).toBeGreaterThanOrEqual(10);
    for (const channel of [FORK_X, FORK_Y, FORK_TILT_DEG, FORK_OPACITY, BITE_OPACITY, HEAP_SCALE]) expect(channel).toHaveLength(KEYS.length);
    KEYS.slice(1).forEach((k, i) => expect(k).toBeGreaterThan(KEYS[i]));
  });

  it('moves the tip on a parabola: in from the upper left, one lowest point near t=0.45, out to the upper right', () => {
    const xs = visible.map((i) => tip(i).x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(tip(visible[0]).x).toBeLessThan(tip(lowest).x);
    expect(tip(visible[visible.length - 1]).x).toBeGreaterThan(tip(lowest).x);
    const at = visible.indexOf(lowest);
    visible.slice(0, at + 1).forEach((i, n, a) => n > 0 && expect(tip(i).y).toBeGreaterThan(tip(a[n - 1]).y));
    visible.slice(at).forEach((i, n, a) => n > 0 && expect(tip(i).y).toBeLessThan(tip(a[n - 1]).y));
    expect(KEYS[lowest]).toBeGreaterThan(0.4);
    expect(KEYS[lowest]).toBeLessThan(0.5);
  });

  it('buries the tines about 15 dp below the food surface, over the heap, and starts and ends clear of it', () => {
    expect(tip(lowest).y).toBeGreaterThanOrEqual(SURFACE_Y + 14);
    expect(Math.abs(tip(lowest).x)).toBeLessThan(HEAP_HALF_WIDTH);
    expect(tip(visible[0]).y).toBeLessThan(SURFACE_Y);
    expect(tip(visible[visible.length - 1]).y).toBeLessThan(SURFACE_Y);
  });

  it('keeps the fork steep at the dip (about 70 degrees below horizontal) rather than laid across the heap', () => {
    expect(axis(visible[0])).toBeGreaterThan(35);
    expect(axis(visible[0])).toBeLessThan(45);
    expect(axis(lowest)).toBeGreaterThan(65);
    expect(axis(lowest)).toBeLessThan(75);
    visible.filter((i) => i <= lowest).forEach((i, n, a) => n > 0 && expect(axis(i)).toBeGreaterThanOrEqual(axis(a[n - 1])));
  });

  it('swings the tip up and out as it scoops, ending about 35 degrees above horizontal', () => {
    exit.forEach((i, n) => expect(axis(i)).toBeLessThan(n === 0 ? axis(lowest) : axis(exit[n - 1])));
    expect(axis(exit[exit.length - 1])).toBeLessThan(-30);
    expect(axis(exit[exit.length - 1])).toBeGreaterThan(-40);
  });

  it('fades the fork in and out at the ends so the reset is not seen', () => {
    expect(FORK_OPACITY[0]).toBe(0);
    expect(FORK_OPACITY[KEYS.length - 1]).toBe(0);
    expect(visible.length).toBeGreaterThanOrEqual(8);
  });

  it('picks the bite up gradually, then keeps it on the tip until the fork has left', () => {
    visible.filter((i) => i <= lowest).forEach((i) => expect(BITE_OPACITY[i]).toBe(0));
    expect(BITE_OPACITY[exit[0]]).toBeGreaterThan(0);
    expect(BITE_OPACITY[exit[0]]).toBeLessThan(1);
    expect(BITE_OPACITY[exit[exit.length - 1]]).toBe(1);
    exit.forEach((i, n) => n > 0 && expect(BITE_OPACITY[i]).toBeGreaterThanOrEqual(BITE_OPACITY[exit[n - 1]]));
  });

  it('thins the heap when the bite leaves and eases it back to full over the end of the loop, not in a snap', () => {
    expect(HEAP_SCALE[0]).toBe(1);
    expect(HEAP_SCALE[lowest]).toBe(1);
    expect(Math.min(...HEAP_SCALE)).toBeLessThan(0.95);
    expect(HEAP_SCALE[KEYS.length - 1]).toBe(1);
    const lastVisible = visible[visible.length - 1];
    const after = HEAP_SCALE.slice(lastVisible + 1, KEYS.length - 1);
    expect(after.length).toBeGreaterThanOrEqual(1);
    after.forEach((v) => {
      expect(v).toBeGreaterThan(HEAP_SCALE[lastVisible]);
      expect(v).toBeLessThan(1);
    });
  });

  it('has a still frame mid-scoop: after the dip, with the bite fully on', () => {
    expect(STILL_INDEX).toBeGreaterThan(lowest);
    expect(FORK_OPACITY[STILL_INDEX]).toBe(1);
    expect(BITE_OPACITY[STILL_INDEX]).toBe(1);
  });
});

describe('the fork head and the food', () => {
  it('draws three tines separated by a hairline gap, 12 to 14 dp long, in a comb 10 to 12 dp wide', () => {
    expect(FORK_HEAD.tineCount).toBe(3);
    expect(FORK_HEAD.tineGap).toBeGreaterThan(0);
    expect(FORK_HEAD.tineGap).toBeLessThanOrEqual(1.5);
    expect(FORK_HEAD.tineLength).toBeGreaterThanOrEqual(12);
    expect(FORK_HEAD.tineLength).toBeLessThanOrEqual(14);
    expect(FORK_HEAD.combWidth).toBe(FORK_HEAD.tineCount * FORK_HEAD.tineWidth + (FORK_HEAD.tineCount - 1) * FORK_HEAD.tineGap);
    expect(FORK_HEAD.combWidth).toBeGreaterThanOrEqual(10);
    expect(FORK_HEAD.combWidth).toBeLessThanOrEqual(12);
  });

  it('widens from the handle into the comb through a shoulder: handle < shoulder < comb', () => {
    expect(FORK_HEAD.handleWidth).toBeLessThan(FORK_HEAD.shoulderWidth);
    expect(FORK_HEAD.shoulderWidth).toBeLessThan(FORK_HEAD.combWidth);
  });

  it('colours the bite differently from the heap, in light and dark', () => {
    expect(BITE_TOKEN).not.toBe(HEAP_TOKEN);
    for (const mode of ['light', 'dark'] as const) {
      expect(tokens[mode][BITE_TOKEN]).toBeTruthy();
      expect(tokens[mode][BITE_TOKEN]).not.toBe(tokens[mode][HEAP_TOKEN]);
    }
  });

  it("buries the tip in the heap: the heap's front edge, a few dp above the rim, hides it", () => {
    expect(RIM_Y - FRONT_EDGE_Y).toBeGreaterThanOrEqual(3);
    expect(FRONT_EDGE_Y).toBeGreaterThan(SURFACE_Y);
    expect(tip(lowest).y).toBeGreaterThan(FRONT_EDGE_Y);
    // The tines still show above the edge: their base is higher than it is.
    const base = tip(lowest).y - FORK_HEAD.tineLength * Math.sin(rad(axis(lowest)));
    expect(base).toBeLessThan(FRONT_EDGE_Y - 3);
  });

  it('keeps the pause with the heap at rest and no fork short: entry soon after the previous exit', () => {
    const rest = KEYS[visible[0]] + (1 - KEYS[visible[visible.length - 1]]);
    expect(rest).toBeLessThanOrEqual(0.1);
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
