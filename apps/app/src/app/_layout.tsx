import '../../global.css';

import { Stack } from 'expo-router';

import { AuthProvider, useAuth } from '@/lib/auth';
import { configureDevReachability, OnlineProvider } from '@/lib/online';
import { initSentry } from '@/lib/sentry';
import { ThemeProvider } from '@/theme/ThemeProvider';

initSentry(process.env.EXPO_PUBLIC_SENTRY_DSN);
configureDevReachability();

export function RootStack() {
  const { status, passwordResetRequired } = useAuth();
  if (status === 'loading') return null;
  const signedIn = status === 'signedIn';
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="index" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !passwordResetRequired}>
        <Stack.Screen name="(tabs)" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && passwordResetRequired}>
        <Stack.Screen name="reset-password" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <OnlineProvider>
        <AuthProvider>
          <RootStack />
        </AuthProvider>
      </OnlineProvider>
    </ThemeProvider>
  );
}
