import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';
import { ApiError, errorMessageFor } from '@forkful/core/lib/api/errors';

import { useThemeColors } from '@/theme/ThemeProvider';

type Props = { title: string; message: string; onRetry: () => void };

const CONNECTION_LINE = 'Check your connection and try again.';

/**
 * The body line for a failed load. A request that never got a response (kind `network`) shows the short
 * connection line, since the headline already says what failed. With `serverMessage`, any other API error shows
 * the server's own message; otherwise the shared wording for that error.
 */
export function loadFailureMessage(err: unknown, action: string, { serverMessage = false } = {}): string {
  if (err instanceof ApiError && err.kind === 'network') return CONNECTION_LINE;
  if (serverMessage && err instanceof ApiError && err.kind !== 'unauthorized') return err.message;
  return errorMessageFor(err, action);
}

/** A screen's load failure: centered amber card with a headline, a reason and Try again (never disabled offline). */
export function LoadFailure({ title, message, onRetry }: Props) {
  const colors = useThemeColors();
  return (
    <View className="flex-1 items-center justify-center py-8">
      <View className="w-full max-w-sm items-center rounded-2xl border border-fork-warning-border bg-fork-warning-bg p-6">
        <Ionicons name="cloud-offline-outline" size={32} color={colors['fork-warning-text']} />
        {/* The alert groups only the text, so the button stays its own accessible element. */}
        <View accessible accessibilityRole="alert" className="items-center">
          <Text className="mt-3 text-center text-lg font-bold text-fork-warning-text">{title}</Text>
          <Text className="mt-1 text-center text-sm text-fork-warning-text">{message}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={onRetry} className="mt-4 min-h-[44px] justify-center rounded bg-fork-accent-solid px-6">
          <Text className="text-center text-base font-semibold text-fork-on-solid">Try again</Text>
        </Pressable>
      </View>
    </View>
  );
}
