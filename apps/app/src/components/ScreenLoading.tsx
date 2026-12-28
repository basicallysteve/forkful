import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { useThemeColors } from '@/theme/ThemeProvider';
import { BITE_OPACITY, FORK_HALF_LENGTH, FORK_OPACITY, FORK_TILT_DEG, FORK_X, FORK_Y, HEAP_SCALE, KEYS, STILL_INDEX, SURFACE_Y } from './screenLoadingPath';

type Props = {
  /** What is loading, read out by screen readers: "Loading your pantry". */
  label: string;
  /** How long a load must take before the animation appears, so quick loads don't flash. */
  delayMs?: number;
};

const LOOP_MS = 1500;
const FORK_BOX = { width: 10, height: 48 };

/**
 * A fork in three-quarter view: one thin handle line, and at the tip a short narrow comb of three tines that mostly
 * overlap (a hint of the prongs, never the full trident), with the bite of food sitting on the tip.
 */
function Fork({ color, bite, biteColor }: { color: string; bite: Animated.AnimatedInterpolation<number> | number; biteColor: string }) {
  const bar = { position: 'absolute', backgroundColor: color } as const;
  return (
    <>
      <View style={{ ...bar, top: 0, left: 3.5, width: 3, height: 38, borderRadius: 1.5 }} />
      <View style={{ ...bar, top: 34, left: 1, width: 8, height: 5, borderRadius: 2.5 }} />
      {[{ left: 1, height: 9 }, { left: 3.5, height: 10 }, { left: 6, height: 8 }].map((tine) => (
        <View key={tine.left} style={{ ...bar, top: 38, left: tine.left, width: 3, height: tine.height, borderRadius: 1.5 }} />
      ))}
      <Animated.View testID="loader-bite" style={{ position: 'absolute', top: 37, left: -1, width: 12, height: 11, borderRadius: 6, backgroundColor: biteColor, opacity: bite }} />
    </>
  );
}

/** The loading state of a screen: a fork dips into a bowl and scoops. Appears after a short delay; static under Reduce Motion. */
export function ScreenLoading({ label, delayMs = 300 }: Props) {
  const colors = useThemeColors();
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
  const food = colors['fork-accent-solid'];

  return (
    // The box is always laid out (and centered like the load-failure card), so content arriving causes no shift.
    <View testID="screen-loading" className="flex-1 items-center justify-center py-8">
      {visible && (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ width: 96, height: 100, alignItems: 'center' }}>
          {/* Back to front: the heap, the fork (its tines go into the heap), the heap's front edge, the bowl. */}
          <Animated.View style={[{ position: 'absolute', top: SURFACE_Y, left: 24, width: 48, height: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: food }, heapStyle]} />
          <Animated.View testID="loader-fork" style={[{ position: 'absolute', top: 0, left: 43, ...FORK_BOX }, forkStyle]}>
            <Fork color={colors['fork-text']} biteColor={food} bite={animated ? channel(BITE_OPACITY) : BITE_OPACITY[still]} />
          </Animated.View>
          <View style={{ position: 'absolute', top: 64, left: 28, width: 40, height: 6, backgroundColor: food }} />
          <View style={{ position: 'absolute', top: 66, left: 10, width: 76, height: 32, borderBottomLeftRadius: 38, borderBottomRightRadius: 38, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colors['fork-neutral-dot'] }} />
        </View>
      )}
    </View>
  );
}
