import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

function icon(name: IconName) {
  // Tab bar colours come from the navigator; #657 owns the theme tokens.
  const TabIcon = ({ color, size }: { color: unknown; size: number }) => (
    <Ionicons name={name} size={size} color={typeof color === 'string' ? color : undefined} />
  );
  return TabIcon;
}

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="log" options={{ title: 'Log', tabBarIcon: icon('book-outline') }} />
      <Tabs.Screen name="pantry" options={{ title: 'Pantry', tabBarIcon: icon('basket-outline') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-outline') }} />
    </Tabs>
  );
}
