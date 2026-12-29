import { Pressable, Text, View } from 'react-native';

type Props = { title: string; onCancel: () => void; titleTestID?: string };

/**
 * A sheet's title row. At accessibility-extra-large text the title shrinks and wraps while Cancel keeps its
 * width, so Cancel is never clipped.
 */
export function SheetHeader({ title, onCancel, titleTestID }: Props) {
  return (
    <View className="flex-row items-center justify-between gap-2 border-b border-fork-border px-4 py-3">
      <Text testID={titleTestID} accessibilityRole="header" style={{ flexShrink: 1 }} className="text-lg font-bold text-fork-text">{title}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} style={{ flexShrink: 0 }} className="min-h-[44px] justify-center px-2">
        <Text className="text-base text-fork-accent-text">Cancel</Text>
      </Pressable>
    </View>
  );
}
