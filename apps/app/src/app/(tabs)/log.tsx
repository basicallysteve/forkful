import { Text, View } from 'react-native';

export default function LogScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-fork-bg p-6">
      <Text className="text-xl font-bold text-fork-text">Log</Text>
      <Text className="mt-2 text-fork-muted">Your food log is coming soon.</Text>
    </View>
  );
}
