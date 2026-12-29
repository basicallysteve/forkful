import type { ReactNode } from 'react';
import { Keyboard, Platform, Pressable, Text, View } from 'react-native';

/** A Done button above the keyboard: the decimal pad has no Done key of its own. */
export function DoneBar() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={() => Keyboard.dismiss()} className="mb-2 min-h-[44px] justify-center self-end">
      <Text className="text-base font-semibold text-fork-accent-text">Done</Text>
    </Pressable>
  );
}

type Props = {
  /** From useKeyboardInset(). */
  keyboardHeight: number;
  error?: string | null;
  /** iOS bottom padding while the keyboard is down (home-indicator room); none by default. */
  restPadding?: number;
  children: ReactNode;
};

/**
 * A sheet's bottom bar (error, Done while the keyboard is up, then `children`, usually a SaveButton). A pageSheet
 * Modal is not full height, so KeyboardAvoidingView miscounts it; on iOS the bar pads by the real keyboard height.
 */
export function KeyboardSaveBar({ keyboardHeight, error, restPadding, children }: Props) {
  const up = keyboardHeight > 0;
  const paddingBottom = Platform.OS === 'ios' ? (up ? keyboardHeight + 8 : restPadding) : undefined;
  return (
    <View testID="save-bar" className="border-t border-fork-border p-4" style={paddingBottom === undefined ? undefined : { paddingBottom }}>
      {error != null && <Text accessibilityRole="alert" className="mb-2 text-fork-danger-text">{error}</Text>}
      {up && <DoneBar />}
      {children}
    </View>
  );
}
