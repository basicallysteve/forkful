import { useEffect, useMemo, useRef, useState } from 'react';
import { NUMBER_MAX_LENGTH } from '@/lib/inputLimits';
import { Keyboard, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { ApiError, isUnauthorizedError } from '@forkful/core/lib/api/errors';
import { apiUpdateFoodLogEntry } from '@forkful/core/lib/api/foodLog';
import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry';
import type { FoodLogEntry } from '@forkful/core/types/FoodLogEntry';
import { addDaysToLogDate, formatLogDay } from '@forkful/core/utils/dateHelpers';
import type { PantryItem } from '@forkful/core/types/PantryItem';
import { MAX_LOG_AMOUNT, planPantryChange, roundedMacrosFor } from '@forkful/core/utils/logEntryEdit';
import { round2 } from '@forkful/core/utils/number';
import { allowedUnitsForFood, getUnitLabel } from '@forkful/core/utils/unitConversion';

import { OfflineBanner } from '@/components/OfflineBanner';
import { PickerField } from '@/components/PickerField';
import { SaveButton } from '@/components/SaveButton';

type Props = {
  /** The entry being edited; null keeps the sheet closed. */
  entry: FoodLogEntry | null;
  slots: string[];
  onClose: () => void;
  onSaved: (entry: FoodLogEntry) => void;
  onDelete: (entry: FoodLogEntry) => void;
};

// The date wheel offers a month either side of the entry's day.
const DATE_RANGE_DAYS = 30;

// A 4xx shows the server's own message (for example the 404 when the entry was already deleted).
function saveFailureText(err: unknown): string {
  if (isUnauthorizedError(err)) return 'Please sign in to save this change.';
  if (err instanceof ApiError && (err.kind === 'not_found' || err.kind === 'invalid')) return err.message;
  return 'Could not save this change. Please try again.';
}

/** Edit an entry's amount, unit, Meal Slot and Log date (web: EditLogEntryDialog, minus its confirm step). */
export function EditLogEntrySheet({ entry, ...rest }: Props) {
  // Keyed by entry so each edit starts from that entry's own values.
  return (
    <Modal visible={entry !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={rest.onClose}>
      {entry && <EditForm key={entry.id} entry={entry} {...rest} />}
    </Modal>
  );
}

function EditForm({ entry, slots, onClose, onSaved, onDelete }: Props & { entry: FoodLogEntry }) {
  const name = entry.nameSnapshot ?? entry.food?.name ?? entry.product?.name ?? 'Deleted food';
  // The live Food or Product whose nutrition a changed amount uses; null once it was deleted.
  const source = entry.food ?? entry.product;
  const [amount, setAmount] = useState(String(entry.amount));
  const [unit, setUnit] = useState(entry.unit ?? '');
  const [slot, setSlot] = useState(entry.mealSlot);
  const [logDate, setLogDate] = useState(entry.logDate);
  const [openWheel, setOpenWheel] = useState<'unit' | 'slot' | 'date' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Same Save-bar handling as AddFoodSheet: a pageSheet Modal is not full height, so pad by the real keyboard height.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const keyboardUp = keyboardHeight > 0;
  const inFlight = useRef(false);

  // The Pantry Item the entry took from: undefined while loading, null when gone or unreadable (then nothing moves).
  const [pantry, setPantry] = useState<PantryItem | null | undefined>(entry.pantryItemId == null ? null : undefined);
  useEffect(() => {
    if (entry.pantryItemId == null) return;
    let live = true;
    apiFetchPantryItems().then(
      (items) => { if (live) setPantry(items.find((i) => i.id === entry.pantryItemId) ?? null); },
      () => { if (live) setPantry(null); },
    );
    return () => { live = false; };
  }, [entry.pantryItemId]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const toggleWheel = (which: 'unit' | 'slot' | 'date') => {
    Keyboard.dismiss();
    setOpenWheel((cur) => (cur === which ? null : which));
  };

  const qty = amount.trim() === '' ? NaN : Number(amount);
  const validAmount = Number.isFinite(qty) && qty > 0 && qty <= MAX_LOG_AMOUNT;
  const calories = source && validAmount ? roundedMacrosFor(source, qty, unit)?.calories ?? null : null;
  const changed = qty !== entry.amount || unit !== (entry.unit ?? '') || slot !== entry.mealSlot || logDate !== entry.logDate;

  const measureChanged = qty !== entry.amount || unit !== (entry.unit ?? '');
  // As on web, the pantry moves only for an Exact-tracked item when the new amount converts to its unit with a nonzero difference.
  const pantryUnit = pantry && pantry.fillLevel == null ? pantry.currentSize?.unit : undefined;
  const plan = source && pantryUnit && validAmount && measureChanged
    ? planPantryChange(source, { amount: entry.amount, unit: entry.unit ?? '' }, { amount: qty, unit }, { amount: pantry!.currentSize.size, unit: pantryUnit })
    : null;
  const pantryLoading = pantry === undefined && measureChanged;

  const unitOptions = useMemo(() => {
    const own = source ? allowedUnitsForFood(source) : [];
    return [...new Set([entry.unit ?? '', ...own])].filter(Boolean).map((u) => ({ label: getUnitLabel(u), value: u }));
  }, [source, entry.unit]);
  const slotOptions = (slots.includes(entry.mealSlot) ? slots : [entry.mealSlot, ...slots]).map((s) => ({ label: s, value: s }));
  const dateOptions = useMemo(
    () => Array.from({ length: 2 * DATE_RANGE_DAYS + 1 }, (_, i) => addDaysToLogDate(entry.logDate, i - DATE_RANGE_DAYS)).map((d) => ({ label: formatLogDay(d), value: d })),
    [entry.logDate],
  );

  async function save() {
    if (!validAmount || !changed || inFlight.current) return;
    inFlight.current = true;
    setOpenWheel(null);
    setSaving(true);
    setError(null);
    try {
      const saved = await apiUpdateFoodLogEntry(entry.id, {
        ...(qty !== entry.amount ? { amount: qty } : {}),
        ...(unit !== (entry.unit ?? '') ? { unit } : {}),
        ...(slot !== entry.mealSlot ? { mealSlot: slot } : {}),
        ...(logDate !== entry.logDate ? { logDate } : {}),
        // As on web (its checkbox defaults on): also move the Pantry Item's stock.
        ...(plan && plan.delta !== 0 ? { updatePantry: true } : {}),
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(saveFailureText(err));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <View className="flex-1 bg-fork-bg">
      <OfflineBanner />
      <View className="flex-row items-center justify-between border-b border-fork-border px-4 py-3">
        <Text accessibilityRole="header" className="text-lg font-bold text-fork-text">Edit entry</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose} className="min-h-[44px] justify-center px-2">
          <Text className="text-base text-fork-accent-text">Cancel</Text>
        </Pressable>
      </View>
      <ScrollView className="flex-1" contentContainerClassName="p-4" keyboardShouldPersistTaps="always">
        <Text className="text-xl font-semibold text-fork-text">{name}</Text>
        <Text className="mt-4 text-sm text-fork-muted">Amount</Text>
        <TextInput
          accessibilityLabel="Amount"
          maxLength={NUMBER_MAX_LENGTH}
          className="mt-1 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
          keyboardType="decimal-pad"
          onChangeText={setAmount}
          onFocus={() => setOpenWheel(null)}
          value={amount}
        />
        {calories !== null && <Text testID="calorie-line" className="mt-1 text-sm text-fork-muted">{`${round2(calories)} kcal`}</Text>}
        <PickerField label="Unit" value={unit} open={openWheel === 'unit'} onToggle={() => toggleWheel('unit')} onChange={setUnit} options={unitOptions} />
        <PickerField label="Meal slot" value={slot} open={openWheel === 'slot'} onToggle={() => toggleWheel('slot')} onChange={setSlot} options={slotOptions} />
        <PickerField label="Log date" value={logDate} open={openWheel === 'date'} onToggle={() => toggleWheel('date')} onChange={setLogDate} options={dateOptions} />
        <Text className="mt-4 text-sm text-fork-muted">To change the food itself, delete this entry and log it again.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Delete" onPress={() => { onClose(); onDelete(entry); }} disabled={saving} className="mt-4 min-h-[44px] justify-center self-start">
          <Text className="text-base text-fork-danger-text">Delete</Text>
        </Pressable>
      </ScrollView>
      <View testID="save-bar" className="border-t border-fork-border p-4" style={Platform.OS === 'ios' && keyboardUp ? { paddingBottom: keyboardHeight + 8 } : undefined}>
        {error !== null && <Text accessibilityRole="alert" className="mb-2 text-fork-danger-text">{error}</Text>}
        {keyboardUp && (
          <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={Keyboard.dismiss} className="mb-2 min-h-[44px] justify-center self-end">
            <Text className="text-base font-semibold text-fork-accent-text">Done</Text>
          </Pressable>
        )}
        <SaveButton label={saving ? 'Saving…' : 'Save'} onPress={save} disabled={saving || !validAmount || !changed || pantryLoading} />
      </View>
    </View>
  );
}
