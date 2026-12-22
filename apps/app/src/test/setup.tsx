// Ionicons loads its font through expo-font and expo-asset, which fail in Jest ("missing from the asset registry")
// and break unrelated renders. Tests render the icon as a plain host element named after the icon.
jest.mock('@expo/vector-icons/Ionicons', () => {
  const { Text } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ name }: { name: string }) => <Text>{name}</Text> };
});

// Expo's universal Picker is a native view (an iOS wheel) that does not render in Jest. Tests render each option
// as a button, selected when it matches `selectedValue`, so a test can pick an option by its label.
type PickerItemProps = { label: string; value: string | number };
jest.mock('@expo/ui', () => {
  const { Children } = jest.requireActual('react');
  const { Pressable, Text, View } = jest.requireActual('react-native');
  const Item = (_props: PickerItemProps) => null;
  const Picker = ({ selectedValue, onValueChange, accessibilityLabel, children, testID }: {
    selectedValue: string | number;
    onValueChange: (v: string | number) => void;
    accessibilityLabel?: string;
    children?: React.ReactNode;
    testID?: string;
  }) => (
    <View accessibilityLabel={accessibilityLabel} testID={testID}>
      {(Children.toArray(children) as { key: string; props: PickerItemProps }[]).map((c) => (
        <Pressable key={c.key} accessibilityRole="button" accessibilityState={{ selected: c.props.value === selectedValue }} onPress={() => onValueChange(c.props.value)}>
          <Text>{c.props.label}</Text>
        </Pressable>
      ))}
    </View>
  );
  Picker.Item = Item;
  return { __esModule: true, Host: ({ children }: { children: React.ReactNode }) => children, Picker };
});

// Screens refetch when their tab regains focus, which needs a navigator. Most tests render a screen alone, so the
// hook is a no-op there; `refetchOnFocus.test.tsx` unmocks it.
jest.mock('@/lib/refetchOnFocus', () => ({ useRefetchOnFocus: () => {} }));

// expo-image-picker pulls in native modules that break other screens' renders in Jest. Screens that open the
// photo library (Profile) never reach it in tests unless a test mocks it itself.
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
