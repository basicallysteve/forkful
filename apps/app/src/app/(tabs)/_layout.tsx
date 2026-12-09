import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';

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
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors['fork-panel'] },
        headerTintColor: colors['fork-text'],
        tabBarActiveTintColor: colors['fork-accent-text'],
        tabBarInactiveTintColor: colors['fork-muted'],
        tabBarStyle: { backgroundColor: colors['fork-panel'], borderTopColor: colors['fork-border'] },
      }}
    >
      <Tabs.Screen name="log" options={{ title: 'Log', tabBarIcon: icon('book-outline') }} />
      <Tabs.Screen name="pantry" options={{ title: 'Pantry', tabBarIcon: icon('basket-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
    </Tabs>
  );
}
