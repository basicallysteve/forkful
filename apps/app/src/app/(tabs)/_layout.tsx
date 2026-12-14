import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { OfflineBanner } from '@/components/OfflineBanner';
import { useOnline } from '@/lib/online';

import { useThemeColors } from '@/theme/ThemeProvider';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function icon(name: IconName) {
  const TabIcon = ({ color, size }: { color: unknown; size: number }) => (
    <Ionicons name={name} size={size} color={typeof color === 'string' ? color : undefined} />
  );
  return TabIcon;
}

export default function TabsLayout() {
  const colors = useThemeColors();
  const online = useOnline();
  return (
    <View className="flex-1 bg-fork-bg">
      {/* Shell-level banner: every tab shows it; the inset is only needed while it is visible. */}
      {online ? null : (
        <SafeAreaView edges={['top']} className="bg-fork-warning-bg">
          <OfflineBanner />
        </SafeAreaView>
      )}
      <Tabs
        screenOptions={{
          // The banner already covers the status bar; without this the header adds the same inset again.
          ...(online ? {} : { headerStatusBarHeight: 0 }),
          headerStyle: { backgroundColor: colors['fork-panel'] },
          headerTintColor: colors['fork-text'],
          tabBarActiveTintColor: colors['fork-accent-text'],
          tabBarInactiveTintColor: colors['fork-muted'],
          tabBarStyle: { backgroundColor: colors['fork-panel'], borderTopColor: colors['fork-border'] },
        }}
      >
        <Tabs.Screen name="log" options={{ title: 'Log', tabBarIcon: icon('book-outline') }} />
        <Tabs.Screen name="pantry" options={{ title: 'Pantry', tabBarIcon: icon('file-tray-stacked-outline') }} />
        <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
      </Tabs>
    </View>
  );
}
