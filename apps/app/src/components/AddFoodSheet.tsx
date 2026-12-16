import { useEffect, useRef, useState } from 'react';
import { Keyboard, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { isUnauthorizedError } from '@forkful/core/lib/api/errors';
import { apiCreateFoodLogEntry, apiSearchLoggables } from '@forkful/core/lib/api/foodLog';
import type { Food } from '@forkful/core/types/Food';
import type { FoodLogEntry, LoggableSearchResult, LoggableSuggestion, Macros } from '@forkful/core/types/FoodLogEntry';
import type { Product } from '@forkful/core/types/Product';
import { ESTIMATE_FIELDS, estimateFromInputs, toInputs } from '@forkful/core/utils/estimatedMacros';
import { macrosFor, unitResolvesForFood } from '@forkful/core/utils/foodNutrition';
import { DISPLAY_RESULTS, MIN_CATALOG_SEARCH_LENGTH } from '@forkful/core/utils/logSearch';
import { round2 } from '@forkful/core/utils/number';
import { lastEnteredNote } from '@forkful/core/utils/pantryLogNote';
import { allowedUnitsForFood, getUnitLabel } from '@forkful/core/utils/unitConversion';
import { getTodayDateString } from '@forkful/core/utils/dateHelpers';

import { LoadFailure, loadFailureMessage } from '@/components/LoadFailure';
import { OfflineBanner } from '@/components/OfflineBanner';
import { SaveButton } from '@/components/SaveButton';
import { PickerField } from '@/components/PickerField';
import { useThemeColors } from '@/theme/ThemeProvider';

type Props = {
  visible: boolean;
  /** The Meal Slot the sheet was opened from; preselected in the picker. */
  slot: string;
  /** The user's Meal Slots, for the picker. */
  slots: string[];
  logDate: string;
  onClose: () => void;
  onLogged: (entry: FoodLogEntry) => void;
};

type Pick = { food: Food; product?: undefined } | { product: Product; food?: undefined };

// A Product only offers its own Measurements (its Serving Definition unit when it has none), as on the web.
function unitsFor(pick: Pick): string[] {
  if (pick.food) return allowedUnitsForFood(pick.food);
  const units = pick.product.measurements.map((m) => m.unit).filter(Boolean);
  return units.length > 0 ? units : [pick.product.servingUnit || 'serving'];
}

const DEBOUNCE_MS = 300;
const nameOf = (p: Pick) => (p.food ?? p.product).name;

function Row({ name, note, onPress }: { name: string; note?: string | null; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="min-h-[44px] justify-center border-t border-fork-border py-2">
      <Text className="text-base text-fork-text">{name}</Text>
      {note ? <Text className="text-sm text-fork-muted">{note}</Text> : null}
    </Pressable>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="mb-3">
      {title ? <Text accessibilityRole="header" className="mb-1 text-sm font-semibold uppercase text-fork-muted">{title}</Text> : null}
      {children}
    </View>
  );
}

/** Search a Food or Product, pick it, set amount, unit and Meal Slot, and log it (web: LogFoodDialog). */
export function AddFoodSheet({ visible, slot: launchSlot, slots, logDate, onClose, onLogged }: Props) {
  const colors = useThemeColors();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<LoggableSearchResult | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pick, setPick] = useState<Pick | null>(null);
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('');
  const [slot, setSlot] = useState(launchSlot);
  const [estimating, setEstimating] = useState(false);
  const [estimateText, setEstimateText] = useState<Record<keyof Macros, string>>(toInputs(null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openWheel, setOpenWheel] = useState<'unit' | 'slot' | null>(null);
  // The keyboard's height on iOS. A pageSheet Modal is not full height, so KeyboardAvoidingView miscounts it;
  // padding the Save bar by the real height keeps Save above the keyboard.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const keyboardUp = keyboardHeight > 0;
  // Set synchronously so a double tap cannot send two requests before `saving` re-renders.
  const inFlight = useRef(false);
  const searchAbort = useRef<AbortController | null>(null);

  // Show a Done button above the keyboard: the decimal pad has no Done key of its own.
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);

  function toggleWheel(which: 'unit' | 'slot') {
    Keyboard.dismiss();
    setOpenWheel((cur) => (cur === which ? null : which));
  }

  // A fresh sheet each time it opens.
  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setFound(null);
    setPick(null);
    setSlot(launchSlot);
    setError(null);
    setOpenWheel(null);
    // launchSlot is read only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // One debounced search for Suggested, Foods and Products. A newer query, a retry or closing aborts the one
  // still running, so a stale answer never lands.
  useEffect(() => {
    if (!visible) return;
    const q = query.trim();
    const controller = new AbortController();
    searchAbort.current = controller;
    setFound(null);
    setSearchError(null);
    const timer = setTimeout(() => {
      apiSearchLoggables(q, controller.signal, launchSlot)
        .then((result) => { if (!controller.signal.aborted) setFound(result); })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) setSearchError(loadFailureMessage(err, 'search foods'));
        });
    }, q ? DEBOUNCE_MS : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [visible, query, attempt, launchSlot]);

  function choose(next: Pick, last?: { amount: number; unit: string | null }) {
    searchAbort.current?.abort();
    const units = unitsFor(next);
    const useLast = last?.unit != null && last.amount > 0 && units.includes(last.unit);
    setPick(next);
    setUnit(useLast ? last.unit! : units[0]);
    setAmount(useLast ? String(last.amount) : '1');
    setEstimating(false);
    setError(null);
    setOpenWheel(null);
  }
  const chooseSuggestion = (row: LoggableSuggestion) => choose(row.product ? { product: row.product } : { food: row.food! }, { amount: row.lastAmount, unit: row.lastUnit });

  const source = pick?.food ?? pick?.product ?? null;
  const qty = amount.trim() === '' ? NaN : Number(amount);
  const validAmount = Number.isFinite(qty) && qty > 0;
  const calories = source && validAmount ? macrosFor(source, qty, unit)?.calories ?? null : null;
  // Nutrition that cannot be computed: this unit has no weight or volume for the Food.
  const needsEstimate = source !== null && !unitResolvesForFood(source, unit);
  const estimate = estimating && needsEstimate ? estimateFromInputs(estimateText) : null;

  async function save() {
    if (!pick || !validAmount || !unit || inFlight.current) return;
    inFlight.current = true;
    setOpenWheel(null);
    setSaving(true);
    setError(null);
    try {
      const entry = await apiCreateFoodLogEntry({
        ...(pick.product ? { sourceType: 'product' as const, productId: pick.product.id } : { foodId: pick.food.id }),
        amount: qty, unit, logDate, mealSlot: slot, ...(estimate ? { estimatedMacros: estimate } : {}),
      });
      onLogged(entry);
      onClose();
    } catch (err) {
      setError(isUnauthorizedError(err) ? 'Please sign in to log food.' : 'Could not log that. Please try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const trimmed = query.trim().length;
  const hasResults = found !== null && (found.suggested.length > 0 || found.foods.length > 0 || found.products.length > 0);
  const groups = found ? [found.suggested.length > 0, found.foods.length > 0, found.products.length > 0].filter(Boolean).length : 0;
  const today = getTodayDateString();

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View className="flex-1 bg-fork-bg">
        <OfflineBanner />
        <View className="flex-row items-center justify-between border-b border-fork-border px-4 py-3">
          <Text accessibilityRole="header" className="text-lg font-bold text-fork-text">{`Add to ${slot}`}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose} className="min-h-[44px] justify-center px-2">
            <Text className="text-base text-fork-accent-text">Cancel</Text>
          </Pressable>
        </View>
        {pick === null ? (
          <View className="flex-1 p-4">
            <TextInput
              accessibilityLabel="Search foods"
              autoCorrect={false}
              className="rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
              onChangeText={setQuery}
              placeholder="Search foods…"
              placeholderTextColor={colors['fork-muted']}
              returnKeyType="search"
              value={query}
            />
            <ScrollView className="mt-3 flex-1" keyboardShouldPersistTaps="always">
              {((trimmed > 0 && trimmed < MIN_CATALOG_SEARCH_LENGTH) || (trimmed === 0 && found !== null && !hasResults)) && <Text className="mb-2 text-fork-muted">Type to search</Text>}
              {searchError !== null && <LoadFailure title="Couldn't search foods" message={searchError} onRetry={() => setAttempt((n) => n + 1)} />}
              {searchError === null && found === null && trimmed > 0 && <Text className="text-fork-muted">Searching…</Text>}
              {found !== null && !hasResults && trimmed >= MIN_CATALOG_SEARCH_LENGTH && <Text className="text-fork-muted">No foods found. Try another search.</Text>}
              {found !== null && found.suggested.length > 0 && (
                <Group title={`Suggested for ${launchSlot}`}>
                  {found.suggested.map((row) => (
                    <Row key={`${row.product ? 'p' : 'f'}${(row.product ?? row.food)!.id}`} name={row.name} note={lastEnteredNote(row.lastAmount, row.lastUnit, row.lastLogDate, today)} onPress={() => chooseSuggestion(row)} />
                  ))}
                </Group>
              )}
              {found !== null && found.foods.length > 0 && (
                <Group title={groups > 1 ? 'Foods' : ''}>
                  {found.foods.slice(0, DISPLAY_RESULTS).map((food) => (
                    <Row key={food.id} name={food.name} note={`${food.calories ?? 0} cal · P ${food.protein ?? 0}g · C ${food.carbs ?? 0}g · F ${food.fat ?? 0}g`} onPress={() => choose({ food })} />
                  ))}
                  {found.foods.length > DISPLAY_RESULTS && <Text className="mt-1 text-sm text-fork-muted">{`Showing the top ${DISPLAY_RESULTS}. Refine your search to narrow the list.`}</Text>}
                </Group>
              )}
              {found !== null && found.products.length > 0 && (
                <Group title="Products">
                  {found.products.slice(0, DISPLAY_RESULTS).map((product) => (
                    <Row key={product.id} name={product.name} note={`${product.calories ?? 0} cal · P ${product.protein ?? 0}g · C ${product.carbs ?? 0}g · F ${product.fat ?? 0}g`} onPress={() => choose({ product })} />
                  ))}
                </Group>
              )}
            </ScrollView>
          </View>
        ) : (
          <>
            <ScrollView className="flex-1" contentContainerClassName="p-4" keyboardShouldPersistTaps="always">
              <Pressable accessibilityRole="button" onPress={() => setPick(null)} className="mb-2 min-h-[44px] justify-center self-start">
                <Text className="text-base text-fork-accent-text">← Back to search</Text>
              </Pressable>
              <Text className="text-xl font-semibold text-fork-text">{nameOf(pick)}</Text>
              <Text className="mt-4 text-sm text-fork-muted">Amount</Text>
              <TextInput
                accessibilityLabel="Amount"
                className="mt-1 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
                keyboardType="decimal-pad"
                onChangeText={setAmount}
                onFocus={() => setOpenWheel(null)}
                value={amount}
              />
              {calories !== null && <Text testID="calorie-line" className="mt-1 text-sm text-fork-muted">{`${round2(calories)} kcal`}</Text>}
              <PickerField label="Unit" value={unit} open={openWheel === 'unit'} onToggle={() => toggleWheel('unit')} onChange={setUnit} options={unitsFor(pick).map((u) => ({ label: getUnitLabel(u), value: u }))} />
              {needsEstimate && (
                <View className="mt-3">
                  <Text accessibilityRole="alert" className="text-fork-warning-text">We cannot calculate calories for this unit.</Text>
                  {!estimating ? (
                    <Pressable accessibilityRole="button" onPress={() => { setEstimateText(toInputs(null)); setEstimating(true); }} className="mt-2 min-h-[44px] justify-center self-start">
                      <Text className="text-base text-fork-accent-text">Add your own estimate</Text>
                    </Pressable>
                  ) : (
                    <View className="mt-2">
                      <Text className="mb-1 text-sm font-semibold text-fork-text">Estimate nutrition for this entry</Text>
                      {ESTIMATE_FIELDS.map(({ key, label }) => (
                        <View key={key} className="mb-2">
                          <Text className="text-sm text-fork-muted">{label}</Text>
                          <TextInput
                            accessibilityLabel={label}
                            className="rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
                            keyboardType="decimal-pad"
                            onChangeText={(v) => setEstimateText((prev) => ({ ...prev, [key]: v }))}
                            value={estimateText[key]}
                          />
                        </View>
                      ))}
                      <Text className="text-sm text-fork-muted">Calories are required; blank macros count as 0. Your Food is not changed.</Text>
                      <Pressable accessibilityRole="button" onPress={() => setEstimating(false)} className="min-h-[44px] justify-center self-start">
                        <Text className="text-base text-fork-accent-text">Skip estimate</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              )}
              {slots.length > 0 && (
                <PickerField label="Meal slot" value={slot} open={openWheel === 'slot'} onToggle={() => toggleWheel('slot')} onChange={setSlot} options={slots.map((s) => ({ label: s, value: s }))} />
              )}
            </ScrollView>
            <View testID="save-bar" className="border-t border-fork-border p-4" style={Platform.OS === 'ios' && keyboardUp ? { paddingBottom: keyboardHeight + 8 } : undefined}>
              {error !== null && <Text accessibilityRole="alert" className="mb-2 text-fork-danger-text">{error}</Text>}
              {keyboardUp && (
                <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={Keyboard.dismiss} className="mb-2 min-h-[44px] justify-center self-end">
                  <Text className="text-base font-semibold text-fork-accent-text">Done</Text>
                </Pressable>
              )}
              <SaveButton label={saving ? 'Saving…' : 'Save'} onPress={save} disabled={saving || !validAmount || !unit || (needsEstimate && estimating && estimate === null)} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}
