import { Text, View } from 'react-native';

export default function SignedOutScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-fork-bg p-6">
      <Text accessibilityRole="header" className="text-3xl font-bold text-fork-text">
        EatForkful
      </Text>
      <Text className="mt-2 text-base text-fork-muted">Sign in to see your log and pantry.</Text>
    </View>
  );
}
