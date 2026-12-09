import { Pressable, Text, View } from 'react-native';

import { useAuth } from '@/lib/auth';

export default function ProfileScreen() {
  const { signOut } = useAuth();
  return (
    <View className="flex-1 items-center justify-center p-6">
      <Text className="text-xl font-bold">Profile</Text>
      <Pressable accessibilityRole="button" className="mt-6 rounded border px-6 py-3" onPress={signOut}>
        <Text className="text-base font-semibold">Sign out</Text>
      </Pressable>
    </View>
  );
}
