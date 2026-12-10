import { Stack } from 'expo-router';

// The Log tab holds one screen per day (/log/YYYY-MM-DD); the tab bar already provides the header.
export default function LogLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
