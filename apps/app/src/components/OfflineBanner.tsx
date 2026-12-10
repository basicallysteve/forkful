import { Text, View } from 'react-native';

import { useOnline } from '@/lib/online';

export function OfflineBanner() {
  if (useOnline()) return null;
  return (
    <View accessibilityRole="alert" className="border-b border-fork-warning-border bg-fork-warning-bg px-4 py-2">
      <Text className="text-center text-sm font-semibold text-fork-warning-text">You&apos;re offline</Text>
    </View>
  );
}
