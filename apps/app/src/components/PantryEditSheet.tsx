import { useEffect, useRef, useState } from 'react';
import { NUMBER_MAX_LENGTH } from '@/lib/inputLimits';
import { Keyboard, Modal, PixelRatio, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { ApiError } from '@forkful/core/lib/api/errors';
import { apiDeletePantryItem, apiUpdatePantryItem, apiUpdatePantryItemWithCleared, type UpdatePantryItemData } from '@forkful/core/lib/api/pantry';
import type { FillLevel, PantryItem } from '@forkful/core/types/PantryItem';
import { formatDisplayDate, utcDateToCalendarValue } from '@forkful/core/utils/dateHelpers';
import { estimateForLevel, fillLevelLabel, suggestLevelForSizes } from '@forkful/core/utils/fillLevel';
import { itemDisplayName } from '@forkful/core/utils/pantryItemName';
import { allowedUnitsForFood, getUnitLabel } from '@forkful/core/utils/unitConversion';

import { OfflineBanner } from '@/components/OfflineBanner';
import { PickerField } from '@/components/PickerField';
import { SaveButton } from '@/components/SaveButton';

type Props = {
  item: PantryItem | null;
  onClose: () => void;
  /** The item was changed (saved, frozen or thawed): reload the list. */
  onChanged: () => void;
  /** The item left the pantry, so the list can offer Undo. `used` is true for Use it up. */
  onRemoved: (item: PantryItem, used: boolean) => void;
};

const LEVELS: readonly FillLevel[] = ['full', 'partially_used', 'almost_empty'];
const pad = (n: number) => String(n).padStart(2, '0');
// A calendar date as the API takes it (YYYY-MM-DD), from the picked local date.
const toDateString = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// From this text scale the three actions stack, so none of their labels breaks mid-word.
const STACK_ACTIONS_FROM = 1.3;
// Chips share their row evenly.
const CHIP = { minHeight: 44, flex: 1 };
const ACTION = 'min-h-[44px] flex-1 items-center justify-center rounded-full border border-fork-border bg-fork-panel px-2';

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

/** Edit a Pantry Item: amount and unit (Exact) or Fill Level and original size, expiry; Freeze or Thaw, Use it up, Remove (web: Pantry edit page). */
export function PantryEditSheet({ item, onClose, onChanged, onRemoved }: Props) {
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState('');
  const [original, setOriginal] = useState('');
  const [level, setLevel] = useState<FillLevel>('full');
  const [trackBy, setTrackBy] = useState<'exact' | 'level'>('exact');
  const [expiry, setExpiry] = useState<Date | null>(null);
  const [pickingExpiry, setPickingExpiry] = useState(false);
  const [openWheel, setOpenWheel] = useState<'unit' | 'level' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set synchronously so a double tap cannot send two requests before `busy` re-renders.
  const inFlight = useRef(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const keyboardUp = keyboardHeight > 0;

  // The decimal pad has no Done key, so a Done button sits above the keyboard and the Save bar lifts with it (as the add sheet).
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    if (!item) return;
    setAmount(String(item.currentSize.size));
    setUnit(item.currentSize.unit ?? '');
    setOriginal(String(item.originalSize.size));
    setLevel(item.fillLevel ?? 'full');
    setTrackBy(item.fillLevel ? 'level' : 'exact');
    setExpiry(item.expirationDate ? utcDateToCalendarValue(new Date(item.expirationDate)) : null);
    setPickingExpiry(false); setOpenWheel(null); setError(null);
  }, [item]);

  if (!item) return <Modal visible={false} />;
  const byLevel = trackBy === 'level';
  const origUnit = item.originalSize.unit ?? '';
  const source = item.food ?? item.product;
  const units = source ? allowedUnitsForFood(source) : [];
  if (unit && !units.includes(unit)) units.unshift(unit);
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
  const valid = byLevel ? num(original) > 0 : num(amount) > 0;
  const originalChanged = num(original) !== item.originalSize.size;
  // The level keeps the item's own amount only while neither it nor the original size has been touched.
  const levelUntouched = level === item.fillLevel && !originalChanged;

  // As web's edit page: Exact to Fill level suggests the level from the share left; Fill level to Exact
  // prefills the estimate (in the original unit) unless the item's own amount still applies.
  function switchTrack(next: 'exact' | 'level') {
    if (next === trackBy) return;
    setOpenWheel(null);
    if (next === 'level') {
      const suggested = suggestLevelForSizes({ size: num(amount) || 0, unit }, { size: num(original) || 0, unit: origUnit });
      setLevel(suggested === 'empty' ? 'almost_empty' : suggested);
    } else if (levelUntouched) {
      setAmount(String(item!.currentSize.size)); setUnit(item!.currentSize.unit ?? '');
    } else {
      setAmount(String(estimateForLevel(num(original) || 0, level))); setUnit(origUnit);
    }
    setTrackBy(next);
  }

  // One write at a time; a failure keeps the sheet open with a message.
  async function run(act: () => Promise<void>, failure: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setOpenWheel(null);
    setBusy(true);
    setError(null);
    try {
      await act();
    } catch (err) {
      setError(err instanceof ApiError && err.kind === 'invalid' ? err.message : failure);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const done = () => { onChanged(); onClose(); };

  const save = () => run(async () => {
    const size = { currentSizeAmount: num(amount), currentSizeUnit: unit };
    // A typed amount is kept for a level only when it fits the original size; otherwise the level sets it.
    const fits = num(amount) > 0 && unit === origUnit && num(amount) <= num(original);
    const tracking: UpdatePantryItemData = !byLevel
      ? { ...size, ...(item.fillLevel ? { fillLevel: null } : {}) }
      : item.fillLevel
        ? (levelUntouched ? {} : { fillLevel: level, currentSizeUnit: origUnit })
        : { fillLevel: level, ...(fits ? size : { currentSizeUnit: origUnit }) };
    await apiUpdatePantryItem(item.id, { originalSizeAmount: num(original), originalSizeUnit: origUnit, ...tracking, expirationDate: expiry ? toDateString(expiry) : null });
    done();
  }, 'Could not save that. Please try again.');
  const freeze = () => run(async () => {
    await apiUpdatePantryItem(item.id, { frozenDate: item.frozenDate ? null : new Date().toISOString() });
    done();
  }, 'Could not freeze that. Please try again.');
  // Size 0 uses an item up: the server removes it, and Undo restores it.
  const useUp = () => run(async () => {
    await apiUpdatePantryItemWithCleared(item.id, { currentSizeAmount: 0 });
    onRemoved(item, true);
    onClose();
  }, 'Could not use that up. Please try again.');
  const remove = () => run(async () => {
    await apiDeletePantryItem(item.id);
    onRemoved(item, false);
    onClose();
  }, 'Could not remove that. Please try again.');
  function toggleWheel(which: 'unit' | 'level') {
    Keyboard.dismiss();
    setOpenWheel((cur) => (cur === which ? null : which));
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View className="flex-1 bg-fork-bg">
        <OfflineBanner />
        <View className="flex-row items-center justify-between gap-2 border-b border-fork-border px-4 py-3">
          <Text testID="edit-header-title" accessibilityRole="header" style={{ flexShrink: 1 }} className="text-lg font-bold text-fork-text">Edit pantry item</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose} style={{ flexShrink: 0 }} className="min-h-[44px] justify-center px-2">
            <Text className="text-base text-fork-accent-text">Cancel</Text>
          </Pressable>
        </View>
        <ScrollView className="flex-1" contentContainerClassName="p-4" keyboardShouldPersistTaps="always">
          <Text className="text-xl font-semibold text-fork-text">{itemDisplayName(item)}</Text>
          {item.sourceType !== 'recipe' && (
            <>
              <Text className="mt-4 text-sm text-fork-muted">Track by</Text>
              <View className="mt-1 flex-row items-stretch gap-2">
                <Choice label="Exact" selected={!byLevel} onPress={() => switchTrack('exact')} />
                <Choice label="Fill level" selected={byLevel} onPress={() => switchTrack('level')} />
              </View>
            </>
          )}
          {byLevel ? (
            <>
              <Text className="mt-4 text-sm text-fork-muted">Original size</Text>
              <TextInput accessibilityLabel="Original size" maxLength={NUMBER_MAX_LENGTH} className="mt-1 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text" keyboardType="decimal-pad" onChangeText={setOriginal} onFocus={() => setOpenWheel(null)} value={original} />
              <PickerField label="Level" value={level} open={openWheel === 'level'} onToggle={() => toggleWheel('level')} onChange={(v) => setLevel(v as FillLevel)} options={LEVELS.map((l) => ({ label: fillLevelLabel(l), value: l }))} />
            </>
          ) : (
            <>
              <Text className="mt-4 text-sm text-fork-muted">Amount</Text>
              <TextInput accessibilityLabel="Amount" maxLength={NUMBER_MAX_LENGTH} className="mt-1 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text" keyboardType="decimal-pad" onChangeText={setAmount} onFocus={() => setOpenWheel(null)} value={amount} />
              {units.length > 1 && <PickerField label="Unit" value={unit} open={openWheel === 'unit'} onToggle={() => toggleWheel('unit')} onChange={setUnit} options={units.map((u) => ({ label: getUnitLabel(u), value: u }))} />}
            </>
          )}
          <View className="mt-3 min-h-[44px] flex-row items-center justify-between">
            <Text className="flex-1 text-base text-fork-text">{expiry ? `Expires ${formatDisplayDate(expiry)}` : 'No expiration'}</Text>
            {pickingExpiry ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear expiry date" onPress={() => { setExpiry(null); setPickingExpiry(false); }} className="min-h-[44px] justify-center px-2">
                <Text className="text-base text-fork-accent-text">Clear</Text>
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={expiry ? 'Change expiry date' : 'Add expiry date'} onPress={() => { Keyboard.dismiss(); setOpenWheel(null); setPickingExpiry(true); }} className="min-h-[44px] justify-center px-2">
                <Text className="text-base text-fork-accent-text">{expiry ? 'Change' : 'Add'}</Text>
              </Pressable>
            )}
          </View>
          {pickingExpiry && <DateTimePicker value={expiry ?? new Date()} mode="date" display="inline" onValueChange={(_e, d) => setExpiry(d)} />}
          <View testID="edit-actions" className="mt-4 items-stretch gap-2" style={{ flexDirection: PixelRatio.getFontScale() > STACK_ACTIONS_FROM ? 'column' : 'row' }}>
            <Pressable accessibilityRole="button" accessibilityLabel={item.frozenDate ? 'Thaw' : 'Freeze'} disabled={busy} onPress={freeze} className={ACTION}>
              <Text className="text-center text-sm font-semibold text-fork-text">{item.frozenDate ? 'Thaw' : 'Freeze'}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Use it up" disabled={busy} onPress={useUp} className={ACTION}>
              <Text className="text-center text-sm font-semibold text-fork-text">Use it up</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Remove" disabled={busy} onPress={remove} className={ACTION}>
              <Text className="text-center text-sm font-semibold text-fork-danger-text">Remove</Text>
            </Pressable>
          </View>
        </ScrollView>
        <View testID="save-bar" className="border-t border-fork-border p-4" style={Platform.OS === 'ios' ? { paddingBottom: keyboardUp ? keyboardHeight + 8 : 24 } : undefined}>
          {error !== null && <Text accessibilityRole="alert" className="mb-2 text-fork-danger-text">{error}</Text>}
          {keyboardUp && (
            <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={() => Keyboard.dismiss()} className="mb-2 min-h-[44px] justify-center self-end">
              <Text className="text-base font-semibold text-fork-accent-text">Done</Text>
            </Pressable>
          )}
          <SaveButton label={busy ? 'Saving…' : 'Save'} onPress={save} disabled={busy || !valid} />
        </View>
      </View>
    </Modal>
  );
}
