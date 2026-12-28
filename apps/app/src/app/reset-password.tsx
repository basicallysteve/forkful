import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiResetPassword, serverMessageOrGeneric } from '@forkful/core/lib/api/auth';
import { isPasswordStrong, validatePassword } from '@forkful/core/utils/password';
import { PASSWORD_RESET_COPY } from '@forkful/core/utils/passwordResetCopy';

import { ForkfulLogo } from '@/components/ForkfulLogo';
import { SaveButton } from '@/components/SaveButton';
import { useAuth } from '@/lib/auth';
import { useScrollInputIntoView } from '@/lib/useScrollInputIntoView';
import { useThemeColors } from '@/theme/ThemeProvider';

// The server's own limit for a password; the field refuses more so a paste cannot send a huge body.
const PASSWORD_MAX_LENGTH = 128;

// Long enough for the push transition (about 350 ms on iOS) to finish.
const FOCUS_DELAY_MS = 400;

// "password" in the bold 30 pt title must fit a 320 pt iPhone SE (272 pt of content) at the largest text size: 1.5 x 30 pt is about 216 pt.
const TITLE_MAX_FONT_SCALE = 1.5;

/** Shown outside the tabs when the server says the password must be reset (ADR-0043). Matches the web forced-reset screen. */
export default function ResetPasswordScreen() {
  const { completePasswordReset, signOut } = useAuth();
  const colors = useThemeColors();
  const { scrollRef, fieldProps, scrollViewProps } = useScrollInputIntoView();
  const newFieldProps = fieldProps('new');
  const newRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // autoFocus runs while the screen is still sliding in, when iOS often drops the keyboard (or the Save Password
  // sheet closes it). Focus once the transition has settled instead.
  useEffect(() => {
    const timer = setTimeout(() => newRef.current?.focus(), FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  const mismatch = confirm.length > 0 && next !== confirm;
  const validation = validatePassword(next);
  const valid = isPasswordStrong(next) && next === confirm;

  async function submit() {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiResetPassword({ newPassword: next });
      completePasswordReset();
    } catch (err) {
      setError(serverMessageOrGeneric(err));
      setSaving(false);
    }
  }

  const rules = [
    [validation.hasMinLength, 'At least 8 characters'],
    [validation.hasUppercase, 'One uppercase letter'],
    [validation.hasLowercase, 'One lowercase letter'],
    [validation.hasNumber, 'One number'],
    [validation.hasSpecialChar, 'One special character'],
    [validation.isNotCommon, 'Not a common password'],
  ] as const;
  const inputClass = 'mt-1 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text';
  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-fork-bg">
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 bg-fork-bg">
      <ScrollView
        ref={scrollRef}
        testID="reset-scroll"
        {...scrollViewProps}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="flex-grow justify-center p-6"
      >
        <View className="mb-4 items-start">
          <ForkfulLogo />
        </View>
        <Text className="text-sm font-semibold uppercase text-fork-accent-text">Account Security</Text>
        <Text accessibilityRole="header" className="text-3xl font-bold text-fork-text" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}>
          {PASSWORD_RESET_COPY.title}
        </Text>
        <Text className="mt-2 text-base text-fork-muted">{PASSWORD_RESET_COPY.body}</Text>
        <View className="mt-6">
          <Text className="text-sm text-fork-muted">New password</Text>
          <TextInput
            {...newFieldProps}
            ref={(node) => {
              newRef.current = node;
              newFieldProps.ref(node);
            }}
            accessibilityLabel="New password"
            autoCapitalize="none"
            autoComplete="new-password"
            autoCorrect={false}
            className={inputClass}
            maxLength={PASSWORD_MAX_LENGTH}
            onChangeText={setNext}
            placeholder="Create a strong password"
            placeholderTextColor={colors['fork-muted']}
            secureTextEntry
            value={next}
          />
          <View className="mt-2">
            {rules.map(([met, label]) => (
              <Text key={label} className={`text-sm ${met ? 'text-fork-success-text' : 'text-fork-muted'}`}>{`${met ? '✓' : '○'} ${label}`}</Text>
            ))}
          </View>
        </View>
        <View className="mt-3">
          <Text className="text-sm text-fork-muted">Confirm password</Text>
          <TextInput
            {...fieldProps('confirm')}
            accessibilityLabel="Confirm password"
            autoCapitalize="none"
            autoComplete="new-password"
            autoCorrect={false}
            className={inputClass}
            maxLength={PASSWORD_MAX_LENGTH}
            onChangeText={setConfirm}
            onSubmitEditing={submit}
            placeholder="Confirm your new password"
            placeholderTextColor={colors['fork-muted']}
            secureTextEntry
            value={confirm}
          />
          {mismatch ? (
            <Text accessibilityRole="alert" className="mt-1 text-sm text-fork-danger-text">Passwords do not match.</Text>
          ) : null}
        </View>
        {error ? <Text accessibilityRole="alert" className="mt-3 text-sm text-fork-danger-text">{error}</Text> : null}
        <View className="mt-6">
          <SaveButton label={saving ? 'Saving…' : PASSWORD_RESET_COPY.button} disabled={!valid || saving} onPress={submit} />
        </View>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Sign out"
          className="mt-4 min-h-[44px] items-center justify-center"
          onPress={() => { void signOut(); }}
        >
          <Text className="text-base text-fork-accent-text underline">Sign out</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
