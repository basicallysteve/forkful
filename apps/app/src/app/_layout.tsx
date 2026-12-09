import '../../global.css';

import { Stack } from 'expo-router';

import { initSentry } from '@/lib/sentry';
import { ThemeProvider } from '@/theme/ThemeProvider';

initSentry(process.env.EXPO_PUBLIC_SENTRY_DSN);

export default function RootLayout() {
  return (
    <ThemeProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </ThemeProvider>
  );
}
