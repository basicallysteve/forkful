import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { isUnauthorizedError } from '@forkful/core/lib/api/errors';
import { apiFetchDailyLog } from '@forkful/core/lib/api/foodLog';
import { apiFetchMe } from '@forkful/core/lib/api/users';
import { sumMacros, useFoodLogStore } from '@forkful/core/stores/foodLog';
import type { FoodLogEntry, Macros } from '@forkful/core/types/FoodLogEntry';
import type { NutritionGoal } from '@forkful/core/types/User';
import { addDaysToLogDate, formatLogDay, getTodayDateString, isValidLogDate } from '@forkful/core/utils/dateHelpers';
import { groupEntriesBySlot } from '@forkful/core/utils/mealSlots';
import { hasNoComputedNutrition } from '@forkful/core/utils/nutritionStatus';
import { formatAmountWithUnit } from '@forkful/core/utils/unitConversion';

// Same five stats, order and units as the web Daily Log.
const MACRO_FIELDS: readonly { key: keyof Macros; label: string; unit: string }[] = [
  { key: 'calories', label: 'Calories', unit: '' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fiber', label: 'Fiber', unit: 'g' },
];

type Loaded = { day: string; mealSlots: string[]; goal: NutritionGoal } | { day: string; error: string };

function EntryRow({ entry }: { entry: FoodLogEntry }) {
  const name = entry.nameSnapshot ?? entry.food?.name ?? entry.product?.name ?? 'Deleted food';
  const noNutrition = hasNoComputedNutrition(entry);
  return (
    <View className="border-t border-fork-border py-2">
      <View className="flex-row items-center justify-between">
        <Text className="flex-1 text-base text-fork-text">{name}</Text>
        <Text className="ml-2 text-fork-muted">{formatAmountWithUnit(entry.amount, entry.unit)}</Text>
        <Text className="ml-2 text-fork-text">{noNutrition ? '—' : `${entry.calories} kcal`}</Text>
      </View>
      {entry.pantryItemId != null && <Text className="text-sm text-fork-muted">From pantry</Text>}
      {!noNutrition && (
        <Text className="text-sm text-fork-muted">
          {`Protein ${entry.protein}g · Carbs ${entry.carbs}g · Fat ${entry.fat}g · Fiber ${entry.fiber}g`}
        </Text>
      )}
    </View>
  );
}

export default function DailyLogScreen() {
  const router = useRouter();
  const { date } = useLocalSearchParams<{ date?: string }>();
  const today = getTodayDateString();
  // A missing or invalid date means today, as on the web.
  const viewed = isValidLogDate(date) ? date : today;
  const isToday = viewed === today;
  const entries = useFoodLogStore((s) => s.entries);
  const setDailyLog = useFoodLogStore((s) => s.setDailyLog);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let stale = false;
    const fallback = `Could not load ${viewed === getTodayDateString() ? 'today’s' : 'this day’s'} log.`;
    Promise.all([apiFetchDailyLog(viewed), apiFetchMe()])
      .then(([log, me]) => {
        if (stale) return;
        setDailyLog(log);
        setLoaded({ day: viewed, mealSlots: me.mealSlots ?? [], goal: me.nutritionGoal });
      })
      .catch((err: unknown) => {
        if (stale) return;
        // A 401 signs the App out through the API client; the server's own message is shown for anything else.
        const message = !isUnauthorizedError(err) && err instanceof Error ? err.message : '';
        setLoaded({ day: viewed, error: message || fallback });
      });
    return () => {
      stale = true;
    };
  }, [viewed, setDailyLog]);

  const state = loaded?.day === viewed ? loaded : null;
  const ready = state !== null && !('error' in state) ? state : null;
  const total = useMemo(() => sumMacros(entries), [entries]);
  const groups = useMemo(() => groupEntriesBySlot(entries, ready?.mealSlots ?? []), [entries, ready]);

  return (
    <ScrollView className="flex-1 bg-fork-bg" contentContainerClassName="p-4">
      <Text className="text-sm text-fork-muted">Food Logging</Text>
      <Text accessibilityRole="header" className="text-2xl font-bold text-fork-text">{isToday ? "Today's Log" : 'Daily Log'}</Text>
      <View className="my-3 flex-row items-center justify-between">
        <Pressable accessibilityRole="button" accessibilityLabel="Previous day" className="px-4 py-2" onPress={() => router.push(`/log/${addDaysToLogDate(viewed, -1)}`)}>
          <Text className="text-xl text-fork-accent-text">{'‹'}</Text>
        </Pressable>
        <Text className="text-base font-semibold text-fork-text">{formatLogDay(viewed)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next day" className="px-4 py-2" onPress={() => router.push(`/log/${addDaysToLogDate(viewed, 1)}`)}>
          <Text className="text-xl text-fork-accent-text">{'›'}</Text>
        </Pressable>
      </View>
      {!isToday && (
        <Pressable accessibilityRole="button" className="mb-3 self-start" onPress={() => router.push(`/log/${today}`)}>
          <Text className="text-fork-accent-text">Back to today</Text>
        </Pressable>
      )}

      {state === null && <Text className="text-fork-muted">{`Loading ${isToday ? 'today’s' : 'this day’s'} log…`}</Text>}
      {state !== null && 'error' in state && <Text accessibilityRole="alert" className="text-fork-danger-text">{state.error}</Text>}
      {ready && (
        <>
          <View className="mb-4 flex-row flex-wrap">
            {MACRO_FIELDS.map((m) => {
              const goal = ready.goal[m.key];
              return (
                <View key={m.key} className="mb-2 w-1/2">
                  <Text className="text-lg font-semibold text-fork-text">
                    {goal == null ? `${total[m.key]}${m.unit}` : `${total[m.key]}${m.unit} / ${goal}${m.unit}`}
                  </Text>
                  <Text className="text-sm text-fork-muted">{m.label}</Text>
                </View>
              );
            })}
          </View>
          {entries.length === 0 && (
            <Text className="mb-3 text-fork-muted">
              {isToday ? 'Nothing logged yet today.' : `Nothing logged on ${formatLogDay(viewed)}.`}
            </Text>
          )}
          {groups.map((group) => (
            <View key={`${group.kind}:${group.label}`} className="mb-4">
              <Text accessibilityRole="header" className="mb-1 text-lg font-semibold text-fork-text">{group.label}</Text>
              {group.entries.map((e) => (
                <EntryRow key={e.id} entry={e} />
              ))}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}
