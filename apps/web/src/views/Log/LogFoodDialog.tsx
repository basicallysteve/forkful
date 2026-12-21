'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { InputText } from 'primereact/inputtext'
import { Dropdown } from 'primereact/dropdown'
import Modal from '@/components/Modal/Modal'
import QuantityInput from '@/components/QuantityInput/QuantityInput'
import type { ClearedPantryItem, FillLevelChange } from '@forkful/core/types/PantryItem'
import { apiCreateFoodLogEntry, apiSearchLoggables } from '@forkful/core/lib/api/foodLog'
import { isUnauthorizedError } from '@forkful/core/lib/api/errors'
import { defaultMealSlots } from '@/constants/userPreferences'
import { getTodayDateString } from '@forkful/core/utils/dateHelpers'
import { DISPLAY_RESULTS, MAX_RESULTS, MIN_CATALOG_SEARCH_LENGTH } from '@forkful/core/utils/logSearch'
import { getUnitLabel, allowedUnitsForFood } from '@forkful/core/utils/unitConversion'
import { convertFoodAmount, unitsForPantryItem, unitsForProduct } from '@forkful/core/utils/convertFoodAmount'
import { pantryExpiryNote, pantryInText, pantryLeftText, lastEnteredNote } from '@forkful/core/utils/pantryLogNote'
import { unitResolvesForFood } from '@forkful/core/utils/foodNutrition'
import { round2 } from '@forkful/core/utils/number'
import type { Food } from '@forkful/core/types/Food'
import { variantLabel } from '@/lib/variantLabel'
import type { Product } from '@forkful/core/types/Product'
import type { FoodLogEntry, LoggablePantryItem, LoggableSuggestion, Macros } from '@forkful/core/types/FoodLogEntry'
import { estimateFromInputs, toInputs } from '@forkful/core/utils/estimatedMacros'
import EstimateNutritionForm from './EstimateNutritionForm'
import OverAmountPrompt, { parseRemaining, type RemainingChoice } from './OverAmountPrompt'
import { formatClockTime, pickSlotForTime } from '@forkful/core/utils/mealSlots'

interface LogFoodDialogProps {
  visible: boolean
  // The Meal Slot this log was launched from (preselected in the picker), or null to start on the User's first slot.
  mealSlot: string | null
  // The day (YYYY-MM-DD) to file the entry under; omitted means the User's today, worked out at each write.
  logDate?: string
  // The User's current Meal Slots, offered in the picker.
  mealSlots: string[]
  onHide: () => void
  onLogged: (entry: FoodLogEntry) => void
  /** Pantry Items the log used up and the server removed (#555), for the screen's Undo toast. */
  onPantryItemsCleared?: (items: ClearedPantryItem[]) => void
  // Fill Level items this log changed (#610); the screen opens the Level Check with them.
  onLevelChanges?: (changes: FillLevelChange[]) => void
  /** Opens straight on this Pantry Item's confirm step, as if picked from In your pantry (#540). */
  initialPantryItem?: LoggablePantryItem | null
}

// Where the Unit and Meal slot lists render: <body>, so they float above the dialog instead of adding to its height.
const listParent = typeof document === 'undefined' ? undefined : document.body

// While taking from the pantry: the pantry unit's whole family plus the source's own units that convert to it.
function pantryUnitsFor(pick: LoggablePantryItem | null, source: Food | Product | null | undefined): string[] {
  if (!pick?.unit || !source) return []
  return unitsForPantryItem(source, pick.unit)
}

// Touch devices open the keyboard on focus, which can push the dialog under the sticky header (#252),
// so only pointer devices get the search input focused automatically.

function canAutoFocus(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return !window.matchMedia('(pointer: coarse)').matches
}

// Launch slot, else the one for the time of day (with the time, for the hint), else Breakfast when the User has none.
function initialSlot(mealSlot: string | null, mealSlots: string[]): { slot: string; pickedAt: Date | null } {
  if (mealSlot) return { slot: mealSlot, pickedAt: null }
  const now = new Date()
  const picked = pickSlotForTime(mealSlots, now)
  return picked ? { slot: picked, pickedAt: now } : { slot: defaultMealSlots[0], pickedAt: null }
}

export default function LogFoodDialog({ visible, mealSlot, logDate, mealSlots, onHide, onLogged, onPantryItemsCleared, onLevelChanges, initialPantryItem }: LogFoodDialogProps) {
  const [query, setQuery] = useState('')
  const [suggested, setSuggested] = useState<LoggableSuggestion[]>([])
  const [pantryRows, setPantryRows] = useState<LoggablePantryItem[]>([])
  const [results, setResults] = useState<Food[]>([])
  const [searching, setSearching] = useState(false)
  const [searchFailed, setSearchFailed] = useState(false)
  const [searchAttempt, setSearchAttempt] = useState(0)
  const [products, setProducts] = useState<Product[]>([])
  const [selectedFood, setSelectedFood] = useState<Food | null>(null)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  // The pantry row the item was picked from (null when picked from Foods or Products), and whether to take from it.
  const [pantryPick, setPantryPick] = useState<LoggablePantryItem | null>(null)
  const [takeFromPantry, setTakeFromPantry] = useState(false)
  // The over-amount prompt's answer (#565): used it all up, or still some left (typed in the pantry unit).
  const [remainingChoice, setRemainingChoice] = useState<RemainingChoice>('all')
  const [remainingText, setRemainingText] = useState('')
  // A Prepared Meal picked from In your pantry: logged in servings, always taken from the pantry (#133).
  const [preparedPick, setPreparedPick] = useState<LoggablePantryItem | null>(null)
  const [amount, setAmount] = useState<number | null>(1)
  const [unit, setUnit] = useState<string>('')
  // The chosen Meal Slot; required for every entry (#637).
  const [slot, setSlot] = useState<string>(() => initialSlot(mealSlot, mealSlots).slot)
  // When the slot was picked from the time of day (#638): that time, for the hint. Null once the User picks one.
  const [autoPickedAt, setAutoPickedAt] = useState<Date | null>(() => initialSlot(mealSlot, mealSlots).pickedAt)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestQueryRef = useRef<string>('')
  const groupId = useId()
  const hintId = `${groupId}-short-hint`
  const slotHintId = `${groupId}-slot-hint`
  // 1-2 characters only list pantry matches (the server skips the catalog), so say why little shows.
  const trimmedLength = query.trim().length
  const shortQuery = trimmedLength > 0 && trimmedLength < MIN_CATALOG_SEARCH_LENGTH
  const searchRef = useRef<HTMLInputElement>(null)
  // Estimate nutrition (ADR-0025 amendment): whether the form is open, and its text fields.
  const [estimating, setEstimating] = useState(false)
  const [estimateValues, setEstimateValues] = useState<Record<keyof Macros, string>>(toInputs(null))
  // Fields the user typed in; the prefill re-scales with the amount only for the others.
  const [editedEstimateKeys, setEditedEstimateKeys] = useState<ReadonlySet<keyof Macros>>(new Set())
  const amountWrapRef = useRef<HTMLLabelElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)

  // Reset to the search step each time the dialog (re)opens.
  useEffect(() => {
    if (!visible) return
    setQuery('')
    setResults([])
    setSuggested([])
    setPantryRows([])
    setSelectedFood(null)
    setSelectedProduct(null)
    setPantryPick(null)
    setPreparedPick(null)
    setProducts([])
    setAmount(1)
    setUnit('')
    // Launched from a slot: that slot. Launched from the Pantry (no slot): chosen from the time of day (#638).
    const initial = initialSlot(mealSlot, mealSlots)
    setSlot(initial.slot)
    setAutoPickedAt(initial.pickedAt)
    setError(null)
    setSearchFailed(false)
    if (initialPantryItem) pickPantryItem(initialPantryItem)
    // mealSlot and initialPantryItem are read only when the dialog opens; later prop changes must not reset a half-done log.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  // One debounced search for the In your pantry group, Foods and Products together (ranked by the server). An
  // empty query lists only the user's pantry items, so nothing shows until the answer (or ever, when the
  // pantry is empty).
  useEffect(() => {
    if (!visible) return
    const q = query.trim()
    latestQueryRef.current = q
    if (debounceRef.current) clearTimeout(debounceRef.current)

    setResults([])
    setSuggested([])
    setPantryRows([])
    setProducts([])
    setSearching(true)
    setSearchFailed(false)
    // Aborted when the query changes or the dialog closes, so stale searches stop holding DB connections (#554).
    const controller = new AbortController()
    debounceRef.current = setTimeout(async () => {
      try {
        const found = await apiSearchLoggables(q, controller.signal, mealSlot)
        if (latestQueryRef.current !== q) return
        setSuggested(found.suggested ?? [])
        setPantryRows(found.pantry.slice(0, MAX_RESULTS))
        setResults(found.foods.slice(0, MAX_RESULTS))
        setProducts(found.products.slice(0, MAX_RESULTS))
      } catch {
        // A cancelled search is not a failure. Otherwise say it failed so it isn't mistaken for "no matches".
        if (!controller.signal.aborted && latestQueryRef.current === q) setSearchFailed(true)
      } finally {
        if (!controller.signal.aborted && latestQueryRef.current === q) setSearching(false)
      }
    }, q ? 300 : 0)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
      controller.abort()
    }
  }, [visible, query, searchAttempt, mealSlot])

  const selected = selectedFood ?? selectedProduct
  const allUnits = selectedFood
    ? allowedUnitsForFood(selectedFood)
    : selectedProduct
      ? unitsForProduct(selectedProduct)
      : []
  // While taking from the pantry only units convertible to the Pantry Item's unit are offered (ADR-0025).
  const convertibleUnits = pantryUnitsFor(pantryPick, selected)
  const selectedUnits = pantryPick && takeFromPantry ? convertibleUnits : allUnits
  const unitOptions = selectedUnits.map((u) => ({ label: getUnitLabel(u), value: u }))

  // A stale label (the slot was renamed or removed) can't be re-picked, so it isn't offered.
  const slotOptions = mealSlots.map((s) => ({ label: s, value: s }))

  const unitHasWeight = !selected || unitResolvesForFood(selected, unit)
  // Nutrition that cannot be fully computed offers Estimate nutrition: a Prepared Meal whose Recipe is not
  // Nutrition Complete, or a Food or Product in a unit with no weight or volume.
  const needsEstimate = preparedPick ? preparedPick.preparedMeal?.nutritionStatus === 'incomplete' : !!selected && !unitHasWeight
  const estimate = estimating ? estimateFromInputs(estimateValues) : null

  // Logging more than the pantry has left asks what happened to the rest (#565, was a heads-up in #631). Skipped
  // when the unit can't be converted, and for a Fill Level item (no amount is tracked).
  const overAmount = (() => {
    if (!(amount !== null && amount > 0)) return null
    if (preparedPick) {
      return amount > preparedPick.amountLeft ? { amountLeft: preparedPick.amountLeft, unit: preparedPick.unit } : null
    }
    if (!pantryPick || !takeFromPantry || pantryPick.fillLevel || !selected || !pantryPick.unit) return null
    const inPantryUnit = convertFoodAmount(selected, amount, unit, pantryPick.unit)
    return inPantryUnit !== null && inPantryUnit > pantryPick.amountLeft ? { amountLeft: pantryPick.amountLeft, unit: pantryPick.unit } : null
  })()
  const isOverAmount = overAmount !== null
  // When the amount no longer goes over what is left, the answer starts again.
  useEffect(() => {
    if (!isOverAmount) { setRemainingChoice('all'); setRemainingText('') }
  }, [isOverAmount])
  const stillLeft = overAmount && remainingChoice === 'some' ? parseRemaining(remainingText, overAmount.amountLeft) : null
  const remainingBlocked = !!overAmount && remainingChoice === 'some' && stillLeft === null
  const overAmountPrompt = overAmount && (
    <OverAmountPrompt
      amountLeft={overAmount.amountLeft}
      unit={overAmount.unit}
      choice={remainingChoice}
      value={remainingText}
      onChoice={setRemainingChoice}
      onValue={setRemainingText}
    />
  )

  // A different pick, or a unit that computes after all, closes the form.
  useEffect(() => {
    setEstimating(false)
  }, [selected, preparedPick, needsEstimate])

  // A Prepared Meal's partial macros for the current amount; blank when there is none or no amount.
  function prefillFor(): Record<keyof Macros, string> {
    const partial = preparedPick?.preparedMeal?.perServing
    if (!partial || amount === null) return toInputs(null)
    return toInputs({
      calories: partial.calories * amount, protein: partial.protein * amount, carbs: partial.carbs * amount,
      fat: partial.fat * amount, fiber: partial.fiber * amount,
    })
  }

  function startEstimate() {
    setEditedEstimateKeys(new Set())
    setEstimateValues(prefillFor())
    setEstimating(true)
  }

  // Changing the amount re-scales the prefill, except for fields the user already edited.
  useEffect(() => {
    if (!estimating) return
    const fresh = prefillFor()
    setEstimateValues((prev) => {
      const next = { ...fresh }
      for (const key of editedEstimateKeys) next[key] = prev[key]
      return next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount])

  function pickFood(food: Food) {
    setPreparedPick(null)
    setSelectedFood(food)
    setSelectedProduct(null)
    setPantryPick(null)
    setUnit(allowedUnitsForFood(food)[0])
    setAmount(1)
    setError(null)
  }

  function pickProduct(product: Product) {
    setPreparedPick(null)
    setSelectedProduct(product)
    setSelectedFood(null)
    setPantryPick(null)
    setUnit(unitsForProduct(product)[0])
    setAmount(1)
    setError(null)
  }

  // A row from Suggested: the same pick as a Food or Product, with the last amount and unit prefilled.
  // A stocked one is picked like a pantry row (Take from pantry ticked), with the last amount converted
  // into a unit the pantry item can be taken in.
  function pickSuggestion(row: LoggableSuggestion) {
    const last = row.lastAmount > 0 ? { amount: row.lastAmount, unit: row.lastUnit } : null
    if (row.pantry && pickPantryItem(row.pantry, last)) return
    if (row.product) pickProduct(row.product)
    else pickFood(row.food!)
    const units = row.product ? unitsForProduct(row.product) : allowedUnitsForFood(row.food!)
    if (last?.unit && units.includes(last.unit)) {
      setUnit(last.unit)
      setAmount(last.amount)
    }
  }

  // A row from In your pantry: Take from pantry starts ticked (when a unit converts to the item's unit).
  // `last` (a suggestion's latest entry) prefills the amount when its unit is offered, or converts into
  // the pantry unit when it is not. Returns false when nothing converts, so a suggestion falls back to a plain pick.
  function pickPantryItem(row: LoggablePantryItem, last: { amount: number; unit: string | null } | null = null): boolean {
    if (row.preparedMeal) {
      setPreparedPick(row)
      setSelectedFood(null)
      setSelectedProduct(null)
      setPantryPick(null)
      setUnit('serving')
      setAmount(1)
      setError(null)
      return true
    }
    const source = (row.product ?? row.food)!
    const units = row.product ? unitsForProduct(row.product) : allowedUnitsForFood(row.food!)
    const convertible = pantryUnitsFor(row, source)
    if (last && convertible.length === 0) return false
    if (row.product) {
      setSelectedProduct(row.product)
      setSelectedFood(null)
    } else {
      setSelectedFood(row.food)
      setSelectedProduct(null)
    }
    setPantryPick(row)
    setTakeFromPantry(convertible.length > 0)
    setUnit((convertible.length > 0 ? convertible : units)[0])
    setAmount(1)
    setError(null)
    if (last?.unit) {
      if (convertible.includes(last.unit)) {
        setUnit(last.unit)
        setAmount(last.amount)
      } else {
        const converted = convertFoodAmount(source, last.amount, last.unit, row.unit!)
        if (converted !== null && converted > 0) {
          setUnit(row.unit!)
          setAmount(Math.round(converted * 100) / 100)
        }
      }
    }
    return true
  }

  function toggleTakeFromPantry(checked: boolean) {
    setTakeFromPantry(checked)
    // Ticking defaults to the pantry unit; unticking falls back to the source's own units when needed.
    if (checked) setUnit(convertibleUnits[0])
    else if (!allUnits.includes(unit)) setUnit(allUnits[0])
  }

  // After picking a food the next thing to do is type an amount.
  useEffect(() => {
    if (selected || preparedPick) amountWrapRef.current?.querySelector('input')?.focus()
  }, [selected, preparedPick])

  // PrimeReact's dialog closes on a global document Esc listener, which also fires when a Dropdown consumed
  // the key to close its list. While a list is open, stop the key here (a React handler runs before the
  // document one) so the first Esc closes the list and the next closes the dialog. The open state is read
  // from the combobox's aria-expanded, which flips as soon as the Dropdown closes; the panel element lingers
  // during its fade-out and would swallow a quick second Esc. The Dropdown has only queued its close while
  // this handler runs, so aria-expanded is still true exactly when this Esc is meant for it.
  function keepDialogOpenWhileListOpen(e: React.KeyboardEvent<HTMLElement>) {
    if (e.key === 'Escape' && e.currentTarget.querySelector('.p-dropdown [aria-expanded="true"]')) e.stopPropagation()
  }

  function focusSearch() {
    if (canAutoFocus()) searchRef.current?.focus()
  }

  async function confirmLog() {
    if ((!selected && !preparedPick) || !unit || !amount || amount <= 0) {
      setError('Enter an amount and unit.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      const source = preparedPick
        ? { sourceType: 'prepared_meal' as const }
        : selectedProduct
          ? { sourceType: 'product' as const, productId: selectedProduct.id }
          : { foodId: selectedFood!.id }
      const taking = preparedPick
        ? { pantryItemId: preparedPick.pantryItemId }
        : pantryPick && takeFromPantry ? { pantryItemId: pantryPick.pantryItemId } : {}
      const { clearedPantryItems, levelChanges, ...entry } = await apiCreateFoodLogEntry({ ...source, ...taking, ...(stillLeft !== null ? { pantryRemainingAmount: stillLeft } : {}), amount, unit, logDate: logDate ?? getTodayDateString(), mealSlot: slot, ...(estimate ? { estimatedMacros: estimate } : {}) })
      onLogged(entry)
      if (clearedPantryItems.length > 0) onPantryItemsCleared?.(clearedPantryItems)
      if (levelChanges.length > 0) onLevelChanges?.(levelChanges)
      onHide()
    } catch (err) {
      setError(isUnauthorizedError(err) ? 'Please sign in to log food.' : 'Could not log that. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const shown = results.slice(0, DISPLAY_RESULTS)
  const shownProducts = products.slice(0, DISPLAY_RESULTS)
  const showSuggestedGroup = suggested.length > 0
  const showPantryGroup = pantryRows.length > 0
  const showProductsGroup = shownProducts.length > 0
  // The Foods header appears once another group sits above or below it.
  const showFoodsHeader = (showProductsGroup || showPantryGroup || showSuggestedGroup) && shown.length > 0
  const today = new Date()
  const todayString = getTodayDateString()

  return (
    <Modal
      visible={visible}
      onHide={onHide}
      header={`Log to ${slot}`}
      style={{ width: '560px', maxWidth: '100%' }}
      className="log-food-dialog"
      maskClassName="log-food-mask log-food-mask-top"
      onShow={focusSearch}
    >
      {!selected && !preparedPick ? (
        <div className="log-food-picker">
          <InputText
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search foods…"
            autoFocus={canAutoFocus()}
            className="text-input log-food-search"
            aria-label="Search foods"
            aria-describedby={shortQuery ? hintId : undefined}
          />
          {shortQuery && <p id={hintId} className="log-food-short-hint">Type to search</p>}
          {searchFailed && (
            <div className="log-food-search-error" role="alert">
              <span>Could not search foods.</span>
              <button type="button" className="log-food-retry" onClick={() => setSearchAttempt((n) => n + 1)}>
                Retry
              </button>
            </div>
          )}
          {shown.length > 0 || showProductsGroup || showPantryGroup || showSuggestedGroup ? (
            <div className="log-food-results">
              {showSuggestedGroup && (
                <div className="log-food-section" role="group" aria-labelledby={`${groupId}-suggested`}>
                  <div id={`${groupId}-suggested`} className="log-food-group">{`Suggested for ${mealSlot}`}</div>
                  <ul className="log-food-list">
                    {suggested.map((row) => {
                      const lastNote = lastEnteredNote(row.lastAmount, row.lastUnit, row.lastLogDate, todayString)
                      return (
                        <li key={`${row.product ? 'p' : 'f'}${(row.product ?? row.food)!.id}`}>
                          <button type="button" className="log-food-item" onClick={() => pickSuggestion(row)}>
                            <span className="log-food-item-name">{row.name}</span>
                            <span className="log-food-item-macros">
                              {lastNote}
                              {row.pantry && <>{lastNote && ' · '}<span className="log-food-item-note">{pantryInText(row.pantryTotal ?? row.pantry.amountLeft, row.pantry.unit, row.pantry.fillLevel)}</span></>}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
              {showPantryGroup && (
                <div className="log-food-section" role="group" aria-labelledby={`${groupId}-pantry`}>
                  <div id={`${groupId}-pantry`} className="log-food-group">In your pantry</div>
                  <ul className="log-food-list">
                    {pantryRows.map((row) => {
                      const note = pantryExpiryNote(row.expirationDate, row.frozen, today)
                      return (
                        <li key={row.pantryItemId}>
                          <button type="button" className="log-food-item" onClick={() => pickPantryItem(row)}>
                            <span className="log-food-item-name">{row.name}</span>
                            <span className="log-food-item-macros">
                              {row.preparedMeal && `${round2(row.preparedMeal.perServing.calories)} kcal per serving${row.preparedMeal.nutritionStatus === 'incomplete' ? ' (partial)' : ''} · `}
                              {pantryLeftText(row.amountLeft, row.unit, row.fillLevel)}
                              {note && <> · <span className="log-food-item-note">{note}</span></>}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
              {shown.length > 0 && (
                <div
                  className="log-food-section"
                  role={showFoodsHeader ? 'group' : undefined}
                  aria-labelledby={showFoodsHeader ? `${groupId}-foods` : undefined}
                >
                  {showFoodsHeader && <div id={`${groupId}-foods`} className="log-food-group">Foods</div>}
                  <ul className="log-food-list">
                    {shown.map((food) => (
                      <li key={food.id}>
                        <button type="button" className="log-food-item" onClick={() => pickFood(food)}>
                          <span className="log-food-item-name">{food.name}</span>
                          <span className="log-food-item-macros">
                            {food.calories} cal · P {food.protein}g · C {food.carbs}g · F {food.fat}g
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {results.length > DISPLAY_RESULTS && (
                    <p className="log-food-hint">Showing the top {DISPLAY_RESULTS}. Refine your search to narrow the list.</p>
                  )}
                </div>
              )}
              {showProductsGroup && (
                <div className="log-food-section" role="group" aria-labelledby={`${groupId}-products`}>
                  <div id={`${groupId}-products`} className="log-food-group">Products</div>
                  <ul className="log-food-list">
                    {shownProducts.map((product) => (
                      <li key={product.id}>
                        <button type="button" className="log-food-item" onClick={() => pickProduct(product)}>
                          <span className="log-food-item-name">{product.name}</span>
                          <span className="log-food-item-meta">
                            <span className="log-food-item-macros">
                              {product.calories ?? 0} cal · P {product.protein ?? 0}g · C {product.carbs ?? 0}g · F {product.fat ?? 0}g
                            </span>
                            {variantLabel(product.variantCount) && (
                              <span className="log-food-item-variants">{variantLabel(product.variantCount)}</span>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : !query.trim() || shortQuery ? null : searching ? (
            <p className="log-food-empty">Searching…</p>
          ) : (
            !searchFailed && (
              <p className="log-food-empty">
                No foods found. Try another search, or check the <Link href="/foods">Foods page</Link>.
              </p>
            )
          )}
        </div>
      ) : (
        <div className="log-food-confirm">
          <button type="button" className="log-food-back" onClick={() => { setSelectedFood(null); setSelectedProduct(null); setPantryPick(null); setPreparedPick(null) }}>
            ← Back to search
          </button>
          <p className="log-food-selected">{(preparedPick ?? selected)!.name}</p>
          <div className="log-food-fields" onKeyDown={keepDialogOpenWhileListOpen}>
            <label className="log-field" ref={amountWrapRef}>
              <span>Amount</span>
              <QuantityInput value={amount} unit={unit} onChange={setAmount} />
            </label>
            {preparedPick ? (
              <div className="log-field">
                <span>Unit</span>
                <span className="log-field-static">{amount === 1 ? 'serving' : 'servings'}</span>
              </div>
            ) : (
            <label className="log-field">
              <span>Unit</span>
              <Dropdown
                value={unit}
                options={unitOptions}
                onChange={(e) => setUnit(e.value)}
                placeholder="Unit"
                // The list floats over the dialog (it is not inside it), so opening it never changes the dialog's height.
                appendTo={listParent}
                panelClassName="log-food-list-panel"
              />
            </label>
            )}
            {mealSlots.length > 0 && (
              <label className="log-field log-field--slot">
                <span>
                  Meal slot <span className="log-field-required" data-testid="meal-slot-required" aria-hidden="true">*</span>
                </span>
                <Dropdown
                  value={slot}
                  // The focusable element is the Dropdown's hidden input, so the ARIA attributes go there.
                  pt={{ input: { 'aria-required': 'true', 'aria-describedby': autoPickedAt ? slotHintId : undefined } }}
                  options={slotOptions}
                  // Tall enough for a typical set, so the list does not open scrolled past the first option.
                  scrollHeight="250px"
                  onChange={(e) => { setSlot(e.value); setAutoPickedAt(null) }}
                  appendTo={listParent}
                  panelClassName="log-food-list-panel"
                />
              </label>
            )}
          </div>
          {autoPickedAt && (
            <p id={slotHintId} className="log-food-take-note">{`Picked for you from the time of day (${formatClockTime(autoPickedAt)}). Change it if needed.`}</p>
          )}
          {preparedPick?.preparedMeal && (
            <>
              <p className="log-food-calories">{`${round2(preparedPick.preparedMeal.perServing.calories * (amount ?? 0))} kcal`}</p>
              <p className="log-food-take-note">{`${pantryLeftText(preparedPick.amountLeft, preparedPick.unit)} in your pantry`}</p>
              {overAmountPrompt}
              {preparedPick.preparedMeal.nutritionStatus === 'incomplete' && (
                <p className="log-food-warning" role="status">
                  Some ingredients have no calories, so this is a partial count.
                </p>
              )}
            </>
          )}
          {pantryPick && convertibleUnits.length > 0 && (
            <label className="log-food-take">
              <input
                type="checkbox"
                checked={takeFromPantry}
                onChange={(e) => toggleTakeFromPantry(e.target.checked)}
              />
              <span>{`Take from pantry: ${pantryPick.name}, ${pantryLeftText(pantryPick.amountLeft, pantryPick.unit, pantryPick.fillLevel)}`}</span>
            </label>
          )}
          {!preparedPick && overAmountPrompt}
          {!unitHasWeight && (
            <p className="log-food-warning" role="status">
              We cannot calculate calories for this unit.
            </p>
          )}
          {needsEstimate && !estimating && (
            <button type="button" className="log-food-estimate-button" onClick={startEstimate}>
              Estimate nutrition
            </button>
          )}
          {needsEstimate && estimating && (
            <EstimateNutritionForm
              values={estimateValues}
              onChange={(key, value) => {
                setEditedEstimateKeys((prev) => new Set(prev).add(key))
                setEstimateValues((prev) => ({ ...prev, [key]: value }))
              }}
              onSkip={() => setEstimating(false)}
            />
          )}
          {error && <p className="daily-log-error" role="alert">{error}</p>}
          <div className="log-food-actions" ref={actionsRef}>
            <button type="button" className="log-food-cancel" onClick={onHide} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="log-food-submit" onClick={confirmLog} disabled={saving || remainingBlocked || (estimating && estimate === null)}>
              {saving ? 'Logging…' : `Log to ${slot}`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
