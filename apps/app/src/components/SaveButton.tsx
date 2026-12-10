import { Pressable, Text } from 'react-native';

import { useOnline } from '@/lib/online';

type Props = { onPress: () => void; label?: string; disabled?: boolean };

/** The app's Save button: disabled while offline (writes need the network) or when `disabled` is set. */
export function SaveButton({ onPress, label = 'Save', disabled = false }: Props) {
  const online = useOnline();
  const off = disabled || !online;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off }}
      disabled={off}
      onPress={onPress}
      className={`rounded bg-fork-accent-solid px-6 py-3 ${off ? 'opacity-50' : ''}`}
    >
      <Text className="text-center text-base font-semibold text-fork-on-solid">{label}</Text>
    </Pressable>
  );
}
