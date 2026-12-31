import { useState, type ReactNode } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, Switch, Text, View } from 'react-native';
import { cuisineOptions, dietaryOptions, PANTRY_FREQUENCY_OPTIONS, RECIPE_FREQUENCY_OPTIONS } from '@forkful/core/constants/userPreferences';
import { apiFetchMe, apiUpdateEmailPreferences, apiUpdatePreferences, apiUpdateShoppingPreferences } from '@forkful/core/lib/api/users';
import type { MeProfile } from '@forkful/core/types/MeProfile';

import { API_URL, useAuth } from '@/lib/auth';
import { useOnline } from '@/lib/online';
import { REFRESH_FAILED } from '@/lib/refetchOnFocus';
import { useAutoSave } from '@/lib/useAutoSave';
import { useScreenLoad } from '@/lib/useScreenLoad';
import { useThemeColors } from '@/theme/ThemeProvider';
import { LoadFailure, loadFailureMessage } from '@/components/LoadFailure';
import { ScreenLoading } from '@/components/ScreenLoading';
import { ProfileAvatar } from '@/components/ProfileAvatar';
import { MealSlotsCard, NutritionGoalsCard } from '@/components/ProfileSlotsGoals';
import { PasswordSection } from '@/components/PasswordSection';

type SaveState = { saved: boolean; error: string | null };

function Section({ title, state, children }: { title: string; state: SaveState; children: ReactNode }) {
  return (
    <View className="mb-5 rounded border border-fork-border bg-fork-panel p-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-base font-bold text-fork-text">{title}</Text>
        {state.saved ? <Text className="text-sm text-fork-success-text">Saved ✓</Text> : null}
      </View>
      {children}
      {state.error ? <Text accessibilityRole="alert" className="mt-2 text-sm text-fork-danger-text">{state.error}</Text> : null}
    </View>
  );
}

function ChipGroup({ label, options, selected, onToggle }: { label: string; options: readonly string[]; selected: string[]; onToggle: (option: string) => void }) {
  const online = useOnline();
  return (
    <View className="mb-3">
      <Text className="mb-2 text-sm text-fork-muted">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((option) => {
          const on = selected.includes(option);
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: !online }}
              disabled={!online}
              onPress={() => onToggle(option)}
              className={`min-h-[44px] justify-center rounded-full border px-4 ${on ? 'border-fork-accent-solid bg-fork-accent-solid' : 'border-fork-border bg-fork-bg'} ${online ? '' : 'opacity-50'}`}
            >
              <Text className={`text-sm font-semibold ${on ? 'text-fork-on-solid' : 'text-fork-text'}`}>{option}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function SwitchRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (next: boolean) => void }) {
  const online = useOnline();
  const colors = useThemeColors();
  return (
    // The row is not itself an accessibility element, so assistive tech sees only the Switch, named by the label.
    <Pressable
      accessible={false}
      disabled={!online}
      onPress={() => onChange(!value)}
      className="mb-3 min-h-[44px] flex-row items-center justify-between gap-3"
    >
      <View className="flex-1">
        <Text className="text-base text-fork-text">{label}</Text>
        {hint ? <Text className="text-sm text-fork-muted">{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={!online}
        onValueChange={onChange}
        trackColor={{ false: colors['fork-border'], true: colors['fork-accent-solid'] }}
      />
    </Pressable>
  );
}

function FrequencyPicker<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { label: string; value: T }[]; value: T; onChange: (next: T) => void }) {
  const online = useOnline();
  return (
    <View className="mb-3">
      <Text className="mb-2 text-base text-fork-text">{label}</Text>
      <View className="flex-row gap-2">
        {options.map((option) => {
          const on = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ checked: on, disabled: !online }}
              disabled={!online}
              onPress={() => onChange(option.value)}
              className={`min-h-[44px] flex-1 items-center justify-center rounded border ${on ? 'border-fork-accent-solid bg-fork-accent-solid' : 'border-fork-border bg-fork-bg'} ${online ? '' : 'opacity-50'}`}
            >
              <Text className={`text-sm font-semibold ${on ? 'text-fork-on-solid' : 'text-fork-text'}`}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const toggle = (list: string[], option: string) => (list.includes(option) ? list.filter((o) => o !== option) : [...list, option]);

function Settings({ me, onDragChange }: { me: MeProfile; onDragChange: (dragging: boolean) => void }) {
  const prefs = useAutoSave({ cuisine: me.cuisinePreferences ?? [], dietary: me.dietaryRestrictions ?? [] }, (v) =>
    apiUpdatePreferences({ userId: me.id, cuisinePreferences: v.cuisine, dietaryRestrictions: v.dietary }));
  const email = useAutoSave(
    { marketing: me.marketingEmailOptIn, recipe: me.recipeSuggestionFrequency, pantry: me.pantryExpirationFrequency },
    (v) => apiUpdateEmailPreferences(me.id, { marketingEmailOptIn: v.marketing, recipeSuggestionFrequency: v.recipe, pantryExpirationFrequency: v.pantry }),
  );
  const shopping = useAutoSave(me.enableShoppingListPricingCollection, (v) => apiUpdateShoppingPreferences(me.id, { enableShoppingListPricingCollection: v }));

  return (
    <>
      <Section title="Preferences" state={prefs}>
        <ChipGroup label="Cuisines" options={cuisineOptions} selected={prefs.value.cuisine} onToggle={(o) => prefs.change({ ...prefs.value, cuisine: toggle(prefs.value.cuisine, o) })} />
        <ChipGroup label="Dietary restrictions" options={dietaryOptions} selected={prefs.value.dietary} onToggle={(o) => prefs.change({ ...prefs.value, dietary: toggle(prefs.value.dietary, o) })} />
      </Section>
      <Section title="Email" state={email}>
        <SwitchRow label="News and marketing emails" value={email.value.marketing} onChange={(marketing) => email.change({ ...email.value, marketing })} />
        <FrequencyPicker label="Recipe suggestions" options={RECIPE_FREQUENCY_OPTIONS} value={email.value.recipe} onChange={(recipe) => email.change({ ...email.value, recipe })} />
        <FrequencyPicker label="Pantry expiry reminders" options={PANTRY_FREQUENCY_OPTIONS} value={email.value.pantry} onChange={(pantry) => email.change({ ...email.value, pantry })} />
      </Section>
      <Section title="Shopping list" state={shopping}>
        <SwitchRow
          label="Enable pricing/expiration collection"
          hint="When on, checking an item off prompts you to record its price and expiration date."
          value={shopping.value}
          onChange={shopping.change}
        />
      </Section>
      <MealSlotsCard userId={me.id} initial={me.mealSlots ?? []} onDragChange={onDragChange} />
      <NutritionGoalsCard userId={me.id} initial={me.nutritionGoal} />
    </>
  );
}

export default function ProfileScreen() {
  // True while a Meal Slot handle is held: the page must not scroll or pull-to-refresh under the finger.
  const [dragging, setDragging] = useState(false);
  const { signOut } = useAuth();
  const colors = useThemeColors();
  const [me, setMe] = useState<MeProfile | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);

  // A refresh (focus, reconnect or pull-down) keeps the profile on screen: no loader, and a failure shows a line, not the card.
  const { status, error, refreshing, refreshError, refresh, retry } = useScreenLoad('profile', async (signal) => {
    const profile = await apiFetchMe(signal);
    if (!signal.aborted) setMe(profile);
  });
  const loadError = status === 'error' ? loadFailureMessage(error, 'load your profile') : null;

  return (
    <ScrollView
      testID="profile-scroll"
      className="flex-1 bg-fork-bg"
      contentContainerClassName="p-6"
      keyboardShouldPersistTaps="handled"
      scrollEnabled={!dragging}
      automaticallyAdjustKeyboardInsets
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors['fork-muted']} onRefresh={refresh} />}
    >
      <Text accessibilityRole="header" className="text-xl font-bold text-fork-text">Profile</Text>
      {refreshError ? <Text accessibilityRole="alert" className="mt-2 text-fork-danger-text">{REFRESH_FAILED}</Text> : null}
      {me ? <ProfileAvatar userId={me.id} username={me.username} avatarUrl={me.avatarUrl} /> : null}
      {me ? <Text className="mb-4 text-base text-fork-muted">{me.username}</Text> : <View className="mb-4" />}
      {me ? <Settings me={me} onDragChange={setDragging} /> : loadError ? (
        <LoadFailure title="Couldn't load your profile" message={loadError} onRetry={retry} />
      ) : <ScreenLoading label="Loading your profile" />}
      {me ? <PasswordSection me={me} /> : null}
      <Section title="Account" state={{ saved: false, error: closeError }}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens the EatForkful website in your browser"
          onPress={() => {
            setCloseError(null);
            Linking.openURL(`${API_URL}/profile`).catch(() => setCloseError("Couldn't open the website. Try again."));
          }}
          className="min-h-[44px] justify-center"
        >
          <Text className="text-base text-fork-danger-text">Close account</Text>
        </Pressable>
      </Section>
      <Pressable accessibilityRole="button" className="rounded border border-fork-border bg-fork-panel px-6 py-3" onPress={signOut}>
        <Text className="text-center text-base font-semibold text-fork-text">Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}
