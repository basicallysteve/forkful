import { useEffect, useMemo, useRef, useState } from 'react';
import { SEARCH_MAX_LENGTH } from '@/lib/inputLimits';
import { Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { apiFetchPantryItems, apiRestorePantryItem, apiUpdatePantryItem } from '@forkful/core/lib/api/pantry';
import { usePantryStore } from '@forkful/core/stores/pantry';
import type { FillLevel, PantryItem, PantryItemStatus } from '@forkful/core/types/PantryItem';
import { formatUtcDisplayDate } from '@forkful/core/utils/dateHelpers';
import { fillLevelLabel } from '@forkful/core/utils/fillLevel';
import { itemDisplayName } from '@forkful/core/utils/pantryItemName';
import { round2 } from '@forkful/core/utils/number';
import { formatAmountWithUnit } from '@forkful/core/utils/unitConversion';
import { LoadFailure, loadFailureMessage } from '@/components/LoadFailure';
import { PantryAddSheet } from '@/components/PantryAddSheet';
import { PantryEditSheet } from '@/components/PantryEditSheet';
import { useRefetchOnReconnect } from '@/lib/online';
import { REFRESH_FAILED, useRefetchOnFocus } from '@/lib/refetchOnFocus';
import { useThemeColors } from '@/theme/ThemeProvider';

type StatusFilter = 'all' | PantryItemStatus;
type Sort = 'expiration' | 'name';

const STATUS_FILTERS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'good', label: 'Good' },
  { value: 'expiring-soon', label: 'Expiring soon' },
  { value: 'expired', label: 'Expired' },
];
const SORTS: readonly { value: Sort; label: string }[] = [
  { value: 'expiration', label: 'Expiration' },
  { value: 'name', label: 'Name' },
];
const STATUS_LABEL: Record<PantryItemStatus, string> = { good: 'Good', 'expiring-soon': 'Expiring soon', expired: 'Expired' };
// Dot colours as on the web Status Legend; the label always sits beside the dot, so colour is never the only cue.
const DOT: Record<PantryItemStatus | 'frozen' | 'prepared', string> = {
  good: 'bg-fork-success', 'expiring-soon': 'bg-fork-warning', expired: 'bg-fork-danger', frozen: 'bg-fork-info', prepared: 'bg-fork-neutral-dot',
};
// Filled segments of the level gauge.
const LEVEL_SEGMENTS: Record<FillLevel, number> = { full: 3, partially_used: 2, almost_empty: 1 };
const TARGET = { minHeight: 44 };
// How long the Undo bar stays up after a removal (as the Log tab). The removal is already saved (soft-deleted).
const UNDO_WINDOW_MS = 6000;
// `restored` is set once the restore call succeeded, so a retry redoes only the size write.
type Undo = { item: PantryItem; used: boolean; restored?: boolean };
// Chips share their row evenly.
const CHIP = { minHeight: 44, flex: 1 };

function Dot({ kind, label }: { kind: keyof typeof DOT; label: string }) {
  return (
    <View className="mr-3 flex-row items-center">
      <View className={`mr-1.5 h-2.5 w-2.5 rounded-full ${DOT[kind]}`} />
      <Text className="text-sm text-fork-text">{label}</Text>
    </View>
  );
}

function Gauge({ level }: { level: FillLevel }) {
  return (
    <View className="flex-row items-center">
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="mr-2 flex-row">
        {[1, 2, 3].map((n) => (
          <View key={n} className={`mr-0.5 h-3 w-2 rounded-sm border border-fork-border ${n <= LEVEL_SEGMENTS[level] ? 'bg-fork-accent-solid' : 'bg-fork-panel'}`} />
        ))}
      </View>
      <Text className="text-sm text-fork-muted">{fillLevelLabel(level)}</Text>
    </View>
  );
}

function Row({ item, onPress }: { item: PantryItem; onPress: () => void }) {
  const size = (s: PantryItem['originalSize']) => formatAmountWithUnit(round2(s.size), s.unit);
  return (
    <Pressable accessibilityRole="button" testID={`pantry-row-${item.id}`} onPress={onPress} className="min-h-[44px] border-t border-fork-border py-3">
      <Text testID="pantry-name" className="text-base font-semibold text-fork-text">{itemDisplayName(item)}</Text>
      <View className="mt-1">
        {item.fillLevel ? <Gauge level={item.fillLevel} /> : <Text className="text-sm text-fork-muted">{`${size(item.currentSize)} / ${size(item.originalSize)}`}</Text>}
      </View>
      <View className="mt-1 flex-row flex-wrap items-center">
        <Dot kind={item.status} label={STATUS_LABEL[item.status]} />
        {item.frozenDate && <Dot kind="frozen" label="Frozen" />}
        {item.sourceType === 'recipe' && <Dot kind="prepared" label="Prepared" />}
        <Text className="text-sm text-fork-muted">{item.expirationDate ? `Expires ${formatUtcDisplayDate(new Date(item.expirationDate))}` : 'No expiration'}</Text>
      </View>
    </Pressable>
  );
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={CHIP}
      className={`items-center justify-center rounded-full border px-1 ${selected ? 'border-fork-accent-solid bg-fork-accent-solid' : 'border-fork-border bg-fork-panel'}`}
      onPress={onPress}
    >
      <Text className={`text-center text-xs font-semibold ${selected ? 'text-fork-on-solid' : 'text-fork-text'}`}>{label}</Text>
    </Pressable>
  );
}

// No expiration sorts last; ties fall back to the name.
function sortItems(list: PantryItem[], sort: Sort): PantryItem[] {
  const byName = (a: PantryItem, b: PantryItem) => itemDisplayName(a).localeCompare(itemDisplayName(b));
  const time = (i: PantryItem) => (i.expirationDate ? new Date(i.expirationDate).getTime() : Infinity);
  return [...list].sort(sort === 'name' ? byName : (a, b) => (time(a) === time(b) ? byName(a, b) : time(a) < time(b) ? -1 : 1));
}

export default function PantryScreen() {
  const colors = useThemeColors();
  const items = usePantryStore((s) => s.items);
  const setItems = usePantryStore((s) => s.setItems);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<Sort>('expiration');
  const [loaded, setLoaded] = useState<{ error?: string } | null>(null);
  const [reloads, setReloads] = useState(0);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PantryItem | null>(null);
  // Items just removed or used up, each offered for Undo until its own window passes.
  const [undos, setUndos] = useState<Undo[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const undoTimers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => { const timers = undoTimers.current; return () => timers.forEach(clearTimeout); }, []);
  // A refresh (focus or pull-down) keeps the list on screen: no loading text, and a failure shows a line, not the card.
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const hasLoaded = useRef(false);
  useRefetchOnReconnect(() => setReloads((n) => n + 1));
  useRefetchOnFocus(() => setReloads((n) => n + 1));

  useEffect(() => {
    // Unmounting or a reload aborts the request still running, so an aborted one never reaches the state setters.
    const controller = new AbortController();
    apiFetchPantryItems({}, controller.signal)
      .then((list) => {
        setItems(list);
        setLoaded({});
        hasLoaded.current = true;
        setRefreshError(false);
        setRefreshing(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setRefreshing(false);
        if (hasLoaded.current) setRefreshError(true);
        else setLoaded({ error: loadFailureMessage(err, 'load your pantry', { serverMessage: true }) });
      });
    return () => controller.abort();
  }, [setItems, reloads]);

  const reload = () => setReloads((n) => n + 1);
  const dismissUndo = (id: number) => {
    clearTimeout(undoTimers.current.get(id));
    undoTimers.current.delete(id);
    setUndos((list) => list.filter((u) => u.item.id !== id));
  };
  const offerUndo = (undo: Undo) => {
    dismissUndo(undo.item.id);
    setUndos((list) => [...list, undo]);
    undoTimers.current.set(undo.item.id, setTimeout(() => dismissUndo(undo.item.id), UNDO_WINDOW_MS));
  };
  const removed = (item: PantryItem, used: boolean) => { setActionError(null); offerUndo({ item, used }); reload(); };
  // Restore brings a used-up item back at size 0, so its old size is put back too.
  async function undo({ item, used, restored }: Undo) {
    dismissUndo(item.id);
    setActionError(null);
    let didRestore = restored === true;
    try {
      if (!didRestore) {
        await apiRestorePantryItem(item.id);
        didRestore = true;
      }
      if (used) await apiUpdatePantryItem(item.id, { currentSizeAmount: item.currentSize.size, currentSizeUnit: item.currentSize.unit });
      reload();
    } catch {
      setActionError(`Could not restore ${itemDisplayName(item)}. Please try again.`);
      offerUndo({ item, used, restored: didRestore });
      // The item is back in the pantry (at size 0) when only the size write failed, so show it.
      if (didRestore) reload();
    }
  }

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sortItems(items.filter((i) => (status === 'all' || i.status === status) && itemDisplayName(i).toLowerCase().includes(term)), sort);
  }, [items, search, status, sort]);

  const failure = loaded?.error ?? null;
  return (
    <View className="flex-1 bg-fork-bg">
    <ScrollView
      testID="pantry-scroll"
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors['fork-muted']} onRefresh={() => { setRefreshing(true); reload(); }} />}
      className="flex-1 bg-fork-bg" contentContainerClassName="p-4" contentContainerStyle={failure !== null ? { flexGrow: 1 } : undefined} keyboardShouldPersistTaps="handled">
      <View className="flex-row items-center justify-between">
        <Text accessibilityRole="header" className="text-2xl font-bold text-fork-text">Pantry</Text>
        {failure === null && loaded !== null && (
          <Pressable accessibilityRole="button" accessibilityLabel="Add pantry item" onPress={() => setAdding(true)} style={TARGET} className="justify-center rounded-full bg-fork-accent-solid px-5">
            <Text className="text-base font-semibold text-fork-on-solid">Add</Text>
          </Pressable>
        )}
      </View>
      {refreshError && <Text accessibilityRole="alert" className="mt-2 text-fork-danger-text">{REFRESH_FAILED}</Text>}
      {failure !== null ? (
        <LoadFailure title="Could not load your pantry" message={failure} onRetry={() => { setLoaded(null); setReloads((n) => n + 1); }} />
      ) : loaded === null ? (
        <Text className="mt-4 text-fork-muted">Loading your pantry…</Text>
      ) : items.length === 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Add your first item" onPress={() => setAdding(true)} style={TARGET} className="mt-6 items-center justify-center">
          <Text className="text-lg text-fork-accent-text">Add your first item</Text>
        </Pressable>
      ) : (
        <>
          <TextInput
            accessibilityLabel="Search pantry"
            maxLength={SEARCH_MAX_LENGTH}
            placeholder="Search pantry"
            placeholderTextColor={colors['fork-muted']}
            value={search}
            onChangeText={setSearch}
            autoCorrect={false}
            style={TARGET}
            className="mt-3 rounded border border-fork-border bg-fork-panel px-3 text-base text-fork-text"
          />
          <View testID="pantry-status-chips" className="mt-2 flex-row items-stretch gap-2">
            {STATUS_FILTERS.map((f) => <Choice key={f.value} label={f.label} selected={status === f.value} onPress={() => setStatus(f.value)} />)}
          </View>
          <View className="mt-2 flex-row items-center gap-2">
            <Text className="text-sm text-fork-muted">Sort by</Text>
            <View testID="pantry-sort-chips" className="flex-1 flex-row items-stretch gap-2">
              {SORTS.map((s) => <Choice key={s.value} label={s.label} selected={sort === s.value} onPress={() => setSort(s.value)} />)}
            </View>
          </View>
          <View className="mt-2">
            {shown.length === 0 ? <Text className="py-6 text-center text-fork-muted">No items match</Text> : shown.map((i) => <Row key={i.id} item={i} onPress={() => setEditing(i)} />)}
          </View>
        </>
      )}
      <PantryAddSheet visible={adding} onClose={() => setAdding(false)} onAdded={reload} />
      <PantryEditSheet item={editing} onClose={() => setEditing(null)} onChanged={reload} onRemoved={removed} />
    </ScrollView>
    {/* Outside the scrolling list so an Undo is on screen wherever the removed row was. */}
    <View className="bg-fork-bg px-4 pb-2">
      {actionError !== null && <Text accessibilityRole="alert" className="mt-2 text-fork-danger-text">{actionError}</Text>}
      {undos.map((u) => (
        <View key={u.item.id} className="mt-2 flex-row items-center justify-between rounded border border-fork-border bg-fork-panel px-3">
          <Text className="flex-1 text-fork-text">{u.used ? `${itemDisplayName(u.item)} used up` : `Removed ${itemDisplayName(u.item)}`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Undo" className="min-h-[44px] justify-center pl-3" onPress={() => undo(u)}>
            <Text className="text-base font-semibold text-fork-accent-text">Undo</Text>
          </Pressable>
        </View>
      ))}
    </View>
    </View>
  );
}
