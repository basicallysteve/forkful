import { Pressable, Text, View } from 'react-native';

import { WheelPicker, type WheelOption } from '@/components/WheelPicker';

type Props = {
  label: string;
  value: string;
  options: readonly WheelOption[];
  onChange: (value: string) => void;
  open: boolean;
  onToggle: () => void;
};

/** A compact field row (label, current value, chevron) that opens its wheel in place; the wheel is mounted only while open. */
export function PickerField({ label, value, options, onChange, open, onToggle }: Props) {
  const current = options.find((o) => o.value === value)?.label ?? value;
  return (
    <View className="mt-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}`}
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        className="min-h-[44px] flex-row items-center justify-between rounded border border-fork-border bg-fork-panel px-3"
      >
        <Text className="text-sm text-fork-muted">{label}</Text>
        <Text className="text-base text-fork-text">{`${current} ${open ? '▴' : '▾'}`}</Text>
      </Pressable>
      {open && <WheelPicker accessibilityLabel={label} value={value} onChange={onChange} options={options} />}
    </View>
  );
}
