'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Carousel } from 'primereact/carousel'
import { Skeleton } from 'primereact/skeleton'
import { Toast, type ToastMessage } from 'primereact/toast'
import { useSwipeable } from 'react-swipeable'
import { useFoodLogStore, sumMacros } from '@forkful/core/stores/foodLog'
import { isUnauthorizedError } from '@forkful/core/lib/api/errors'
import { apiFetchDailyLog, apiFetchLoggedDays, apiDeleteFoodLogEntry, apiRestoreFoodLogEntry, type UpdatedFoodLogEntry } from '@forkful/core/lib/api/foodLog'
import { getTodayDateString, isValidLogDate, formatLogDay } from '@forkful/core/utils/dateHelpers'
import { formatAmountWithUnit } from '@forkful/core/utils/unitConversion'
import { useIsMobile } from '@/hooks/useMediaQuery'
import type { FoodLogEntry, Macros } from '@forkful/core/types/FoodLogEntry'
import { groupEntriesBySlot } from '@forkful/core/utils/mealSlots'
import { hasNoComputedNutrition } from '@forkful/core/utils/nutritionStatus'
import DateNavigator from '@/components/DateNavigator/DateNavigator'
import LogFoodDialog from './LogFoodDialog'
import EditLogEntryDialog from './EditLogEntryDialog'
import NutritionStatusIcon from './NutritionStatusIcon'
import { useUsedUpToast } from '@/hooks/useUsedUpToast'
import { useLevelCheck } from '@/hooks/useLevelCheck'

type MacroField = { key: keyof Macros; label: string; unit: string }

const MACRO_FIELDS: readonly MacroField[] = [
  { key: 'calories', label: 'Calories', unit: '' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fiber', label: 'Fiber', unit: 'g' },
]

const macroLine = (e: FoodLogEntry) =>
  `Protein ${e.protein}g · Carbs ${e.carbs}g · Fat ${e.fat}g · Fiber ${e.fiber}g`

// How long the Undo toast stays up after a delete. The delete itself is already saved (soft-deleted).
const UNDO_WINDOW_MS = 6000

// One Daily Log row. Below 720px a left swipe reveals Edit and Delete (neither acts by itself; only tapping a
// button does), like the Shopping List reveal; focusing either button also reveals both so keyboard users never need to swipe.
// At wider widths the buttons are always visible. Extracted because useSwipeable is a hook.
function LogEntryRow({ entry, onEdit, onDelete }: { entry: FoodLogEntry; onEdit: (entry: FoodLogEntry, trigger: HTMLElement) => void; onDelete: (entry: FoodLogEntry, viaKeyboard: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const rowRef = useRef<HTMLLIElement | null>(null)
  // Set when Edit is tapped: the focus the dialog hands back to Edit on close must not reveal the row again.
  const skipReveal = useRef(false)
  const reveal = () => {
    if (skipReveal.current) skipReveal.current = false
    else setOpen(true)
  }
  // A tap or click anywhere outside the open row hides its buttons again.
  useEffect(() => {
    if (!open) return
    const onOutside = (event: Event) => {
      if (!rowRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onOutside)
    return () => document.removeEventListener('pointerdown', onOutside)
  }, [open])
  const swipe = useSwipeable({
    // A swipe only reveals Edit and Delete; the entry is changed only by tapping a button.
    onSwipedLeft: () => setOpen(true),
    onSwipedRight: () => setOpen(false),
    delta: 40,
    trackMouse: false,
  })
  const { ref: swipeRef, ...swipeHandlers } = swipe
  const name = entry.nameSnapshot ?? entry.food?.name ?? entry.product?.name ?? 'Deleted food'
  const noNutrition = hasNoComputedNutrition(entry)
  return (
    <li
      className={`daily-log-row${open ? ' is-open' : ''}`}
      // A horizontal swipe must not scroll the page; vertical scrolling still works.
      style={{ touchAction: 'pan-y' }}
      // Focus leaving the row (Tab away) hides buttons revealed by focus; focus moving onto the row's own buttons does not.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
      }}
      {...swipeHandlers}
      ref={(node) => {
        rowRef.current = node
        swipeRef(node)
      }}
    >
      <div className="daily-log-row-content">
        <div className="daily-log-row-main">
          <span className="daily-log-row-name">
            {name}
            {entry.nutritionStatus === 'estimated' && <span className="daily-log-row-status daily-log-row-status--estimated">Est.</span>}
            {entry.nutritionStatus === 'incomplete' && <span className="daily-log-row-status daily-log-row-status--incomplete">Nutrition incomplete</span>}
          </span>
          <span className="daily-log-row-amount">{formatAmountWithUnit(entry.amount, entry.unit)}</span>
          <span className="daily-log-row-cal">{noNutrition ? '\u2014' : `${entry.calories} kcal`}</span>
        </div>
        {entry.pantryItemId != null && <div className="daily-log-row-source">From pantry</div>}
        {!noNutrition && <div className="daily-log-row-macros">{macroLine(entry)}</div>}
      </div>
      <button
        type="button"
        className="daily-log-row-edit"
        aria-label={`Edit ${name}`}
        onFocus={reveal}
        onClick={(event) => { skipReveal.current = true; setOpen(false); onEdit(entry, event.currentTarget) }}
      >
        <i className="pi pi-pencil" aria-hidden="true" />
        <span className="daily-log-row-edit-label" aria-hidden="true">Edit</span>
      </button>
      <button
        type="button"
        className="daily-log-row-delete"
        aria-label={`Delete ${name}`}
        data-entry-id={entry.id}
        onFocus={() => setOpen(true)}
        // detail 0 means the click came from the keyboard (Enter or Space), not a touch or mouse.
        onClick={(event) => onDelete(entry, event.detail === 0)}
      >
        <i className="pi pi-trash" aria-hidden="true" />
        <span className="daily-log-row-delete-label" aria-hidden="true">Delete</span>
      </button>
    </li>
  )
}

const subscribeNever = () => () => {}

export default function Log({ mealSlots }: { mealSlots: string[] }) {
  const entries = useFoodLogStore((state) => state.entries)
  const setDailyLog = useFoodLogStore((state) => state.setDailyLog)
  const addEntry = useFoodLogStore((state) => state.addEntry)
  const removeEntry = useFoodLogStore((state) => state.removeEntry)
  const restoreEntry = useFoodLogStore((state) => state.restoreEntry)
  const updateEntry = useFoodLogStore((state) => state.updateEntry)
  const isMobile = useIsMobile()

  const router = useRouter()
  const dateParam = useSearchParams().get('date')
  // The URL holds the viewed day (/log?date=YYYY-MM-DD); a missing or invalid date means today.
  const urlDate = isValidLogDate(dateParam) ? dateParam : null
  // Today is the browser's local day, so it is resolved after mount: the server (UTC) can be a day ahead of the
  // client in the evening, and a server-rendered date would then fail hydration (#624, #553).
  const today = useSyncExternalStore(subscribeNever, getTodayDateString, () => null)
  const viewed = urlDate ?? today
  // The viewed day when it is not today; null on today (and before today resolves).
  const otherDay = urlDate !== null && urlDate !== today ? urlDate : null
  const isToday = otherDay === null
  // How the fetch for a day ended; no outcome for the viewed day yet means it is still loading.
  const [outcome, setOutcome] = useState<{ day: string; status: 'ok' | 'error' | 'signin' } | null>(null)
  const settled = outcome?.day === viewed ? outcome.status : null
  const loading = settled === null
  const fetchError = settled === 'error'
  const needsSignIn = settled === 'signin'
  // Whether the log dialog is open, and the Meal Slot it was launched from (null = no slot).
  const [dialog, setDialog] = useState<{ slot: string | null } | null>(null)
  // The entry open in the edit dialog, or null.
  const [editing, setEditing] = useState<FoodLogEntry | null>(null)
  // The Edit button that opened the dialog; focus goes back to it when the dialog closes.
  const editTrigger = useRef<HTMLElement | null>(null)
  const openEdit = (entry: FoodLogEntry, trigger: HTMLElement) => { editTrigger.current = trigger; setEditing(entry) }
  const closeEdit = () => {
    setEditing(null)
    const trigger = editTrigger.current
    editTrigger.current = null
    // After the dialog has unmounted, so its own focus handling cannot take it back.
    setTimeout(() => trigger?.focus(), 0)
  }
  // Meal sections are collapsible so the mobile stack stays scannable; all start expanded.
  const [collapsedMeals, setCollapsedMeals] = useState<Record<string, boolean>>({})

  const [actionError, setActionError] = useState<string | null>(null)
  const toast = useRef<Toast>(null)
  const { showUsedUp } = useUsedUpToast({ toast, onEntryUndone: (entryId) => removeEntry(entryId) })
  const { levelCheckDialog, showLevelCheck } = useLevelCheck()
  const toastTimers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const toastMessages = useRef(new Map<number, ToastMessage>())
  const nextToastKey = useRef(0)

  useEffect(() => {
    const timers = toastTimers.current
    return () => timers.forEach(clearTimeout)
  }, [])

  // Where keyboard focus goes after a keyboard delete: the next row's Delete button, else the previous one,
  // else the section's "+ Log food" (or the first one on the page if the section disappears).
  function focusAfterDelete(entryId: number, section: Element | null) {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>('.daily-log-row-delete'))
    const at = buttons.findIndex((b) => b.dataset.entryId === String(entryId))
    const neighbour = buttons[at + 1] ?? buttons[at - 1]
    const neighbourId = neighbour?.dataset.entryId
    requestAnimationFrame(() => {
      const target = neighbourId
        ? document.querySelector<HTMLElement>(`.daily-log-row-delete[data-entry-id="${neighbourId}"]`)
        : (section?.isConnected ? section : document).querySelector<HTMLElement>('.daily-log-meal-add')
      target?.focus()
    })
  }

  // Deletes at once (soft-delete, no confirm), then offers Undo; pantry stock is never touched (ADR-0025).
  async function handleDelete(entry: FoodLogEntry, viaKeyboard = false) {
    setActionError(null)
    if (viaKeyboard) {
      const button = document.querySelector(`.daily-log-row-delete[data-entry-id="${entry.id}"]`)
      focusAfterDelete(entry.id, button?.closest('section') ?? null)
    }
    removeEntry(entry.id)
    try {
      await apiDeleteFoodLogEntry(entry.id)
    } catch (err) {
      // 404: it was already deleted elsewhere, which is the state we wanted. Nothing to undo.
      if ((err as { status?: unknown } | null)?.status === 404) return
      restoreEntry(entry)
      setActionError('Could not delete that entry. Please try again.')
      return
    }
    showUndoToast(entry)
  }

  function showUndoToast(entry: FoodLogEntry) {
    const key = nextToastKey.current++
    const detail = `${entry.amount}${entry.unit ? ` ${entry.unit}` : ''}`
    const message: ToastMessage = {
      sticky: true,
      closable: false,
      className: 'undo-toast',
      content: (
        <div className="undo-toast-content">
          <span className="undo-toast-message">{`Deleted ${entry.nameSnapshot ?? entry.food?.name ?? entry.product?.name ?? 'entry'} \u00b7 ${detail}`}</span>
          <button type="button" className="undo-toast-button" onClick={() => handleUndo(entry, key)}>
            Undo
          </button>
        </div>
      ),
    }
    toastMessages.current.set(key, message)
    toast.current?.show(message)
    const timer = setTimeout(() => {
      toastTimers.current.delete(timer)
      removeToast(key)
    }, UNDO_WINDOW_MS)
    toastTimers.current.add(timer)
  }

  function removeToast(key: number) {
    const message = toastMessages.current.get(key)
    if (message) toast.current?.remove(message)
    toastMessages.current.delete(key)
  }

  async function handleUndo(entry: FoodLogEntry, key: number) {
    removeToast(key)
    setActionError(null)
    try {
      const restored = await apiRestoreFoodLogEntry(entry.id)
      // After midnight the screen may show another day; then it is only restored on the server.
      if (restored.logDate === useFoodLogStore.getState().logDate) restoreEntry(restored)
    } catch {
      setActionError('Could not restore that entry. Please try again.')
      showUndoToast(entry) // keep Undo available so the user can retry
    }
  }

  function toggleMeal(meal: string) {
    setCollapsedMeals((prev) => ({ ...prev, [meal]: !prev[meal] }))
  }

  useEffect(() => {
    let stale = false
    if (viewed === null) return
    apiFetchDailyLog(viewed)
      .then((log) => {
        if (stale) return
        setDailyLog(log)
        setOutcome({ day: viewed, status: 'ok' })
      })
      .catch((err) => {
        if (!stale) setOutcome({ day: viewed, status: isUnauthorizedError(err) ? 'signin' : 'error' })
      })
    return () => { stale = true }
  }, [viewed, setDailyLog])

  function goToDay(day: string) {
    router.push(day === today ? '/log' : `/log?date=${day}`)
  }

  const total = useMemo(() => sumMacros(entries), [entries])
  // D12: the Calories card flags a day that leans on estimates or is missing nutrition. Remaining budget
  // (ADR-0026) sums every entry's frozen macros whatever its status, as `total` does.
  const hasEstimates = entries.some((e) => e.nutritionStatus === 'estimated')
  const hasMissing = entries.some((e) => e.nutritionStatus === 'incomplete')
  const groups = useMemo(() => groupEntriesBySlot(entries, mealSlots), [entries, mealSlots])
  // Logging files under the day being viewed, so off today the buttons name it.
  const logLabel = otherDay === null ? '+ Log food' : `+ Log food to ${formatLogDay(otherDay)}`
  const showEntries = !loading && !needsSignIn && !fetchError

  // An edit saved: the row updates in place, or leaves this day when its date moved. Pantry Items it used up
  // and Fill Levels it changed are announced like after logging (the side effects stay out of the stored entry).
  function handleEdited({ clearedPantryItems, levelChanges, ...saved }: UpdatedFoodLogEntry) {
    if (saved.logDate !== viewed) removeEntry(saved.id)
    else updateEntry(saved)
    if (clearedPantryItems.length > 0) showUsedUp(clearedPantryItems)
    if (levelChanges.length > 0) showLevelCheck(levelChanges)
  }

  function handleLogged(entry: FoodLogEntry) {
    // The dialog works out the day at each write, so a log submitted after midnight lands on the new
    // day: follow it (the effect above reloads that day's log) instead of mixing days in the list.
    if (entry.logDate && entry.logDate !== viewed) {
      goToDay(entry.logDate)
      return
    }
    addEntry(entry)
  }

  const macroCard = (m: MacroField) => (
    <div className={`macro-stat${loading ? ' macro-stat--pending' : ''}`}>
      {loading && <div className="macro-stat-skeleton"><Skeleton height="100%" borderRadius="6px" /></div>}
      <span className="macro-stat-value">{total[m.key]}{m.unit}</span>
      <span className="macro-stat-label">{m.label}</span>
      {m.key === 'calories' && <NutritionStatusIcon hasEstimates={hasEstimates} hasMissing={hasMissing} />}
    </div>
  )

  return (
    <div className="daily-log">
      <div className="daily-log-content">
        <div className="daily-log-header">
          <p className="daily-log-label">Food Logging</p>
          <h1 className="daily-log-title">{isToday ? "Today's Log" : 'Daily Log'}</h1>
          {viewed !== null ? (<DateNavigator
            value={viewed}
            onChange={goToDay}
            markedDays={apiFetchLoggedDays}
            // The viewed day's dot follows the live list (a log or delete updates it at once).
            valueMarked={loading ? undefined : entries.length > 0}
          />) : <div className="date-navigator date-navigator-placeholder" aria-hidden="true" />}
          {!isToday && (
            <button type="button" className="daily-log-today-chip" onClick={() => goToDay(getTodayDateString())}>Back to today</button>
          )}
        </div>

        {/* Gated on a resolved fetch (like the entries table below) so the singleton store can't flash
            a previous day's or previous user's totals before today's Daily Log loads. While it loads the
            same cards are laid out with a skeleton over them, so their height is reserved and the log
            below doesn't jump down when they appear (#846). On mobile the five stat cards become a swipeable carousel
            instead of a tall stack. */}
        {(loading || (!fetchError && !needsSignIn)) && (() => {
          const totals = isMobile ? (
            <Carousel
              value={MACRO_FIELDS as MacroField[]}
              itemTemplate={macroCard}
              numVisible={1}
              numScroll={1}
              showNavigators={false}
              showIndicators
              circular
              className="daily-log-total-carousel"
            />
          ) : (
            <div className="daily-log-total" aria-label={isToday ? "Today's total" : 'Daily total'}>
              {MACRO_FIELDS.map((m) => (
                <div key={m.key}>{macroCard(m)}</div>
              ))}
            </div>
          )
          return loading ? <div className="daily-log-total-pending" aria-hidden="true" inert>{totals}</div> : totals
        })()}

        {loading ? (
          // A div, not the p the other states use: the Skeleton is a div and can't sit inside a p.
          <div className="daily-log-empty daily-log-empty--loading" role="status">
            <span className="visually-hidden">{`Loading ${isToday ? 'today’s' : 'this day’s'} log…`}</span>
            <div className="daily-log-empty-skeleton"><Skeleton height="100%" /></div>
          </div>
        ) : !showEntries ? (
          <p className="daily-log-empty">
            {needsSignIn ? (
              <><Link href="/login">Sign in</Link> to see and log your food.</>
            ) : (
              `Could not load ${isToday ? 'today’s' : 'this day’s'} log.`
            )}
          </p>
        ) : entries.length === 0 ? (
          <p className="daily-log-empty">{otherDay === null ? 'Nothing logged yet today.' : `Nothing logged on ${formatLogDay(otherDay)}.`} Use “{logLabel}” below to start.</p>
        ) : null}

        {actionError && <p className="daily-log-error" role="alert">{actionError}</p>}

        {mealSlots.length === 0 && (
          <button type="button" className="daily-log-meal-add" onClick={() => setDialog({ slot: null })}>
            {logLabel}
          </button>
        )}

        <div className="daily-log-meals">
          {groups.map((group) => {
            const collapsed = !!collapsedMeals[`${group.kind}:${group.label}`]
            const rows = showEntries ? group.entries : []
            return (
              <section key={`${group.kind}:${group.label}`} className={`daily-log-meal${collapsed ? ' daily-log-meal--collapsed' : ''}`}>
                <button
                  type="button"
                  className="daily-log-meal-toggle"
                  aria-expanded={!collapsed}
                  onClick={() => toggleMeal(`${group.kind}:${group.label}`)}
                >
                  <span className="daily-log-meal-title">{group.label}</span>
                  <span className="daily-log-meal-chevron" aria-hidden="true">{collapsed ? '▸' : '▾'}</span>
                </button>
                {!collapsed && (
                  <div className="daily-log-meal-body">
                    {rows.length > 0 && (
                      <ul className="daily-log-rows">
                        {rows.map((e) => (
                          <LogEntryRow key={e.id} entry={e} onEdit={openEdit} onDelete={handleDelete} />
                        ))}
                      </ul>
                    )}
                    {group.kind === 'slot' && (
                      <button
                        type="button"
                        className="daily-log-meal-add"
                        onClick={() => setDialog({ slot: group.label })}
                      >
                        {logLabel}
                      </button>
                    )}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      </div>

      <Toast ref={toast} position="bottom-left" className="pantry-toast" />
      <LogFoodDialog
        visible={dialog !== null}
        mealSlot={dialog?.slot ?? null}
        logDate={urlDate ?? undefined}
        mealSlots={mealSlots}
        onHide={() => setDialog(null)}
        onLogged={handleLogged}
        onPantryItemsCleared={showUsedUp}
        onLevelChanges={showLevelCheck}
      />
      <EditLogEntryDialog
        entry={editing}
        mealSlots={mealSlots}
        onHide={closeEdit}
        onSaved={handleEdited}
        onDelete={(entry) => { setEditing(null); void handleDelete(entry) }}
      />
      {levelCheckDialog}
    </div>
  )
}
