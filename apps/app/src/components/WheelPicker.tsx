import { Host, Picker } from '@expo/ui';

export type WheelOption = { label: string; value: string };

type Props = {
  value: string;
  options: readonly WheelOption[];
  onChange: (value: string) => void;
  accessibilityLabel: string;
  testID?: string;
};

/**
 * The app's single-choice picker: Expo's universal Picker. On iOS it is the inline wheel (always visible);
 * on Android it falls back to the platform dropdown.
 */
export function WheelPicker({ value, options, onChange, accessibilityLabel, testID }: Props) {
  return (
    <Host matchContents={{ vertical: true }} style={{ width: '100%' }}>
      <Picker
        appearance="wheel"
        selectedValue={value}
        onValueChange={onChange}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
      >
        {options.map((o) => (
          <Picker.Item key={o.value} label={o.label} value={o.value} />
        ))}
      </Picker>
    </Host>
  );
}
