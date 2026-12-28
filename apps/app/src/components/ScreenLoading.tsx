import { View } from 'react-native';

/** Stub so the tests can import it; the animation lands in the next commit. */
export function ScreenLoading(_props: { label: string; delayMs?: number }) {
  return <View testID="screen-loading" className="flex-1 items-center justify-center py-8" />;
}
