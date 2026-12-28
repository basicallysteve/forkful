import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { useThemeColors } from '@/theme/ThemeProvider';

type Props = {
  /** What is loading, read out by screen readers: "Loading your pantry". */
  label: string;
  /** How long a load must take before the animation appears, so quick loads don't flash. */
  delayMs?: number;
};

const LOOP_MS = 1500;
/** Fork pose over one loop: in from the left, down into the bowl (tines hide behind it), scoop, up and out. */
const KEYS = [0, 0.3, 0.5, 0.62, 0.8, 1];
const FORK_X = [-34, -4, -4, -4, -4, -34];
const FORK_Y = [-22, -14, 12, 12, -14, -22];
const FORK_TILT = ['-35deg', '-20deg', '-8deg', '-8deg', '-20deg', '-35deg'];
/** The scooped bite shows on the tines while the fork is lifting. */
const BITE_OPACITY = [0, 0, 0, 1, 1, 0];
/** The pose a still frame (Reduce Motion) shows: fork over the bowl with a bite on it. */
const STILL = { x: -4, y: -14, tilt: '-20deg' };

/** A fork drawn from rounded Views, tines down (16 x 48), with a bite of food that fades in on the tines. */
function Fork({ color, bite, biteColor }: { color: string; bite: Animated.AnimatedInterpolation<number> | number; biteColor: string }) {
  const bar = { position: 'absolute', borderRadius: 2, backgroundColor: color } as const;
  return (
    <>
      <View style={{ ...bar, top: 0, left: 6, width: 4, height: 34 }} />
      <View style={{ ...bar, top: 30, left: 0, width: 16, height: 5 }} />
      {[0, 6, 12].map((left) => (
        <View key={left} style={{ ...bar, top: 34, left, width: 4, height: 14 }} />
      ))}
      <Animated.View style={{ position: 'absolute', top: 40, left: 1, width: 14, height: 8, borderRadius: 4, backgroundColor: biteColor, opacity: bite }} />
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
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled()).then((on) => alive && setReduceMotion(Boolean(on)), () => alive && setReduceMotion(false));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => setReduceMotion(Boolean(on)));
    return () => {
      alive = false;
      sub?.remove();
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
  const map = <T extends number | string>(output: T[]) => progress.interpolate({ inputRange: KEYS, outputRange: output as number[] });
  const forkStyle = animated
    ? { transform: [{ translateX: map(FORK_X) }, { translateY: map(FORK_Y) }, { rotate: map(FORK_TILT) as unknown as string }] }
    : { transform: [{ translateX: STILL.x }, { translateY: STILL.y }, { rotate: STILL.tilt }] };

  return (
    // The box is always laid out (and centered like the load-failure card), so content arriving causes no shift.
    <View testID="screen-loading" className="flex-1 items-center justify-center py-8">
      {visible && (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ width: 96, height: 88, alignItems: 'center' }}>
          <Animated.View style={[{ position: 'absolute', top: 6, left: 40, width: 16, height: 48 }, forkStyle]}>
            <Fork color={colors['fork-text']} biteColor={colors['fork-accent-solid']} bite={animated ? map(BITE_OPACITY) : 1} />
          </Animated.View>
          {/* The bowl and its heap of food sit in front of the fork, so the tines vanish behind them as it dips. */}
          <View style={{ position: 'absolute', top: 40, left: 26, width: 44, height: 16, borderTopLeftRadius: 22, borderTopRightRadius: 22, backgroundColor: colors['fork-accent-solid'] }} />
          <View style={{ position: 'absolute', top: 54, left: 14, width: 68, height: 30, borderBottomLeftRadius: 34, borderBottomRightRadius: 34, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: colors['fork-panel-strong'], borderWidth: 2, borderColor: colors['fork-border'] }} />
        </View>
      )}
    </View>
  );
}
