import '../../global.css';

import { Stack } from 'expo-router';

import { initSentry } from '@/lib/sentry';

initSentry(process.env.EXPO_PUBLIC_SENTRY_DSN);

export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
