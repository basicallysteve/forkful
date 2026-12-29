import { useState } from 'react';
import { USERNAME_MAX_LENGTH, PASSWORD_MAX_LENGTH } from '@/lib/inputLimits';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { serverMessageOrGeneric } from '@forkful/core/lib/api/auth';
import { PASSWORD_RESET_COPY } from '@forkful/core/utils/passwordResetCopy';

import { ForkfulLogo } from '@/components/ForkfulLogo';
import { useAuth } from '@/lib/auth';
import { useThemeColors } from '@/theme/ThemeProvider';

export default function SignInScreen() {
  const { signIn, signedOutNotice } = useAuth();
  const colors = useThemeColors();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const canSubmit = username.trim().length > 0 && password.length > 0 && !loading;

  async function handleSubmit() {
    if (!canSubmit) return;
    setError(null);
    setLoading(true);
    try {
      await signIn(username.trim(), password);
    } catch (err) {
      setError(serverMessageOrGeneric(err));
      setLoading(false);
    }
  }

  return (
    <ScrollView
      className="flex-1 bg-fork-bg"
      contentContainerClassName="flex-grow justify-center p-6"
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <View className="mb-4 items-start">
        <ForkfulLogo />
      </View>
      <Text className="text-sm font-semibold uppercase text-fork-accent-text">Welcome Back</Text>
      <Text
        accessibilityRole="header"
        adjustsFontSizeToFit
        className="text-3xl font-bold text-fork-text"
        minimumFontScale={0.5}
        numberOfLines={1}
      >
        EatForkful
      </Text>
      <Text className="mt-2 text-base text-fork-muted">Sign in to see your log and pantry.</Text>
      {signedOutNotice ? (
        <Text accessibilityRole="alert" className="mt-4 text-sm text-fork-muted">
          {PASSWORD_RESET_COPY.signedOut}
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel="Username"
        maxLength={USERNAME_MAX_LENGTH}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        className="mt-6 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
        textAlignVertical="center"
        onChangeText={setUsername}
        placeholder="Username"
        placeholderTextColor={colors['fork-muted']}
        value={username}
      />
      <TextInput
        accessibilityLabel="Password"
        maxLength={PASSWORD_MAX_LENGTH}
        autoCapitalize="none"
        autoComplete="current-password"
        className="mt-3 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
        textAlignVertical="center"
        onChangeText={setPassword}
        onSubmitEditing={handleSubmit}
        placeholder="Password"
        placeholderTextColor={colors['fork-muted']}
        secureTextEntry
        value={password}
      />
      {error ? (
        <Text accessibilityRole="alert" className="mt-3 text-sm text-fork-danger-text">
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSubmit }}
        className={`mt-6 items-center rounded bg-fork-accent-solid p-3 ${canSubmit ? '' : 'opacity-50'}`}
        disabled={!canSubmit}
        onPress={handleSubmit}
      >
        <Text className="text-base font-semibold text-fork-on-solid">{loading ? 'Signing in…' : 'Sign in'}</Text>
      </Pressable>
    </ScrollView>
  );
}
