import '../../global.css';

import { Stack } from 'expo-router';

import { AuthProvider, useAuth } from '@/lib/auth';
import { initSentry } from '@/lib/sentry';

initSentry(process.env.EXPO_PUBLIC_SENTRY_DSN);

function RootStack() {
  const { status } = useAuth();
  if (status === 'loading') return null;
  const signedIn = status === 'signedIn';
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="index" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootStack />
    </AuthProvider>
  );
}
