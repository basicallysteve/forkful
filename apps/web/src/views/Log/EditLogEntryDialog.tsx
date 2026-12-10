'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dropdown } from 'primereact/dropdown'
import Modal from '@/components/Modal/Modal'
import QuantityInput from '@/components/QuantityInput/QuantityInput'
import { apiUpdateFoodLogEntry, type UpdateFoodLogEntryData, type UpdatedFoodLogEntry } from '@forkful/core/lib/api/foodLog'
import { apiFetchPantryItems } from '@forkful/core/lib/api/pantry'
import { ApiError, describeSaveFailure } from '@forkful/core/lib/api/errors'
import { formatLogDay, isValidLogDate } from '@forkful/core/utils/dateHelpers'
import { getUnitLabel, allowedUnitsForFood } from '@forkful/core/utils/unitConversion'
import { unitsForPantryItem } from '@forkful/core/utils/convertFoodAmount'
import { MAX_LOG_AMOUNT, planPantryChange, roundedMacrosFor } from '@forkful/core/utils/logEntryEdit'
import { round2 } from '@forkful/core/utils/number'
import type { FoodLogEntry, Macros } from '@forkful/core/types/FoodLogEntry'
import type { PantryItem } from '@forkful/core/types/PantryItem'

interface EditLogEntryDialogProps {
  // The entry being edited; null keeps the dialog closed.
  entry: FoodLogEntry | null
  mealSlots: string[]
  onHide: () => void
  onSaved: (entry: UpdatedFoodLogEntry) => void
  onDelete: (entry: FoodLogEntry) => void
}

// The Unit and Meal slot lists render in <body> so they float above the dialog (same as the Log dialog).
const listParent = typeof document === 'undefined' ? undefined : document.body

const MACRO_ROWS: { key: keyof Macros; label: string; unit: string }[] = [
  { key: 'calories', label: 'Calories', unit: '' },
  { key: 'protein', label: 'Protein', unit: ' g' },
  { key: 'carbs', label: 'Carbs', unit: ' g' },
  { key: 'fat', label: 'Fat', unit: ' g' },
  { key: 'fiber', label: 'Fiber', unit: ' g' },
]

// Touch devices open the keyboard on focus, which can cover the dialog, so only pointer devices get the
// Amount field focused automatically (same rule as the Log dialog's search box).
function canAutoFocus(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return !window.matchMedia('(pointer: coarse)').matches
}

// What the dialog says when a save fails. Only a network failure (no response) blames the connection; a
// 4xx shows the server's own message; anything else stays generic.
function saveFailureText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === 'network') return describeSaveFailure(err)
    if (err.kind === 'invalid') return err.message
    if (err.kind !== 'server') return describeSaveFailure(err)
  }
  return err instanceof TypeError ? describeSaveFailure(err) : 'Could not save this change.'
}

const amountText = (amount: number, unit: string | null) => `${round2(amount)}${unit ? ` ${unit}` : ''}`

export default function EditLogEntryDialog({ entry, ...rest }: EditLogEntryDialogProps) {
  // Keyed by entry so each edit starts from that entry's own values.
  return entry ? <EditForm key={entry.id} entry={entry} {...rest} /> : null
}

function EditForm({ entry, mealSlots, onHide, onSaved, onDelete }: Omit<EditLogEntryDialogProps, 'entry'> & { entry: FoodLogEntry }) {
  const name = entry.nameSnapshot ?? entry.food?.name ?? entry.product?.name ?? 'Deleted food'
  // The live referent whose current nutrition a changed amount uses; null once it was soft-deleted (the
  // entry stands on its snapshot) and for a Prepared Meal, whose servings are not recomputed here.
  const source = entry.food ?? entry.product
  const locked = source === null

  const [amount, setAmount] = useState<number | null>(entry.amount)
  const [unit, setUnit] = useState(entry.unit ?? '')
  const [slot, setSlot] = useState(entry.mealSlot)
  const [logDate, setLogDate] = useState(entry.logDate)
  const amountWrap = useRef<HTMLLabelElement | null>(null)
  const [step, setStep] = useState<'edit' | 'confirm'>('edit')
  const [takeFromPantry, setTakeFromPantry] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The Pantry Item the entry took from: undefined while loading, null once gone. A failed read is flagged
  // apart so the dialog can say so instead of showing nothing.
  const [pantry, setPantry] = useState<PantryItem | null | undefined>(undefined)
  const [pantryFailed, setPantryFailed] = useState(false)

  // Looked up in the User's pantry list rather than GET /api/pantry/<id>, which answers 404 (a console error)
  // for a deleted item. Read once per open (the ref also holds off React's dev double-run of effects) and again
  // on "Try again". Each read gets a number so a stale response never overwrites a newer one, and a read
  // that finishes after the dialog closed is ignored.
  const pantryRequested = useRef<number | null>(null)
  const pantryRead = useRef(0)
  // Focus follows a "Try again": the button unmounts on click, so focus would otherwise drop to <body>.
  const statusRef = useRef<HTMLParagraphElement | null>(null)
  const retryRef = useRef<HTMLButtonElement | null>(null)
  const checkboxRef = useRef<HTMLInputElement | null>(null)
  const refocus = useRef(false)
  const readPantry = useCallback((id: number) => {
    const mine = ++pantryRead.current
    setPantryFailed(false)
    setPantry(undefined)
    apiFetchPantryItems().then(
      (items) => { if (open.current && mine === pantryRead.current) setPantry(items.find((i) => i.id === id) ?? null) },
      () => { if (open.current && mine === pantryRead.current) setPantryFailed(true) },
    )
  }, [])
  useEffect(() => {
    const id = entry.pantryItemId
    if (id == null || pantryRequested.current === id) return
    pantryRequested.current = id
    readPantry(id)
  }, [entry.pantryItemId, readPantry])
  // Set while mounted (re-set on React's dev double-run of effects, which would otherwise strand the first read).
  const open = useRef(true)
  useEffect(() => { open.current = true; return () => { open.current = false } }, [])
  useEffect(() => {
    if (!refocus.current || pantry === undefined && !pantryFailed) return
    refocus.current = false
    ;(pantryFailed ? retryRef.current : checkboxRef.current ?? statusRef.current)?.focus()
  }, [pantry, pantryFailed])
  const retryPantry = () => {
    refocus.current = true
    readPantry(entry.pantryItemId!)
    statusRef.current?.focus()
  }
  const pantryLoading = entry.pantryItemId != null && pantry === undefined && !pantryFailed

  const amountChanged = amount !== null && amount !== entry.amount
  const unitChanged = unit !== (entry.unit ?? '')
  const measureChanged = amountChanged || unitChanged
  const changed = measureChanged || slot !== entry.mealSlot || logDate !== entry.logDate
  const after = useMemo(
    () => (source && amount !== null && measureChanged ? roundedMacrosFor(source, amount, unit) : null),
    [source, amount, unit, measureChanged],
  )
  const unresolved = measureChanged && !locked && amount !== null && after === null
  const amountValid = amount !== null && Number.isFinite(amount) && amount > 0 && amount <= MAX_LOG_AMOUNT
  // A changed amount or unit goes to the confirm step, which needs the pantry read settled so the option does not pop in late.
  const canReview = changed && amountValid && isValidLogDate(logDate) && !unresolved && !(measureChanged && pantryLoading)

  const unitOptions = useMemo(() => {
    const own = source ? allowedUnitsForFood(source) : []
    const pantryUnit = pantry?.currentSize?.unit
    const units = source && pantryUnit ? [...own, ...unitsForPantryItem(source, pantryUnit)] : own
    return [...new Set([entry.unit ?? '', ...units])].filter(Boolean).map((u) => ({ label: getUnitLabel(u), value: u }))
  }, [source, pantry, entry.unit])
  const slotOptions = (mealSlots.includes(entry.mealSlot) ? mealSlots : [entry.mealSlot, ...mealSlots]).map((s) => ({ label: s, value: s }))

  // What "Also update pantry" would do; null when there is nothing to apply (see the notes below).
  const exactPantry = pantry && pantry.fillLevel == null && pantry.currentSize?.unit ? pantry : null
  const plan = useMemo(() => {
    if (!source || !exactPantry || amount === null || !measureChanged) return null
    return planPantryChange(source, { amount: entry.amount, unit: entry.unit ?? '' }, { amount, unit }, { amount: exactPantry.currentSize.size, unit: exactPantry.currentSize.unit! })
  }, [source, exactPantry, amount, unit, entry.amount, entry.unit, measureChanged])
  const pantryUnit = exactPantry?.currentSize.unit ?? ''
  const pantryHasPlan = plan !== null && plan.delta !== 0

  async function save() {
    setSaving(true)
    setError(null)
    const data: UpdateFoodLogEntryData = {}
    if (amountChanged) data.amount = amount!
    if (unitChanged) data.unit = unit
    if (slot !== entry.mealSlot) data.mealSlot = slot
    if (logDate !== entry.logDate) data.logDate = logDate
    if (measureChanged && pantryHasPlan) data.updatePantry = takeFromPantry
    try {
      const saved = await apiUpdateFoodLogEntry(entry.id, data)
      onSaved(saved)
      onHide()
    } catch (err) {
      setError(saveFailureText(err))
    } finally {
      setSaving(false)
    }
  }

  // Only a changed amount or unit asks for confirmation: slot and date never touch the macros.
  const review = () => (measureChanged ? setStep('confirm') : save())

  const pantryNote = () => {
    if (entry.pantryItemId == null) return null
    if (pantryFailed) {
      return (
        <p className="log-edit-note log-edit-note--info">
          We couldn&apos;t check the pantry, so nothing in the pantry changes.{' '}
          <button type="button" className="log-edit-note-link" ref={retryRef} onClick={retryPantry}>Try again</button>
        </p>
      )
    }
    if (pantry === undefined) return null
    if (pantry === null) return <p className="log-edit-note log-edit-note--info">This pantry item no longer exists, so nothing in the pantry changes.</p>
    if (pantry.fillLevel != null) return <p className="log-edit-note log-edit-note--info">This pantry item tracks how full it is, so nothing in the pantry changes.</p>
    if (plan === null) return <p className="log-edit-note log-edit-note--info">That unit can&apos;t be converted to the pantry&apos;s unit, so nothing in the pantry changes.</p>
    if (plan.delta === 0) return null
    const have = exactPantry!.currentSize.size
    const short = plan.shortBy > 0
    const move = plan.delta < 0
      ? `Put ${amountText(-plan.delta, pantryUnit)} back`
      : short ? `Take the ${amountText(have, pantryUnit)} that's left` : `Take ${amountText(plan.delta, pantryUnit)} more ${name}`
    return (
      <>
        <label className="log-edit-pantry">
          <input type="checkbox" ref={checkboxRef} checked={takeFromPantry} onChange={(e) => setTakeFromPantry(e.target.checked)} />
          <span>
            <strong>Also update pantry</strong>
            <span className="log-edit-pantry-detail">{`${move} (Pantry: ${amountText(have, pantryUnit)} → ${amountText(plan.newAmount, pantryUnit)})`}</span>
          </span>
        </label>
        {short && takeFromPantry && (
          <p className="log-edit-note log-edit-note--warning" role="status">{`Only ${amountText(have, pantryUnit)} was in the pantry, so ${amountText(plan.shortBy, pantryUnit)} won't come out of it.`}</p>
        )}
      </>
    )
  }

  const subline = `Logged ${formatLogDay(entry.logDate)} · ${entry.mealSlot}${entry.pantryItemId != null ? ` · took ${amountText(entry.amount, entry.unit)} from Pantry` : ''}`

  return (
    <Modal
      visible
      onHide={onHide}
      header={step === 'edit' ? 'Edit log entry' : 'Update this entry?'}
      style={{ width: '460px', maxWidth: '100%' }}
      onShow={() => { if (canAutoFocus()) amountWrap.current?.querySelector('input')?.focus() }}
      className="log-food-dialog log-edit-dialog"
      maskClassName="log-food-mask"
    >
      {step === 'edit' ? (
        <div className="log-food-confirm">
          <div>
            <p className="log-food-selected">{name}</p>
            <p className="log-food-take-note">{subline}</p>
          </div>
          <div className="log-food-fields log-edit-fields">
            <label className="log-field" ref={amountWrap}>
              <span>Amount</span>
              <QuantityInput value={amount} unit={unit} onChange={setAmount} disabled={locked} max={MAX_LOG_AMOUNT} />
            </label>
            <label className="log-field">
              <span>Unit</span>
              <Dropdown value={unit} options={unitOptions} onChange={(e) => setUnit(e.value)} disabled={locked} appendTo={listParent} panelClassName="log-food-list-panel" />
            </label>
            <label className="log-field">
              <span>Meal slot</span>
              <Dropdown value={slot} options={slotOptions} onChange={(e) => setSlot(e.value)} scrollHeight="250px" appendTo={listParent} panelClassName="log-food-list-panel" />
            </label>
            <label className="log-field">
              <span>Log date</span>
              <input type="date" className="log-edit-date p-inputtext" value={logDate} onChange={(e) => setLogDate(e.target.value)} />
            </label>
          </div>
          {locked ? (
            <p className="log-food-take-note">
              {entry.sourceType === 'prepared_meal'
                ? "Amount can't be changed on a prepared meal entry. Slot, date and delete still work."
                : "Amount can't be changed because this food was deleted. Slot, date and delete still work."}
            </p>
          ) : (
            <p className="log-food-take-note">To change the food itself, delete this entry and log it again.</p>
          )}
          {unresolved && <p className="log-food-warning" role="status">We cannot calculate calories for this unit.</p>}
          {error && <p className="daily-log-error" role="alert">{error}</p>}
          <div className="log-food-actions log-edit-actions">
            <button type="button" className="log-edit-delete" onClick={() => onDelete(entry)} disabled={saving}>Delete</button>
            <button type="button" className="log-food-cancel" onClick={onHide} disabled={saving}>Cancel</button>
            <button type="button" className="log-food-submit" onClick={review} disabled={!canReview || saving}>
              {saving ? 'Saving…' : 'Review changes'}
            </button>
          </div>
        </div>
      ) : (
        <div className="log-food-confirm">
          <div>
            <p className="log-food-selected">{`${name} · ${amountText(entry.amount, entry.unit)} → ${amountText(amount!, unit)}`}</p>
            <p className="log-food-take-note">New macros use the food&apos;s current nutrition.</p>
          </div>
          <table className="log-edit-macros">
            <thead>
              <tr><th scope="col"><span className="log-edit-sr-only">Macro</span></th><th scope="col">Before</th><th scope="col">After</th></tr>
            </thead>
            <tbody>
              {MACRO_ROWS.map(({ key, label, unit: suffix }) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{`${entry[key]}${suffix}`}</td>
                  <td className={after && after[key] !== entry[key] ? 'log-edit-macros-changed' : undefined}>{`${after?.[key] ?? 0}${suffix}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {entry.pantryItemId != null && (
            // Always rendered so a screen reader announces the text when it changes (an inserted element is often skipped).
            <p ref={statusRef} tabIndex={-1} role="status" className="log-edit-note log-edit-note--info log-edit-status">{pantry === undefined && !pantryFailed ? 'Checking the pantry…' : ''}</p>
          )}
          {pantryNote()}
          {error && <p className="daily-log-error" role="alert">{error}</p>}
          <div className="log-food-actions">
            <button type="button" className="log-food-cancel" onClick={() => { setError(null); setStep('edit') }} disabled={saving}>Back</button>
            <button type="button" className="log-food-submit" onClick={save} disabled={saving || pantryLoading}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        </div>
      )}
    </Modal>
  )
}
