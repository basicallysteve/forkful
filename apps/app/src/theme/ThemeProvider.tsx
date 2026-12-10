import { useColorScheme, vars } from 'nativewind';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { tokens } from './tokens.generated';

type Mode = keyof typeof tokens;

/** The one place a system colour scheme (possibly undefined) becomes a token set. */
export const schemeKey = (colorScheme: string | null | undefined): Mode => (colorScheme === 'dark' ? 'dark' : 'light');

const toVars = (map: Record<string, string>) =>
  Object.fromEntries(Object.entries(map).map(([name, value]) => [`--${name}`, value]));

/** `--fork-*` CSS variables per mode, e.g. the value of --fork-bg. */
export const themeVars: Record<Mode, Record<string, string>> = {
  light: toVars(tokens.light),
  dark: toVars(tokens.dark),
};

const styles = { light: vars(themeVars.light), dark: vars(themeVars.dark) };

/** Provides the fork-* variables behind `bg-fork-*` / `text-fork-*` classes; follows the system colour scheme. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const { colorScheme } = useColorScheme();
  return (
    <View className="flex-1" style={styles[schemeKey(colorScheme)]}>
      {children}
    </View>
  );
}

/** Resolved token values (e.g. `colors['fork-bg']`) for the current scheme, for props that need a colour string. */
export function useThemeColors(): Record<string, string> {
  const { colorScheme } = useColorScheme();
  return tokens[schemeKey(colorScheme)];
}
