import { useColorScheme } from 'nativewind';
import { Image } from 'react-native';

import { schemeKey } from '@/theme/ThemeProvider';

/** Logo edge length in pt. Fixed: an image does not grow with the text size, so it cannot crowd the form. */
export const LOGO_SIZE = 76;

// PNG exports of apps/web/public/forkful-icon-{primary,inverse}.svg at 1x/2x/3x (the app has no SVG library).
const SOURCES = {
  light: require('../assets/forkful-icon-light.png') as number,
  dark: require('../assets/forkful-icon-dark.png') as number,
};

/** Primary icon on light screens, inverse icon on dark ones (as the web ThemedLogo does). */
export const logoSource = (colorScheme: string | null | undefined) => SOURCES[schemeKey(colorScheme)];

/** The Forkful icon for the signed-out screens. Left-aligned by its parent; the caller adds spacing. */
export function ForkfulLogo() {
  const { colorScheme } = useColorScheme();
  return (
    <Image
      accessible
      accessibilityRole="image"
      accessibilityLabel="Forkful logo"
      source={logoSource(colorScheme)}
      style={{ width: LOGO_SIZE, height: LOGO_SIZE }}
    />
  );
}
