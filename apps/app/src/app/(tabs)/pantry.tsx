import { Text, View } from 'react-native';

export default function PantryScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-fork-bg p-6">
      <Text className="text-xl font-bold text-fork-text">Pantry</Text>
      <Text className="mt-2 text-fork-muted">Your pantry is coming soon.</Text>
    </View>
  );
}
