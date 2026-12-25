import { useEffect, useRef, useState } from 'react';
import { NUMBER_MAX_LENGTH, SEARCH_MAX_LENGTH } from '@/lib/inputLimits';
import { Keyboard, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { apiSearchLoggables } from '@forkful/core/lib/api/foodLog';
import { apiCreatePantryItem } from '@forkful/core/lib/api/pantry';
import { ApiError } from '@forkful/core/lib/api/errors';
import type { Food } from '@forkful/core/types/Food';
import type { LoggableSearchResult } from '@forkful/core/types/FoodLogEntry';
import type { FillLevel } from '@forkful/core/types/PantryItem';
import { formatDisplayDate } from '@forkful/core/utils/dateHelpers';
import { estimateForLevel, fillLevelLabel } from '@forkful/core/utils/fillLevel';
import { DISPLAY_RESULTS, MIN_CATALOG_SEARCH_LENGTH } from '@forkful/core/utils/logSearch';
import { allowedUnitsForFood, getUnitLabel } from '@forkful/core/utils/unitConversion';

import { LoadFailure, loadFailureMessage } from '@/components/LoadFailure';
import { OfflineBanner } from '@/components/OfflineBanner';
import { PickerField } from '@/components/PickerField';
import { SaveButton } from '@/components/SaveButton';
import { useThemeColors } from '@/theme/ThemeProvider';

type Props = { visible: boolean; onClose: () => void; onAdded: () => void };
type TrackBy = 'exact' | 'level';

const LEVELS: readonly FillLevel[] = ['full', 'partially_used', 'almost_empty'];
const DEBOUNCE_MS = 300;
// Chips share their row evenly.
const CHIP = { minHeight: 44, flex: 1 };

// A Food the User already stocks sits only in the search's pantry bucket (and may also be Suggested), so all three
// are read. Pantry rows only lend their Food: nothing is linked or deducted. Products and Prepared Meals are skipped.
function foodsOf(r: LoggableSearchResult): Food[] {
  const all = [...r.pantry.map((p) => p.food), ...r.suggested.map((s) => s.food), ...r.foods];
  return all.filter((f, i): f is Food => f !== null && all.findIndex((o) => o?.id === f.id) === i);
}

// A calendar date as the API takes it (YYYY-MM-DD), from the picked local date.
const pad = (n: number) => String(n).padStart(2, '0');
const toDateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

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
      <Text className={`text-center text-sm font-semibold ${selected ? 'text-fork-on-solid' : 'text-fork-text'}`}>{label}</Text>
    </Pressable>
  );
}

/** Search a Food, set its amount and unit, track it exactly or by Fill Level, optionally set an expiry, and add it (web: Pantry Store page). */
export function PantryAddSheet({ visible, onClose, onAdded }: Props) {
  const colors = useThemeColors();
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState<Food[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [food, setFood] = useState<Food | null>(null);
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('');
  const [trackBy, setTrackBy] = useState<TrackBy>('exact');
  const [level, setLevel] = useState<FillLevel>('full');
  const [expiry, setExpiry] = useState<Date | null>(null);
  // The picker is open but no date is chosen yet: the expiry stays unset until the User picks one.
  const [pickingExpiry, setPickingExpiry] = useState(false);
  const [openWheel, setOpenWheel] = useState<'unit' | 'level' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const keyboardUp = keyboardHeight > 0;
  // Set synchronously so a double tap cannot send two requests before `saving` re-renders.
  const inFlight = useRef(false);

  // The decimal pad has no Done key, so a Done button sits above the keyboard and the Save bar lifts with it.
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  // A fresh sheet each time it opens.
  useEffect(() => {
    if (!visible) return;
    setQuery(''); setFoods(null); setFood(null); setTrackBy('exact'); setLevel('full');
    setExpiry(null); setPickingExpiry(false); setOpenWheel(null); setError(null);
  }, [visible]);

  // Debounced search of the library, the same one the Log sheet uses; only Foods are offered here.
  useEffect(() => {
    const q = query.trim();
    if (!visible || q.length < MIN_CATALOG_SEARCH_LENGTH) { setFoods(null); setSearchError(null); return; }
    const controller = new AbortController();
    setFoods(null);
    setSearchError(null);
    const timer = setTimeout(() => {
      apiSearchLoggables(q, controller.signal)
        .then((r) => { if (!controller.signal.aborted) setFoods(foodsOf(r)); })
        .catch((err: unknown) => { if (!controller.signal.aborted) setSearchError(loadFailureMessage(err, 'search foods')); });
    }, DEBOUNCE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [visible, query, attempt]);

  function choose(next: Food) {
    const units = allowedUnitsForFood(next);
    setFood(next);
    setUnit(next.servingUnit && units.includes(next.servingUnit) ? next.servingUnit : units[0]);
    setAmount('1');
    setError(null);
  }
  function toggleWheel(which: 'unit' | 'level') {
    Keyboard.dismiss();
    setOpenWheel((cur) => (cur === which ? null : which));
  }

  const qty = amount.trim() === '' ? NaN : Number(amount);
  const validAmount = Number.isFinite(qty) && qty > 0;

  async function save() {
    if (!food || !validAmount || !unit || inFlight.current) return;
    inFlight.current = true;
    setOpenWheel(null);
    setSaving(true);
    setError(null);
    try {
      await apiCreatePantryItem({
        sourceType: 'food',
        foodId: food.id,
        originalSizeAmount: qty,
        originalSizeUnit: unit,
        // A level saves its estimate as the current size, like the web form (ADR-0038).
        ...(trackBy === 'level' ? { fillLevel: level, currentSizeAmount: estimateForLevel(qty, level) } : { currentSizeAmount: qty }),
        currentSizeUnit: unit,
        expirationDate: expiry ? toDateString(expiry) : null,
      });
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError && err.kind === 'invalid' ? err.message : 'Could not add that. Please try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const trimmed = query.trim().length;
  const results = foods?.slice(0, DISPLAY_RESULTS) ?? [];
  const byLevel = trackBy === 'level';
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View className="flex-1 bg-fork-bg">
        <OfflineBanner />
        <View className="flex-row items-center justify-between border-b border-fork-border px-4 py-3">
          <Text accessibilityRole="header" className="text-lg font-bold text-fork-text">Add to pantry</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose} className="min-h-[44px] justify-center px-2">
            <Text className="text-base text-fork-accent-text">Cancel</Text>
          </Pressable>
        </View>
        {food === null ? (
          <View className="flex-1 p-4">
            <TextInput
              accessibilityLabel="Search foods"
              maxLength={SEARCH_MAX_LENGTH}
              autoCorrect={false}
              className="rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
              onChangeText={setQuery}
              placeholder="Search foods…"
              placeholderTextColor={colors['fork-muted']}
              returnKeyType="search"
              value={query}
            />
            <ScrollView className="mt-3 flex-1" keyboardShouldPersistTaps="always">
              {trimmed < MIN_CATALOG_SEARCH_LENGTH && <Text className="text-fork-muted">Type to search</Text>}
              {searchError !== null && <LoadFailure title="Couldn't search foods" message={searchError} onRetry={() => setAttempt((n) => n + 1)} />}
              {searchError === null && foods === null && trimmed >= MIN_CATALOG_SEARCH_LENGTH && <Text className="text-fork-muted">Searching…</Text>}
              {foods !== null && results.length === 0 && <Text className="text-fork-muted">No foods found. Try another search.</Text>}
              {results.map((f) => (
                <Pressable key={f.id} accessibilityRole="button" onPress={() => choose(f)} className="min-h-[44px] justify-center border-t border-fork-border py-2">
                  <Text className="text-base text-fork-text">{f.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : (
          <>
            <ScrollView className="flex-1" contentContainerClassName="p-4" keyboardShouldPersistTaps="always">
              <Pressable accessibilityRole="button" onPress={() => setFood(null)} className="mb-2 min-h-[44px] justify-center self-start">
                <Text className="text-base text-fork-accent-text">← Back to search</Text>
              </Pressable>
              <Text className="text-xl font-semibold text-fork-text">{food.name}</Text>
              <Text className="mt-4 text-sm text-fork-muted">Track by</Text>
              <View className="mt-1 flex-row items-stretch gap-2">
                <Choice label="Exact" selected={!byLevel} onPress={() => setTrackBy('exact')} />
                <Choice label="Fill level" selected={byLevel} onPress={() => { setTrackBy('level'); setOpenWheel(null); }} />
              </View>
              <Text className="mt-4 text-sm text-fork-muted">{byLevel ? 'Original size' : 'Amount'}</Text>
              <TextInput
                accessibilityLabel={byLevel ? 'Original size' : 'Amount'}
                maxLength={NUMBER_MAX_LENGTH}
                className="mt-1 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
                keyboardType="decimal-pad"
                onChangeText={setAmount}
                onFocus={() => setOpenWheel(null)}
                value={amount}
              />
              <PickerField label="Unit" value={unit} open={openWheel === 'unit'} onToggle={() => toggleWheel('unit')} onChange={setUnit} options={allowedUnitsForFood(food).map((u) => ({ label: getUnitLabel(u), value: u }))} />
              {byLevel && (
                <PickerField label="Level" value={level} open={openWheel === 'level'} onToggle={() => toggleWheel('level')} onChange={(v) => setLevel(v as FillLevel)} options={LEVELS.map((l) => ({ label: fillLevelLabel(l), value: l }))} />
              )}
              {!pickingExpiry ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Add expiry date" onPress={() => { Keyboard.dismiss(); setOpenWheel(null); setPickingExpiry(true); }} className="mt-3 min-h-[44px] justify-center self-start">
                  <Text className="text-base text-fork-accent-text">Add expiry date</Text>
                </Pressable>
              ) : (
                <View className="mt-3">
                  <View className="min-h-[44px] flex-row items-center justify-between">
                    <Text className="text-base text-fork-text">{expiry ? `Expires ${formatDisplayDate(expiry)}` : 'No expiry date chosen'}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Clear expiry date" onPress={() => { setExpiry(null); setPickingExpiry(false); }} className="min-h-[44px] justify-center px-2">
                      <Text className="text-base text-fork-accent-text">Clear</Text>
                    </Pressable>
                  </View>
                  <DateTimePicker value={expiry ?? new Date()} mode="date" display="inline" onValueChange={(_e, d) => setExpiry(d)} />
                </View>
              )}
            </ScrollView>
            <View testID="save-bar" className="border-t border-fork-border p-4" style={Platform.OS === 'ios' && keyboardUp ? { paddingBottom: keyboardHeight + 8 } : undefined}>
              {error !== null && <Text accessibilityRole="alert" className="mb-2 text-fork-danger-text">{error}</Text>}
              {keyboardUp && (
                <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={Keyboard.dismiss} className="mb-2 min-h-[44px] justify-center self-end">
                  <Text className="text-base font-semibold text-fork-accent-text">Done</Text>
                </Pressable>
              )}
              <SaveButton label={saving ? 'Saving…' : 'Save'} onPress={save} disabled={saving || !validAmount || !unit} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}
