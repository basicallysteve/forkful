import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, PanResponder, Pressable, RefreshControl, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { apiDeleteFoodLogEntry, apiFetchDailyLog, apiRestoreFoodLogEntry } from '@forkful/core/lib/api/foodLog';
import { apiFetchMe } from '@forkful/core/lib/api/users';
import { sumMacros, useFoodLogStore } from '@forkful/core/stores/foodLog';
import type { FoodLogEntry, Macros } from '@forkful/core/types/FoodLogEntry';
import type { NutritionGoal } from '@forkful/core/types/User';
import { addDaysToLogDate, formatLogDay, getTodayDateString, isValidLogDate } from '@forkful/core/utils/dateHelpers';
import { round2 } from '@forkful/core/utils/number';
import { groupEntriesBySlot } from '@forkful/core/utils/mealSlots';
import { hasNoComputedNutrition } from '@forkful/core/utils/nutritionStatus';
import { formatAmountWithUnit } from '@forkful/core/utils/unitConversion';
import { AddFoodSheet } from '@/components/AddFoodSheet';
import { EditLogEntrySheet } from '@/components/EditLogEntrySheet';
import { LoadFailure, loadFailureMessage } from '@/components/LoadFailure';
import { useRefetchOnReconnect } from '@/lib/online';
import { REFRESH_FAILED, useRefetchOnFocus } from '@/lib/refetchOnFocus';
import { useThemeColors } from '@/theme/ThemeProvider';

// Same five stats, order and units as the web Daily Log.
const MACRO_FIELDS: readonly { key: keyof Macros; label: string; unit: string }[] = [
  { key: 'calories', label: 'Calories', unit: '' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fiber', label: 'Fiber', unit: 'g' },
];

type MacroField = (typeof MACRO_FIELDS)[number];

// One macro card is visible at a time and swipes sideways, as the web Daily Log does on mobile. Unlike web
// there is no wrap from the last card to the first (`circular`); the dots reach any card in one tap.
function TotalsCarousel({ total, goal }: { total: Macros; goal: NutritionGoal | null }) {
  const listRef = useRef<FlatList<MacroField>>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const select = (i: number) => {
    if (width <= 0) return;
    setIndex(i);
    listRef.current?.scrollToOffset({ offset: i * width, animated: true });
  };
  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const w = e.nativeEvent.layoutMeasurement?.width || width;
    if (w > 0) setIndex(Math.max(0, Math.min(MACRO_FIELDS.length - 1, Math.round(e.nativeEvent.contentOffset.x / w))));
  };
  return (
    <View className="mb-4">
      <FlatList
        ref={listRef}
        testID="totals-carousel"
        data={MACRO_FIELDS as MacroField[]}
        keyExtractor={(m) => m.key}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onMomentumScrollEnd={onSettle}
        renderItem={({ item: m }) => {
          const rawGoal = goal?.[m.key];
          // A goal of 0 (or anything not a positive number) means no goal.
          const goalValue = rawGoal != null && rawGoal > 0 ? rawGoal : null;
          const raw = total[m.key];
          // Calories show as whole numbers; the left/over text uses the shown value so the card adds up. The bar keeps the raw value.
          const value = m.key === 'calories' ? Math.round(raw) : raw;
          const unit = m.unit || (m.key === 'calories' ? 'kcal' : '');
          const diff = goalValue == null ? 0 : round2(goalValue - value);
          const remaining = goalValue == null ? null : diff >= 0 ? `${diff}${m.unit} left` : `${-diff}${m.unit} over`;
          const base = goalValue == null ? `${m.label} ${value} ${unit}` : `${m.label} ${value} of ${goalValue} ${unit}`;
          const label = remaining === null ? base.trim() : `${base.trim()}, ${remaining}`;
          // Only Calories and Fat turn amber over goal; for the others a full bar is the aim.
          const warn = diff < 0 && (m.key === 'calories' || m.key === 'fat');
          const pct = goalValue != null ? Math.min(raw / goalValue, 1) * 100 : 100;
          return (
            <View accessible accessibilityLabel={label} style={width > 0 ? { width } : undefined} className="items-center px-6 py-2">
              {goalValue != null && (
                <View className="mb-2 h-2 w-full overflow-hidden rounded-full bg-fork-border">
                  <View testID={`progress-fill-${m.key}`} style={{ width: `${pct}%` }} className={`h-2 rounded-full ${warn ? 'bg-fork-warning' : 'bg-fork-accent-text'}`} />
                </View>
              )}
              <Text className="text-lg font-semibold text-fork-text">
                {goalValue == null ? `${value}${m.unit}` : `${value}${m.unit} / ${goalValue}${m.unit}`}
              </Text>
              <Text className="text-sm text-fork-muted">{remaining === null ? m.label : `${m.label} · ${remaining}`}</Text>
            </View>
          );
        }}
      />
      <View className="flex-row justify-center">
        {MACRO_FIELDS.map((m, i) => (
          <Pressable
            key={m.key}
            accessibilityRole="button"
            accessibilityLabel={`Show ${m.label}`}
            accessibilityState={{ selected: i === index }}
            style={{ minWidth: 44, minHeight: 44 }}
            className="items-center justify-center"
            onPress={() => select(i)}
          >
            <View testID={`totals-dot-${m.key}`} className={`h-2 rounded-full ${i === index ? 'w-5 bg-fork-accent-text' : 'w-2 bg-fork-border'}`} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

type Loaded = { day: string; error?: string };
type Profile = { mealSlots: string[]; goal: NutritionGoal | null };

const entryName = (e: FoodLogEntry) => e.nameSnapshot ?? e.food?.name ?? e.product?.name ?? 'Deleted food';

// How long the Undo bar stays up after a delete (web: 6 s). The delete itself is already saved (soft-deleted).
const UNDO_WINDOW_MS = 6000;

// A left swipe reveals Edit and Delete and a right swipe hides them; a swipe never acts, only tapping a button does.
const SWIPE_PX = 40;
// Edit and Delete are 72 wide each, as on web.
const ACTIONS_PX = 144;

function EntryRow({ entry, open, onOpenChange, onEdit, onDelete }: { entry: FoodLogEntry; open: boolean; onOpenChange: (open: boolean) => void; onEdit: () => void; onDelete: () => void }) {
  const name = entryName(entry);
  const noNutrition = hasNoComputedNutrition(entry);
  const change = useRef(onOpenChange);
  useEffect(() => { change.current = onOpenChange; });
  // Only a mostly horizontal drag takes the touch, so the list still scrolls vertically.
  // The handlers read `change` only when a gesture ends, never during render.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > 2 * Math.abs(g.dy),
    onPanResponderRelease: (_, g) => {
      if (g.dx < -SWIPE_PX) change.current(true);
      else if (g.dx > SWIPE_PX) change.current(false);
    },
  }));
  const colors = useThemeColors();
  return (
    <View
      testID={`entry-row-${entry.id}`}
      className="overflow-hidden border-t border-fork-border"
      {...pan.panHandlers}
      // A tap on the row's own buttons must not close it; the screen closes the others.
      onTouchStart={(e) => { e.stopPropagation(); change.current(open); }}
      // Always reachable for VoiceOver and TalkBack, swiped or not.
      accessible
      accessibilityActions={[{ name: 'edit', label: `Edit ${name}` }, { name: 'delete', label: `Delete ${name}` }]}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'edit') onEdit(); else if (e.nativeEvent.actionName === 'delete') onDelete(); }}
    >
      {/* Open: the content slides left by the two buttons' width, which sit beside it in the same row (web: 72px each). */}
      <View testID={`entry-content-${entry.id}`} className="py-2" style={open ? { transform: [{ translateX: -ACTIONS_PX }] } : undefined}>
        <View testID={`entry-main-${entry.id}`} className="flex-row items-center justify-between">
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
      {open && (
        // Full row height, flush with the right edge: it covers the slid-away content and adds no height.
        <View testID={`entry-actions-${entry.id}`} style={{ position: 'absolute', top: 0, bottom: 0, right: 0, width: ACTIONS_PX, flexDirection: 'row' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${name}`} className="w-[72px] items-center justify-center gap-0.5 bg-fork-accent-solid" onPress={onEdit}>
            <Ionicons name="pencil" size={18} color={colors['fork-on-solid']} />
            <Text className="text-xs font-semibold text-fork-on-solid">Edit</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${name}`} className="w-[72px] items-center justify-center gap-0.5 bg-fork-danger-solid" onPress={onDelete}>
            <Ionicons name="trash" size={18} color={colors['fork-on-solid']} />
            <Text className="text-xs font-semibold text-fork-on-solid">Delete</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export default function DailyLogScreen() {
  const colors = useThemeColors();
  const router = useRouter();
  // Day controls change the date param on this screen instead of pushing another one, so there is one Daily Log
  // in the stack, Back leaves it, and the profile is not fetched again for each day.
  const goToDay = (day: string) => router.setParams({ date: day });
  const { date } = useLocalSearchParams<{ date?: string }>();
  const today = getTodayDateString();
  // A missing or invalid date means today, as on the web.
  const viewed = isValidLogDate(date) ? date : today;
  const isToday = viewed === today;
  const entries = useFoodLogStore((s) => s.entries);
  const setDailyLog = useFoodLogStore((s) => s.setDailyLog);
  const addEntry = useFoodLogStore((s) => s.addEntry);
  const updateEntry = useFoodLogStore((s) => s.updateEntry);
  const removeEntry = useFoodLogStore((s) => s.removeEntry);
  const restoreEntry = useFoodLogStore((s) => s.restoreEntry);
  // The row whose Edit and Delete are revealed; only one at a time.
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<FoodLogEntry | null>(null);
  // Entries just deleted, each offered for Undo until its own window passes (stacked, as the web toasts).
  const [undos, setUndos] = useState<FoodLogEntry[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const undoTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => { const timers = undoTimers.current; return () => timers.forEach(clearTimeout); }, []);

  const dismissUndo = (id: number) => {
    clearTimeout(undoTimers.current.get(id));
    undoTimers.current.delete(id);
    setUndos((list) => list.filter((e) => e.id !== id));
  };
  const offerUndo = (entry: FoodLogEntry) => {
    dismissUndo(entry.id);
    setUndos((list) => [...list, entry]);
    undoTimers.current.set(entry.id, setTimeout(() => dismissUndo(entry.id), UNDO_WINDOW_MS));
  };

  // Deletes at once (soft-delete, no confirm), then offers Undo. Undo also takes the pantry stock again (#565).
  async function deleteEntry(entry: FoodLogEntry) {
    setActionError(null);
    removeEntry(entry.id);
    try {
      await apiDeleteFoodLogEntry(entry.id);
    } catch (err) {
      // 404: already deleted elsewhere, which is the state we wanted. Nothing to undo.
      if ((err as { status?: unknown } | null)?.status === 404) return;
      restoreEntry(entry);
      setActionError('Could not delete that entry. Please try again.');
      return;
    }
    offerUndo(entry);
  }

  async function undoDelete(entry: FoodLogEntry) {
    dismissUndo(entry.id);
    setActionError(null);
    try {
      restoreEntry(await apiRestoreFoodLogEntry(entry.id));
    } catch {
      setActionError('Could not restore that entry. Please try again.');
      offerUndo(entry);
    }
  }

  // A moved Log date takes the entry off this day.
  const saved = (entry: FoodLogEntry) => (entry.logDate === viewed ? updateEntry(entry) : removeEntry(entry.id));
  // The Meal Slot whose Add food sheet is open, or null when closed.
  const [adding, setAdding] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // Meal Slots and the goal come once per screen, not per day. If this fails the day still shows, with no
  // user slots (everything under "Other") and plain totals.
  const [profile, setProfile] = useState<Profile>({ mealSlots: [], goal: null });
  const [profileFailed, setProfileFailed] = useState(false);
  // Bumped when the network comes back, so the day (and a profile that failed) load again.
  const [reloads, setReloads] = useState(0);
  const [profileReloads, setProfileReloads] = useState(0);
  useRefetchOnReconnect(() => {
    setReloads((n) => n + 1);
    // A profile that loaded is not fetched again.
    if (profileFailed) setProfileReloads((n) => n + 1);
  });

  // A refresh (focus or pull-down) keeps the day on screen: no loading text, and a failure shows a line, not the card.
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const loadedDay = useRef<string | null>(null);
  useRefetchOnFocus(() => setReloads((n) => n + 1));

  useEffect(() => {
    // Unmounting aborts the request, so an aborted one never reaches the state setters.
    const controller = new AbortController();
    apiFetchMe(controller.signal)
      .then((me) => {
        setProfile({ mealSlots: me.mealSlots ?? [], goal: me.nutritionGoal });
        setProfileFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfileFailed(true);
      });
    return () => controller.abort();
  }, [profileReloads]);

  useEffect(() => {
    // A new day, a reconnect or unmount aborts the request still running for the old one.
    const controller = new AbortController();
    const action = `load ${viewed === getTodayDateString() ? 'today\u2019s' : 'this day\u2019s'} log`;
    apiFetchDailyLog(viewed, controller.signal)
      .then((log) => {
        setDailyLog(log);
        setLoaded({ day: viewed });
        loadedDay.current = viewed;
        setRefreshError(false);
        setRefreshing(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setRefreshing(false);
        if (loadedDay.current === viewed) {
          setRefreshError(true);
          return;
        }
        // A 401 signs the App out through the API client. HTTP errors show the server's own message; a
        // request that never got a response (offline, no connection) gets the shared network wording.
        const message = loadFailureMessage(err, action, { serverMessage: true });
        setLoaded({ day: viewed, error: message });
      });
    return () => controller.abort();
  }, [viewed, setDailyLog, reloads]);

  // Try again shows the loading text and loads the day once more; it shares the reconnect counter, so a
  // reconnect at the same moment still makes one request.
  const retry = () => {
    setLoaded(null);
    setReloads((n) => n + 1);
    if (profileFailed) setProfileReloads((n) => n + 1);
  };

  const state = loaded?.day === viewed ? loaded : null;
  const failure = state?.error ?? null;
  const ready = state !== null && failure === null;
  const total = useMemo(() => sumMacros(entries), [entries]);
  const groups = useMemo(() => groupEntriesBySlot(entries, profile.mealSlots), [entries, profile.mealSlots]);

  return (
    <View className="flex-1 bg-fork-bg">
    <ScrollView
      testID="daily-log-scroll"
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors['fork-muted']} onRefresh={() => { setRefreshing(true); setReloads((n) => n + 1); }} />}
      className="flex-1" onTouchStart={() => setOpenId(null)} onScrollBeginDrag={() => setOpenId(null)} contentContainerClassName="p-4" contentContainerStyle={failure !== null ? { flexGrow: 1 } : undefined}>
      <Text className="text-sm text-fork-muted">Food Logging</Text>
      <Text accessibilityRole="header" className="text-2xl font-bold text-fork-text">{isToday ? "Today's Log" : 'Daily Log'}</Text>
      <View className="my-3 flex-row items-center justify-between">
        <Pressable accessibilityRole="button" accessibilityLabel="Previous day" className="px-4 py-2" onPress={() => goToDay(addDaysToLogDate(viewed, -1))}>
          <Text className="text-xl text-fork-accent-text">{'‹'}</Text>
        </Pressable>
        <Text className="text-base font-semibold text-fork-text">{formatLogDay(viewed)}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Next day" className="px-4 py-2" onPress={() => goToDay(addDaysToLogDate(viewed, 1))}>
          <Text className="text-xl text-fork-accent-text">{'›'}</Text>
        </Pressable>
      </View>
      {!isToday && (
        <Pressable accessibilityRole="button" className="mb-3 self-start" onPress={() => goToDay(today)}>
          <Text className="text-fork-accent-text">Back to today</Text>
        </Pressable>
      )}

      {ready && refreshError && <Text accessibilityRole="alert" className="mb-3 text-fork-danger-text">{REFRESH_FAILED}</Text>}
      {state === null && <Text className="text-fork-muted">{`Loading ${isToday ? 'today’s' : 'this day’s'} log…`}</Text>}
      {failure !== null && <LoadFailure title={`Couldn't load ${isToday ? "today's" : "this day's"} log`} message={failure} onRetry={retry} />}
      {ready && (
        <>
          <TotalsCarousel total={total} goal={profile.goal} />
          {entries.length === 0 && (
            <Text className="mb-3 text-fork-muted">
              {isToday ? 'Nothing logged yet today.' : `Nothing logged on ${formatLogDay(viewed)}.`}
            </Text>
          )}
          {groups.map((group) => (
            <View key={`${group.kind}:${group.label}`} className="mb-4">
              <Text accessibilityRole="header" className="mb-1 text-lg font-semibold text-fork-text">{group.label}</Text>
              {group.entries.map((e) => (
                <EntryRow key={e.id} entry={e} open={openId === e.id} onOpenChange={(o) => setOpenId(o ? e.id : null)} onEdit={() => { setOpenId(null); setEditing(e); }} onDelete={() => { setOpenId(null); deleteEntry(e); }} />
              ))}
              {group.kind === 'slot' && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Add food to ${group.label}`} className="min-h-[44px] justify-center border-t border-fork-border" onPress={() => setAdding(group.label)}>
                  <Text className="text-base text-fork-accent-text">+ Add food</Text>
                </Pressable>
              )}
            </View>
          ))}
        </>
      )}
    </ScrollView>
    {/* Outside the scrolling list so an Undo is on screen wherever the deleted row was. */}
    <View className="px-4 pb-2">
      {actionError !== null && <Text accessibilityRole="alert" className="mt-2 text-fork-danger-text">{actionError}</Text>}
      {undos.map((undo) => (
        <View key={undo.id} className="mt-2 flex-row items-center justify-between rounded border border-fork-border bg-fork-panel px-3">
          <Text className="flex-1 text-fork-text">{`Deleted ${entryName(undo)} · ${formatAmountWithUnit(undo.amount, undo.unit)}`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Undo" className="min-h-[44px] justify-center pl-3" onPress={() => undoDelete(undo)}>
            <Text className="text-base font-semibold text-fork-accent-text">Undo</Text>
          </Pressable>
        </View>
      ))}
    </View>
      <EditLogEntrySheet entry={editing} slots={profile.mealSlots} onClose={() => setEditing(null)} onSaved={saved} onDelete={deleteEntry} />
      <AddFoodSheet visible={adding !== null} slot={adding ?? ''} slots={profile.mealSlots} logDate={viewed} onClose={() => setAdding(null)} onLogged={addEntry} />
    </View>
  );
}
