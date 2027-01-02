import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View, type GestureResponderEvent } from 'react-native';
import { apiUpdateMealSlots, apiUpdateNutritionGoal } from '@forkful/core/lib/api/users';
import { errorMessageFor } from '@forkful/core/lib/api/errors';
import type { NutritionGoal } from '@forkful/core/types/User';

import { useOnline } from '@/lib/online';
import { useAutoSave } from '@/lib/useAutoSave';
import { useThemeColors } from '@/theme/ThemeProvider';
import { SaveButton } from '@/components/SaveButton';

// Same card as the Profile screen's Section; kept here so profile.tsx stays untouched by this change.
function Card({ title, saved, error, children }: { title: string; saved: boolean; error: string | null; children: ReactNode }) {
  return (
    <View className="mb-5 rounded border border-fork-border bg-fork-panel p-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-base font-bold text-fork-text">{title}</Text>
        {saved ? <Text className="text-sm text-fork-success-text">Saved ✓</Text> : null}
      </View>
      {children}
      {error ? <Text accessibilityRole="alert" className="mt-2 text-sm text-fork-danger-text">{error}</Text> : null}
    </View>
  );
}

function IconButton({ label, text, disabled, onPress }: { label: string; text: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`h-[44px] w-[44px] items-center justify-center ${disabled ? 'opacity-40' : ''}`}
    >
      <Text accessibilityElementsHidden importantForAccessibility="no" className="text-lg text-fork-text">{text}</Text>
    </Pressable>
  );
}

// Horizontal padding plus a minimum height (as the Pantry search box): fixed vertical padding clipped placeholders at large text sizes.
const inputClass = 'rounded border border-fork-border bg-fork-bg px-3 text-base text-fork-text';
const INPUT_HEIGHT = { minHeight: 44 };

const DEFAULT_ROW_HEIGHT = 44;

/** Where a slot dragged `dy` pixels lands: whole rows moved, kept inside the list. */
function dropIndex(from: number, dy: number, rowHeight: number, count: number) {
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / rowHeight)));
}

/** Meal Slots: add, reorder (drag the handle, or the up/down buttons) and remove. Every change saves at once, like the neighbouring cards. */
export function MealSlotsCard({ userId, initial, onDragChange }: { userId: string; initial: string[]; onDragChange?: (dragging: boolean) => void }) {
  const online = useOnline();
  const colors = useThemeColors();
  const slots = useAutoSave(initial, (names) => apiUpdateMealSlots(userId, names).then(() => undefined));
  const [name, setName] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const attempted = useRef<string | null>(null);
  const [drag, setDrag] = useState<{ slot: string; dy: number } | null>(null);
  const dragStartY = useRef(0);
  // Rows are assumed to share one height: the last laid-out row's. A row that wraps at a large text size makes
  // the drop target slightly off for that drag; the up/down buttons are exact.
  const rowHeight = useRef(DEFAULT_ROW_HEIGHT);
  useEffect(() => { onDragChange?.(drag !== null); }, [drag === null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onDragChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const list = slots.value;
  const last = list.length <= 1;

  // A rejected add puts the typed name back so it isn't lost; the field clears at once on a good one.
  useEffect(() => {
    if (slots.error && attempted.current) {
      const restore = attempted.current;
      attempted.current = null;
      setName((current) => current || restore);
    }
  }, [slots.error]);
  useEffect(() => {
    if (slots.saved) attempted.current = null;
  }, [slots.saved]);

  const add = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (list.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setLocalError('That meal slot already exists');
      return;
    }
    setLocalError(null);
    attempted.current = trimmed;
    setName('');
    slots.change([...list, trimmed]);
  };
  const move = (from: number, to: number) => {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    setLocalError(null);
    attempted.current = null;
    slots.change(next);
  };

  // The handle uses React Native's own responder events (no gesture library, so Expo Go needs nothing extra).
  // The dragged row follows the finger; the list changes once, on release.
  const handleProps = (slot: string, i: number) => ({
    onStartShouldSetResponder: () => online,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e: GestureResponderEvent) => { dragStartY.current = e.nativeEvent.pageY; setDrag({ slot, dy: 0 }); },
    onResponderMove: (e: GestureResponderEvent) => setDrag({ slot, dy: e.nativeEvent.pageY - dragStartY.current }),
    onResponderRelease: (e: GestureResponderEvent) => {
      const to = dropIndex(i, e.nativeEvent.pageY - dragStartY.current, rowHeight.current, list.length);
      setDrag(null);
      if (to !== i) move(i, to);
    },
    onResponderTerminate: () => setDrag(null),
  });

  return (
    <Card title="Meal Slots" saved={slots.saved} error={localError ?? slots.error}>
      <Text className="mb-3 text-sm text-fork-muted">The buckets your daily food log groups into. Add a slot, remove one, or drag the handle to reorder.</Text>
      <View className="mb-3 flex-row items-center gap-2">
        <TextInput
          accessibilityLabel="New meal slot name"
          className={`${inputClass} flex-1`}
          maxLength={50}
          style={INPUT_HEIGHT}
          onChangeText={(t) => { setName(t); setLocalError(null); }}
          onSubmitEditing={add}
          placeholder="Add a meal slot…"
          placeholderTextColor={colors['fork-muted']}
          returnKeyType="done"
          value={name}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add meal slot"
          accessibilityState={{ disabled: !online || !name.trim() }}
          disabled={!online || !name.trim()}
          onPress={add}
          className={`min-h-[44px] justify-center rounded border border-fork-border bg-fork-bg px-4 ${online && name.trim() ? '' : 'opacity-50'}`}
        >
          <Text className="text-base font-semibold text-fork-text">Add</Text>
        </Pressable>
      </View>
      {list.map((slot, i) => (
        <View
          key={slot}
          testID={`meal-slot-row-${slot}`}
          onLayout={(e) => { rowHeight.current = e.nativeEvent.layout.height || DEFAULT_ROW_HEIGHT; }}
          style={drag?.slot === slot ? { transform: [{ translateY: drag.dy }], zIndex: 1, elevation: 2 } : undefined}
          className="flex-row items-center border-t border-fork-border bg-fork-panel"
        >
          <View
            testID={`meal-slot-handle-${slot}`}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className={`h-[44px] w-[44px] items-center justify-center ${online ? '' : 'opacity-40'}`}
            {...handleProps(slot, i)}
          >
            <Text className="text-lg text-fork-muted">≡</Text>
          </View>
          <Text testID="meal-slot-name" className="flex-1 text-base text-fork-text">{slot}</Text>
          <IconButton label={`Move ${slot} up`} text="↑" disabled={!online || i === 0} onPress={() => move(i, i - 1)} />
          <IconButton label={`Move ${slot} down`} text="↓" disabled={!online || i === list.length - 1} onPress={() => move(i, i + 1)} />
          <IconButton label={`Remove ${slot}`} text="✕" disabled={!online || last} onPress={() => { attempted.current = null; slots.change(list.filter((s) => s !== slot)); }} />
        </View>
      ))}
      {last ? <Text className="mt-2 text-sm text-fork-muted">You need at least one meal slot.</Text> : null}
    </Card>
  );
}

const GOAL_FIELDS: { key: keyof NutritionGoal; label: string; unit: string }[] = [
  { key: 'calories', label: 'Daily calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fiber', label: 'Fiber', unit: 'g' },
];

type GoalForm = Record<keyof NutritionGoal, string>;

/** Nutrition Goals: five optional numbers, saved with the button. The server decides what values are valid. */
export function NutritionGoalsCard({ userId, initial }: { userId: string; initial: NutritionGoal | null }) {
  const colors = useThemeColors();
  const [form, setForm] = useState<GoalForm>(() => Object.fromEntries(
    GOAL_FIELDS.map(({ key }) => [key, initial?.[key] != null ? String(initial[key]) : '']),
  ) as GoalForm);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const edit = (key: keyof NutritionGoal, value: string) => { setForm((f) => ({ ...f, [key]: value })); setSaved(false); setError(null); };

  const save = async () => {
    const goal = {} as NutritionGoal;
    for (const { key, label } of GOAL_FIELDS) {
      const raw = form[key].trim();
      const n = raw === '' ? null : Number(raw);
      if (n !== null && !Number.isFinite(n)) {
        setError(`${label} must be a number, or blank for no goal.`);
        return;
      }
      goal[key] = n;
    }
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await apiUpdateNutritionGoal(userId, goal);
      setSaved(true);
    } catch (err) {
      setError(errorMessageFor(err, 'save your nutrition goal'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Nutrition Goals" saved={saved} error={error}>
      {GOAL_FIELDS.map(({ key, label, unit }) => (
        <View key={key} className="mb-3">
          <Text className="mb-1 text-sm text-fork-muted">{label} ({unit})</Text>
          <TextInput
            accessibilityLabel={`${label} (${unit})`}
            className={inputClass}
            maxLength={7}
            style={INPUT_HEIGHT}
            keyboardType="decimal-pad"
            onChangeText={(t) => edit(key, t)}
            placeholder="No goal"
            placeholderTextColor={colors['fork-muted']}
            value={form[key]}
          />
        </View>
      ))}
      <Text className="mb-3 text-sm text-fork-muted">Leave a field blank for no goal.</Text>
      <SaveButton label={saving ? 'Saving…' : 'Save Nutrition Goal'} disabled={saving} onPress={save} />
    </Card>
  );
}
