import { Text, View } from 'react-native';

export default function SignedOutScreen() {
  return (
    <View className="flex-1 items-center justify-center bg-white p-6">
      <Text accessibilityRole="header" className="text-3xl font-bold">
        EatForkful
      </Text>
      <Text className="mt-2 text-base text-neutral-600">Sign in to see your log and pantry.</Text>
    </View>
  );
}
