import { useEffect, useState } from 'react';
import { useColorScheme } from 'nativewind';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import { schemeKey } from '@/theme/ThemeProvider';
import { LOGO_SIZE, logoSource } from './ForkfulLogo';

type Props = {
  /** What is loading, read out by screen readers: "Loading your pantry". */
  label: string;
  /** How long a load must take before the animation appears, so quick loads don't flash. */
  delayMs?: number;
};

const LOOP_MS = 1600;
const DIM = 0.3;
/** The glow image's box: the logo sits centred inside, the glow bleeds about 12 pt past it. */
const GLOW_SIZE = 100;
const STEPS = 16;

// PNG glows (green on light screens, warm white on dark) at 1x/2x/3x, drawn behind the logo.
const GLOWS = {
  light: require('../assets/forkful-glow-light.png') as number,
  dark: require('../assets/forkful-glow-dark.png') as number,
};

// One full pulse as keyframes: brightness follows a cosine, dim at both ends so the loop restarts without a pop.
const KEYS = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
const BRIGHTNESS = KEYS.map((p) => (1 - Math.cos(2 * Math.PI * p)) / 2);
const LOGO_OPACITY = BRIGHTNESS.map((b) => DIM + (1 - DIM) * b);
// The glow only shows near full brightness.
const GLOW_OPACITY = BRIGHTNESS.map((b) => b ** 1.5);

/** The loading state of a screen: the Forkful lightbulb dims and shines. Appears after a short delay; steady and bright under Reduce Motion. */
export function ScreenLoading({ label, delayMs = 300 }: Props) {
  const { colorScheme } = useColorScheme();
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
  const logoOpacity = animated ? channel(LOGO_OPACITY) : 1;
  const glowOpacity = animated ? channel(GLOW_OPACITY) : 1;

  return (
    // The box is always laid out (and centered like the load-failure card), so content arriving causes no shift.
    <View testID="screen-loading" className="flex-1 items-center justify-center py-8">
      {visible && (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ width: GLOW_SIZE, height: GLOW_SIZE, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.Image testID="loader-glow" source={GLOWS[schemeKey(colorScheme)]} style={{ position: 'absolute', width: GLOW_SIZE, height: GLOW_SIZE, opacity: glowOpacity }} />
          <Animated.Image testID="loader-bulb" source={logoSource(colorScheme)} style={{ width: LOGO_SIZE, height: LOGO_SIZE, opacity: logoOpacity }} />
        </View>
      )}
    </View>
  );
}
