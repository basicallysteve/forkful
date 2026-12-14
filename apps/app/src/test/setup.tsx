// Ionicons loads its font through expo-font and expo-asset, which fail in Jest ("missing from the asset registry")
// and break unrelated renders. Tests render the icon as a plain host element named after the icon.
jest.mock('@expo/vector-icons/Ionicons', () => {
  const { Text } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ name }: { name: string }) => <Text>{name}</Text> };
});
