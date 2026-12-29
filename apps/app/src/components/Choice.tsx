import { Pressable, Text } from 'react-native';

// Chips share their row evenly and stay 44pt tall; the label wraps rather than truncates at large text sizes.
const CHIP = { minHeight: 44, flex: 1 };

/** A selectable chip for a "Track by" / filter / sort row. Put several in a flex-row to share it equally. */
/** `compact` shrinks the label to text-xs for dense filter rows. */
export function Choice({ label, selected, onPress, compact = false }: { label: string; selected: boolean; onPress: () => void; compact?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={CHIP}
      className={`items-center justify-center rounded-full border px-1 ${selected ? 'border-fork-accent-solid bg-fork-accent-solid' : 'border-fork-border bg-fork-panel'}`}
      onPress={onPress}
    >
      <Text className={`text-center ${compact ? 'text-xs' : 'text-sm'} font-semibold ${selected ? 'text-fork-on-solid' : 'text-fork-text'}`}>{label}</Text>
    </Pressable>
  );
}
