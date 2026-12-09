import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { serverMessageOrGeneric } from '@forkful/core/lib/api/auth';

import { useAuth } from '@/lib/auth';

export default function SignInScreen() {
  const { signIn } = useAuth();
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
    <View className="flex-1 justify-center p-6">
      <Text className="text-sm font-semibold uppercase">Welcome Back</Text>
      <Text accessibilityRole="header" className="text-3xl font-bold">
        EatForkful
      </Text>
      <Text className="mt-2 text-base">Sign in to see your log and pantry.</Text>
      <TextInput
        accessibilityLabel="Username"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        className="mt-6 rounded border p-3 text-base"
        onChangeText={setUsername}
        placeholder="Username"
        value={username}
      />
      <TextInput
        accessibilityLabel="Password"
        autoCapitalize="none"
        autoComplete="current-password"
        className="mt-3 rounded border p-3 text-base"
        onChangeText={setPassword}
        onSubmitEditing={handleSubmit}
        placeholder="Password"
        secureTextEntry
        value={password}
      />
      {error ? (
        <Text accessibilityRole="alert" className="mt-3 text-sm">
          {error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSubmit }}
        className="mt-6 items-center rounded border p-3"
        disabled={!canSubmit}
        onPress={handleSubmit}
      >
        <Text className="text-base font-semibold">{loading ? 'Signing in…' : 'Sign in'}</Text>
      </Pressable>
    </View>
  );
}
