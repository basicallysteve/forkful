import { useEffect, useState } from 'react';
import { useColorScheme } from 'nativewind';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { schemeKey, useThemeColors } from '@/theme/ThemeProvider';
import { BITE_OPACITY, BITE_TOKEN, FORK_HALF_LENGTH, FORK_HEAD, FORK_OPACITY, FORK_TILT_DEG, FORK_X, FORK_Y, FRONT_EDGE_Y, HEAP_SCALE, HEAP_TOKEN, KEYS, RIM_Y, STILL_INDEX, SURFACE_Y } from './screenLoadingPath';

type Props = {
  /** What is loading, read out by screen readers: "Loading your pantry". */
  label: string;
  /** How long a load must take before the animation appears, so quick loads don't flash. */
  delayMs?: number;
};

const LOOP_MS = 1500;
const FORK_BOX = { width: 12, height: 48 };
const HALO = 1.5;

type Bite = Animated.AnimatedInterpolation<number> | number;

/**
 * A fork in three-quarter view: a thin handle line that widens through a shoulder into the head, which ends in a narrow
 * comb of three tines with hairline gaps. In light mode the dark fork gets a halo in the page colour so it stands out
 * against the green heap; dark mode (a light fork) needs none. The bite sits on the tip.
 */
function Fork({ color, halo, bite, biteColor }: { color: string; halo: string | null; bite: Bite; biteColor: string }) {
  const { tineCount, tineWidth, tineGap, tineLength, combWidth, shoulderWidth, handleWidth } = FORK_HEAD;
  const left = (FORK_BOX.width - combWidth) / 2;
  const tines = Array.from({ length: tineCount }, (_, i) => ({ left: left + i * (tineWidth + tineGap), width: tineWidth }));
  const tipTop = FORK_BOX.height - tineLength;
  const parts = [
    { left: (FORK_BOX.width - handleWidth) / 2, top: 0, width: handleWidth, height: tipTop - 12, radius: 1.5 },
    { left: (FORK_BOX.width - shoulderWidth) / 2, top: tipTop - 14, width: shoulderWidth, height: 7, radius: 3 },
    { left, top: tipTop - 8, width: combWidth, height: 5, radius: 2.5 },
    ...tines.map((t) => ({ ...t, top: tipTop - 4, height: tineLength + 4, radius: 1.5 })),
  ];
  const draw = (fill: string, grow: number) =>
    parts.map((p, i) => (
      <View key={`${fill}-${i}`} style={{ position: 'absolute', backgroundColor: fill, left: p.left - grow, top: p.top - grow, width: p.width + 2 * grow, height: p.height + 2 * grow, borderRadius: p.radius + grow }} />
    ));
  return (
    <>
      {halo !== null && draw(halo, HALO)}
      {draw(color, 0)}
      <Animated.View testID="loader-bite" style={{ position: 'absolute', top: tipTop - 1, left: -1, width: 14, height: 12, borderRadius: 6, backgroundColor: biteColor, opacity: bite }} />
    </>
  );
}

/** The loading state of a screen: a fork dips into a bowl and scoops. Appears after a short delay; static under Reduce Motion. */
export function ScreenLoading({ label, delayMs = 300 }: Props) {
  const colors = useThemeColors();
  const dark = schemeKey(useColorScheme().colorScheme) === 'dark';
  const [visible, setVisible] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((on) => alive && setReduceMotion(on), () => alive && setReduceMotion(false));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!visible || reduceMotion !== false) return;
    progress.setValue(0);
    const loop = Animated.loop(Animated.timing(progress, { toValue: 1, duration: LOOP_MS, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [visible, reduceMotion, progress]);

  const animated = reduceMotion === false;
  const channel = (values: number[]) => progress.interpolate({ inputRange: KEYS, outputRange: values });
  const still = STILL_INDEX;
  const forkStyle = animated
    ? {
        opacity: channel(FORK_OPACITY),
        transform: [
          { translateX: channel(FORK_X) },
          { translateY: channel(FORK_Y.map((y) => y - FORK_HALF_LENGTH)) },
          { rotate: progress.interpolate({ inputRange: KEYS, outputRange: FORK_TILT_DEG.map((d) => `${d}deg`) }) },
        ],
      }
    : { transform: [{ translateX: FORK_X[still] }, { translateY: FORK_Y[still] - FORK_HALF_LENGTH }, { rotate: `${FORK_TILT_DEG[still]}deg` }] };
  const heapStyle = { transformOrigin: 'bottom', transform: [{ scaleY: animated ? channel(HEAP_SCALE) : HEAP_SCALE[still] }] } as const;
  const food = colors[HEAP_TOKEN];

  return (
    // The box is always laid out (and centered like the load-failure card), so content arriving causes no shift.
    <View testID="screen-loading" className="flex-1 items-center justify-center py-8">
      {visible && (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ width: 96, height: 100, alignItems: 'center' }}>
          {/* Back to front: the heap, the fork (its tines go into the heap), the heap's front edge, the bowl. */}
          <Animated.View style={[{ position: 'absolute', top: SURFACE_Y, left: 24, width: 48, height: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: food }, heapStyle]} />
          <Animated.View testID="loader-fork" style={[{ position: 'absolute', top: 0, left: 42, ...FORK_BOX }, forkStyle]}>
            <Fork color={colors['fork-text']} halo={dark ? null : colors['fork-bg']} biteColor={colors[BITE_TOKEN]} bite={animated ? channel(BITE_OPACITY) : BITE_OPACITY[still]} />
          </Animated.View>
          <View style={{ position: 'absolute', top: FRONT_EDGE_Y, left: 26, width: 44, height: RIM_Y - FRONT_EDGE_Y + 4, borderTopLeftRadius: 8, borderTopRightRadius: 8, backgroundColor: food }} />
          <View style={{ position: 'absolute', top: RIM_Y, left: 10, width: 76, height: 32, borderBottomLeftRadius: 38, borderBottomRightRadius: 38, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colors['fork-neutral-dot'] }} />
        </View>
      )}
    </View>
  );
}
