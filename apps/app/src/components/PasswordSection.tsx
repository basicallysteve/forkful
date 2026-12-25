import { useState } from 'react';
import { PASSWORD_MAX_LENGTH } from '@/lib/inputLimits';
import { Pressable, Text, TextInput, View } from 'react-native';
import { errorMessageFor } from '@forkful/core/lib/api/errors';
import { apiUpdatePassword } from '@forkful/core/lib/api/users';
import type { MeProfile } from '@forkful/core/types/MeProfile';

import { SaveButton } from '@/components/SaveButton';
import { useThemeColors } from '@/theme/ThemeProvider';

function PasswordField({ label, value, onChange, autoComplete }: { label: string; value: string; onChange: (next: string) => void; autoComplete: 'current-password' | 'new-password' }) {
  const colors = useThemeColors();
  const [shown, setShown] = useState(false);
  return (
    <View className="mb-3">
      <Text className="mb-1 text-sm text-fork-muted">{label}</Text>
      <View className="min-h-[44px] flex-row items-center rounded border border-fork-border bg-fork-bg">
        <TextInput
          accessibilityLabel={label}
          maxLength={PASSWORD_MAX_LENGTH}
          value={value}
          onChangeText={onChange}
          secureTextEntry={!shown}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={colors['fork-muted']}
          className="min-h-[44px] flex-1 px-3 text-base text-fork-text"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          onPress={() => setShown((s) => !s)}
          className="min-h-[44px] justify-center px-3"
        >
          <Text className="text-sm font-semibold text-fork-accent-text">{shown ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Change-password card on the Profile tab. Hidden for OAuth-only users (`hasPassword` false), who have no password to change.
 * Strength is judged by the server (PATCH /api/users/[id] answers 400 with the rule text); this form only requires the
 * three fields and a matching confirmation, so the server's message is what the user sees for a weak password.
 */
export function PasswordSection({ me }: { me: MeProfile }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!me.hasPassword) return null;

  const mismatch = confirm.length > 0 && next !== confirm;
  const valid = current.length > 0 && next.length > 0 && next === confirm;
  const edit = (set: (v: string) => void) => (v: string) => { set(v); setSaved(false); };

  const submit = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await apiUpdatePassword({ userId: me.id, currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setConfirm('');
      setSaved(true);
    } catch (err) {
      setError(errorMessageFor(err, 'update your password'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="mb-5 rounded border border-fork-border bg-fork-panel p-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-base font-bold text-fork-text">Password</Text>
        {saved ? <Text className="text-sm text-fork-success-text">Saved ✓</Text> : null}
      </View>
      <PasswordField label="Current password" value={current} onChange={edit(setCurrent)} autoComplete="current-password" />
      <PasswordField label="New password" value={next} onChange={edit(setNext)} autoComplete="new-password" />
      <PasswordField label="Confirm new password" value={confirm} onChange={edit(setConfirm)} autoComplete="new-password" />
      {mismatch ? <Text accessibilityRole="alert" className="mb-3 text-sm text-fork-danger-text">Passwords do not match.</Text> : null}
      <SaveButton label={saving ? 'Saving…' : 'Update Password'} disabled={!valid || saving} onPress={submit} />
      {error ? <Text accessibilityRole="alert" className="mt-2 text-sm text-fork-danger-text">{error}</Text> : null}
    </View>
  );
}
