import { useEffect, useRef, useState } from 'react';
import { NUMBER_MAX_LENGTH, SEARCH_MAX_LENGTH } from '@/lib/inputLimits';
import { Keyboard, Modal, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { ApiError, isUnauthorizedError } from '@forkful/core/lib/api/errors';
import { apiCreateFoodLogEntry, apiSearchLoggables } from '@forkful/core/lib/api/foodLog';
import type { Food } from '@forkful/core/types/Food';
import type { FoodLogEntry, LoggablePantryItem, LoggableSearchResult, LoggableSuggestion, Macros } from '@forkful/core/types/FoodLogEntry';
import type { Product } from '@forkful/core/types/Product';
import { ESTIMATE_FIELDS, estimateFromInputs, toInputs } from '@forkful/core/utils/estimatedMacros';
import { macrosFor, unitResolvesForFood } from '@forkful/core/utils/foodNutrition';
import { DISPLAY_RESULTS, MIN_CATALOG_SEARCH_LENGTH } from '@forkful/core/utils/logSearch';
import { round2 } from '@forkful/core/utils/number';
import { convertFoodAmount, unitsForPantryItem, unitsForProduct } from '@forkful/core/utils/convertFoodAmount';
import { lastEnteredNote, pantryExpiryNote, pantryLeftText } from '@forkful/core/utils/pantryLogNote';
import { parseRemaining } from '@forkful/core/utils/pantryRemaining';
import { allowedUnitsForFood, formatAmountWithUnit, getUnitLabel } from '@forkful/core/utils/unitConversion';
import { getTodayDateString } from '@forkful/core/utils/dateHelpers';

import { LoadFailure, loadFailureMessage } from '@/components/LoadFailure';
import { OfflineBanner } from '@/components/OfflineBanner';
import { SaveButton } from '@/components/SaveButton';
import { PickerField } from '@/components/PickerField';
import { useScrollInputIntoView } from '@/lib/useScrollInputIntoView';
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

// A Product only offers its own Measurements (see unitsForProduct).
function unitsFor(pick: Pick): string[] {
  if (pick.food) return allowedUnitsForFood(pick.food);
  return unitsForProduct(pick.product);
}

const DEBOUNCE_MS = 300;
const nameOf = (p: Pick) => (p.food ?? p.product).name;

// While taking from the pantry: the pantry unit's whole family plus the source's own units that convert to it.
function pantryUnitsFor(row: LoggablePantryItem | null, pick: Pick | null): string[] {
  const source = pick?.food ?? pick?.product;
  return row?.unit && source ? unitsForPantryItem(source, row.unit) : [];
}

type OverAmount = { amountLeft: number; unit: string | null };
const REMAINING_MAX_LENGTH = 12;

/** Radio row: at least 44pt tall, wraps at large text sizes. */
function Radio({ label, checked, onPress, children }: { label: string; checked: boolean; onPress: () => void; children?: React.ReactNode }) {
  return (
    <View className="min-h-[44px] flex-row flex-wrap items-center gap-2">
      <Pressable accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked }} onPress={onPress} className="min-h-[44px] shrink flex-row items-center gap-2 py-1">
        <View className="h-5 w-5 items-center justify-center rounded-full border-2 border-fork-warning-text">
          {checked && <View className="h-2.5 w-2.5 rounded-full bg-fork-warning-text" />}
        </View>
        <Text className="shrink text-base text-fork-warning-text">{label}</Text>
      </Pressable>
      {children}
    </View>
  );
}

/** Shown when a log takes more than the Pantry Item holds: used it all up, or how much is still left (web: OverAmountPrompt). */
function OverAmountPrompt({ over, choice, value, onChoice, onValue, fieldProps }: { over: OverAmount; choice: 'all' | 'some'; value: string; onChoice: (c: 'all' | 'some') => void; onValue: (v: string) => void; fieldProps: ReturnType<typeof useScrollInputIntoView>['fieldProps'] }) {
  const amountLeft = fieldProps('amountLeft', { layoutOf: 'prompt' });
  const unitWord = formatAmountWithUnit(2, over.unit).split(' ').slice(1).join(' ');
  const some = choice === 'some';
  return (
    <View testID="over-amount-prompt" onLayout={fieldProps('prompt').onLayout} className="mt-2 rounded border border-fork-warning-border bg-fork-warning-bg p-3" accessibilityRole="alert">
      <Text className="text-base font-semibold text-fork-warning-text">{`Only ${pantryLeftText(over.amountLeft, over.unit).replace(/ left$/, '')} left.`}</Text>
      {some && value.trim() !== '' && parseRemaining(value, over.amountLeft) === null && (
        <Text accessibilityRole="alert" className="mt-1 text-sm text-fork-warning-text">{`Enter an amount from 0 to ${over.amountLeft}.`}</Text>
      )}
      <Radio label="I used it all up" checked={!some} onPress={() => onChoice('all')} />
      <Radio label="I still have some left:" checked={some} onPress={() => onChoice('some')}>
        <TextInput
          accessibilityLabel="Amount left"
          className="min-h-[44px] min-w-[72px] rounded border border-fork-border bg-fork-panel px-3 text-base text-fork-text"
          editable={some}
          keyboardType="decimal-pad"
          maxFontSizeMultiplier={2}
          maxLength={REMAINING_MAX_LENGTH}
          {...amountLeft}
          onChangeText={onValue}
          value={value}
        />
        <Text className="text-base text-fork-warning-text">{unitWord}</Text>
      </Radio>
    </View>
  );
}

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
  // The In your pantry row the pick came from, and whether to take from it (ticked by default, as on the web).
  const [pantryPick, setPantryPick] = useState<LoggablePantryItem | null>(null);
  const [takeFromPantry, setTakeFromPantry] = useState(false);
  // A Prepared Meal from In your pantry: logged in servings, always taken from the pantry.
  const [meal, setMeal] = useState<LoggablePantryItem | null>(null);
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('');
  const [slot, setSlot] = useState(launchSlot);
  const [estimating, setEstimating] = useState(false);
  const [estimateText, setEstimateText] = useState<Record<keyof Macros, string>>(toInputs(null));
  // The over-amount prompt's answer: used it all up (default), or how much is still left.
  const [remainingChoice, setRemainingChoice] = useState<'all' | 'some'>('all');
  const [remainingText, setRemainingText] = useState('');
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
    setPantryPick(null);
    setMeal(null);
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
    setPantryPick(null);
    setMeal(null);
    setUnit(useLast ? last.unit! : units[0]);
    setAmount(useLast ? String(last.amount) : '1');
    setEstimating(false);
    setError(null);
    setOpenWheel(null);
  }
  // A stocked suggestion is picked like its pantry row (Take from pantry ticked), as on web (issue 799).
  const chooseSuggestion = (row: LoggableSuggestion) => {
    const last = row.lastAmount > 0 ? { amount: row.lastAmount, unit: row.lastUnit } : undefined;
    if (row.pantry && choosePantry(row.pantry, last)) return;
    choose(row.product ? { product: row.product } : { food: row.food! }, last);
  };

  // A row from In your pantry: Take from pantry starts ticked when a unit converts to the item's unit.
  // `last` (a suggestion's latest entry) prefills the amount when its unit is offered, or converts into the pantry
  // unit when it is not. Returns false when nothing converts, so a suggestion falls back to a plain pick.
  function choosePantry(row: LoggablePantryItem, last?: { amount: number; unit: string | null }): boolean {
    if (row.preparedMeal) {
      searchAbort.current?.abort();
      setPick(null);
      setPantryPick(null);
      setMeal(row);
      setUnit('serving');
      setAmount('1');
      setEstimating(false);
      setError(null);
      setOpenWheel(null);
      return true;
    }
    const next: Pick = row.product ? { product: row.product } : { food: row.food! };
    const convertible = pantryUnitsFor(row, next);
    if (last && convertible.length === 0) return false;
    choose(next);
    setPantryPick(row);
    setTakeFromPantry(convertible.length > 0);
    if (convertible.length > 0) setUnit(convertible[0]);
    if (last?.unit && last.amount > 0) {
      if (convertible.includes(last.unit)) {
        setUnit(last.unit);
        setAmount(String(last.amount));
      } else if (row.unit) {
        const src = next.food ?? next.product!;
        // A standard unit with its own gramsPerUnit calibration (cup = 150 g) converts through it when Density is missing.
        const gramsPer = src.measurements.find((m) => m.unit === last.unit)?.gramsPerUnit;
        const converted = convertFoodAmount(src, last.amount, last.unit, row.unit)
          ?? (gramsPer && gramsPer > 0 ? convertFoodAmount(src, last.amount * gramsPer, 'g', row.unit) : null);
        if (converted !== null && converted > 0) {
          setUnit(row.unit);
          setAmount(String(Math.round(converted * 100) / 100));
        }
      }
    }
    return true;
  }
  const backToSearch = () => { setPick(null); setPantryPick(null); setMeal(null); };

  const source = pick?.food ?? pick?.product ?? null;
  const convertible = pantryUnitsFor(pantryPick, pick);
  const taking = pantryPick !== null && takeFromPantry;
  const units = pick ? (taking ? convertible : unitsFor(pick)) : [];
  function toggleTake(on: boolean) {
    setTakeFromPantry(on);
    const next = on ? convertible : pick ? unitsFor(pick) : [];
    if (!next.includes(unit)) setUnit(next[0]);
  }
  const qty = amount.trim() === '' ? NaN : Number(amount);
  const validAmount = Number.isFinite(qty) && qty > 0;
  const calories = meal?.preparedMeal ? (validAmount ? meal.preparedMeal.perServing.calories * qty : null) : source && validAmount ? macrosFor(source, qty, unit)?.calories ?? null : null;
  // Taking more than the item holds asks how much is left. Not for a Fill Level item or an unconvertible unit.
  const overAmount: OverAmount | null = (() => {
    if (!validAmount) return null;
    if (meal) return qty > meal.amountLeft ? { amountLeft: meal.amountLeft, unit: meal.unit } : null;
    if (!pantryPick || !taking || pantryPick.fillLevel || !source || !pantryPick.unit) return null;
    const inPantryUnit = convertFoodAmount(source, qty, unit, pantryPick.unit);
    return inPantryUnit !== null && inPantryUnit > pantryPick.amountLeft ? { amountLeft: pantryPick.amountLeft, unit: pantryPick.unit } : null;
  })();
  const isOver = overAmount !== null;
  // Focused amount fields scroll above the keyboard and Done bar; also when the keyboard opens or the prompt appears.
  const { scrollRef, fieldProps, scrollViewProps } = useScrollInputIntoView({ keyboardHeight, layoutKey: isOver });
  const amountField = fieldProps('amount');
  // When the amount no longer goes over what is left, the answer starts again.
  useEffect(() => {
    if (!isOver) { setRemainingChoice('all'); setRemainingText(''); }
  }, [isOver]);
  const stillLeft = overAmount && remainingChoice === 'some' ? parseRemaining(remainingText, overAmount.amountLeft) : null;
  const remainingBlocked = overAmount !== null && remainingChoice === 'some' && stillLeft === null;
  // Nutrition that cannot be computed: this unit has no weight or volume for the Food.
  const needsEstimate = meal ? meal.preparedMeal?.nutritionStatus === 'incomplete' : source !== null && !unitResolvesForFood(source, unit);
  const estimate = estimating && needsEstimate ? estimateFromInputs(estimateText) : null;

  async function save() {
    if ((!pick && !meal) || !validAmount || !unit || remainingBlocked || inFlight.current) return;
    inFlight.current = true;
    setOpenWheel(null);
    setSaving(true);
    setError(null);
    try {
      const entry = await apiCreateFoodLogEntry({
        ...(meal ? { sourceType: 'prepared_meal' as const, pantryItemId: meal.pantryItemId }
          : pick!.product ? { sourceType: 'product' as const, productId: pick!.product.id } : { foodId: pick!.food!.id }),
        ...(pantryPick && takeFromPantry ? { pantryItemId: pantryPick.pantryItemId } : {}),
        ...(stillLeft !== null ? { pantryRemainingAmount: stillLeft } : {}),
        amount: qty, unit, logDate, mealSlot: slot, ...(estimate ? { estimatedMacros: estimate } : {}),
      });
      onLogged(entry);
      onClose();
    } catch (err) {
      // A rejected save (4xx) carries the server's own words; anything else gets the generic line.
      setError(isUnauthorizedError(err) ? 'Please sign in to log food.' : err instanceof ApiError && err.kind === 'invalid' ? err.message : 'Could not log that. Please try again.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const trimmed = query.trim().length;
  const hasResults = found !== null && (found.suggested.length > 0 || found.pantry.length > 0 || found.foods.length > 0 || found.products.length > 0);
  const groups = found ? [found.suggested.length > 0, found.pantry.length > 0, found.foods.length > 0, found.products.length > 0].filter(Boolean).length : 0;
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
        {pick === null && meal === null ? (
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
              {found !== null && found.pantry.length > 0 && (
                <Group title="In your pantry">
                  {found.pantry.slice(0, DISPLAY_RESULTS).map((row) => {
                    const expiry = pantryExpiryNote(row.expirationDate, row.frozen, new Date());
                    const per = row.preparedMeal ? `${round2(row.preparedMeal.perServing.calories)} kcal per serving${row.preparedMeal.nutritionStatus === 'incomplete' ? ' (partial)' : ''} · ` : '';
                    return <Row key={row.pantryItemId} name={row.name} note={`${per}${pantryLeftText(row.amountLeft, row.unit, row.fillLevel)}${expiry ? ` · ${expiry}` : ''}`} onPress={() => choosePantry(row)} />;
                  })}
                  {found.pantry.length > DISPLAY_RESULTS && <Text className="mt-1 text-sm text-fork-muted">{`Showing the top ${DISPLAY_RESULTS}. Refine your search to narrow the list.`}</Text>}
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
            <ScrollView ref={scrollRef} {...scrollViewProps} className="flex-1" contentContainerClassName="p-4" keyboardShouldPersistTaps="always">
              <Pressable accessibilityRole="button" onPress={backToSearch} className="mb-2 min-h-[44px] justify-center self-start">
                <Text className="text-base text-fork-accent-text">← Back to search</Text>
              </Pressable>
              <Text className="text-xl font-semibold text-fork-text">{meal ? meal.name : nameOf(pick!)}</Text>
              <Text className="mt-4 text-sm text-fork-muted">Amount</Text>
              <TextInput
                accessibilityLabel="Amount"
                maxLength={NUMBER_MAX_LENGTH}
                className="mt-1 rounded border border-fork-border bg-fork-panel p-3 text-base text-fork-text"
                keyboardType="decimal-pad"
                onChangeText={setAmount}
                {...amountField}
                onFocus={() => { setOpenWheel(null); amountField.onFocus(); }}
                value={amount}
              />
              {calories !== null && <Text testID="calorie-line" className="mt-1 text-sm text-fork-muted">{`${round2(calories)} kcal`}</Text>}
              {meal ? (
                <Text className="mt-3 text-base text-fork-text">{qty === 1 ? 'serving' : 'servings'}</Text>
              ) : (
                <PickerField label="Unit" value={unit} open={openWheel === 'unit'} onToggle={() => toggleWheel('unit')} onChange={setUnit} options={units.map((u) => ({ label: getUnitLabel(u), value: u }))} />
              )}
              {meal && <Text className="mt-1 text-sm text-fork-muted">{`${pantryLeftText(meal.amountLeft, meal.unit)} in your pantry`}</Text>}
              {needsEstimate && (
                <View className="mt-3">
                  <Text accessibilityRole="alert" className="text-fork-warning-text">{meal ? 'Some ingredients have no calories, so this is a partial count.' : 'We cannot calculate calories for this unit.'}</Text>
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
                            maxLength={NUMBER_MAX_LENGTH}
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
              {pantryPick && convertible.length > 0 && (
                <View className="mt-3 min-h-[44px] flex-row items-center justify-between gap-3">
                  <Text className="flex-1 text-base text-fork-text">{`Take from pantry: ${pantryPick.name}, ${pantryLeftText(pantryPick.amountLeft, pantryPick.unit, pantryPick.fillLevel)}`}</Text>
                  <Switch
                    accessibilityLabel={`Take from pantry: ${pantryPick.name}, ${pantryLeftText(pantryPick.amountLeft, pantryPick.unit, pantryPick.fillLevel)}`}
                    value={takeFromPantry}
                    onValueChange={toggleTake}
                    trackColor={{ false: colors['fork-border'], true: colors['fork-accent-solid'] }}
                  />
                </View>
              )}
              {overAmount !== null && <OverAmountPrompt over={overAmount} choice={remainingChoice} value={remainingText} onChoice={setRemainingChoice} onValue={setRemainingText} fieldProps={fieldProps} />}
            </ScrollView>
            <View testID="save-bar" className="border-t border-fork-border p-4" style={Platform.OS === 'ios' && keyboardUp ? { paddingBottom: keyboardHeight + 8 } : undefined}>
              {error !== null && <Text accessibilityRole="alert" className="mb-2 text-fork-danger-text">{error}</Text>}
              {keyboardUp && (
                <Pressable accessibilityRole="button" accessibilityLabel="Done" onPress={Keyboard.dismiss} className="mb-2 min-h-[44px] justify-center self-end">
                  <Text className="text-base font-semibold text-fork-accent-text">Done</Text>
                </Pressable>
              )}
              <SaveButton label={saving ? 'Saving…' : 'Save'} onPress={save} disabled={saving || !validAmount || !unit || remainingBlocked || (needsEstimate && estimating && estimate === null)} />
            </View>
          </>
        )}
      </View>
    </Modal>
  );
}
