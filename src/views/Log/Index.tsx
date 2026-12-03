'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Carousel } from 'primereact/carousel'
import { Toast, type ToastMessage } from 'primereact/toast'
import { useSwipeable } from 'react-swipeable'
import { useFoodStore } from '@/stores/food'
import { useFoodLogStore, sumMacros } from '@/stores/foodLog'
import { isUnauthorizedError } from '@/lib/api/errors'
import { apiFetchDailyLog, apiDeleteFoodLogEntry, apiRestoreFoodLogEntry } from '@/lib/api/foodLog'
import { getTodayDateString, formatDisplayDate } from '@/utils/dateHelpers'
import { getUnitLabel } from '@/utils/unitConversion'
import { useIsMobile } from '@/hooks/useMediaQuery'
import type { FoodLogEntry, Macros } from '@/types/FoodLogEntry'
import { groupEntriesBySlot } from '@/utils/mealSlots'
import LogFoodDialog from './LogFoodDialog'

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

// One Daily Log row. Below 720px a left swipe reveals Delete (it never deletes by itself; only tapping the
// button does), like the Shopping List reveal; focusing the button also reveals it so keyboard users never need to swipe.
// At wider widths the button is always visible. Extracted because useSwipeable is a hook.
function LogEntryRow({ entry, onDelete }: { entry: FoodLogEntry; onDelete: (entry: FoodLogEntry, viaKeyboard: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const rowRef = useRef<HTMLLIElement | null>(null)
  // A tap or click anywhere outside the open row hides its Delete button again.
  useEffect(() => {
    if (!open) return
    const onOutside = (event: Event) => {
      if (!rowRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onOutside)
    return () => document.removeEventListener('pointerdown', onOutside)
  }, [open])
  const swipe = useSwipeable({
    // A swipe only reveals Delete; the entry is deleted only by tapping the button.
    onSwipedLeft: () => setOpen(true),
    onSwipedRight: () => setOpen(false),
    delta: 40,
    trackMouse: false,
  })
  const { ref: swipeRef, ...swipeHandlers } = swipe
  const name = entry.food?.name ?? entry.product?.name ?? 'Deleted food'
  return (
    <li
      className={`daily-log-row${open ? ' is-open' : ''}`}
      // A horizontal swipe must not scroll the page; vertical scrolling still works.
      style={{ touchAction: 'pan-y' }}
      // Focus leaving the row (Tab away) hides a Delete revealed by focus; focus moving onto the row's own button does not.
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
          <span className="daily-log-row-name">{name}</span>
          <span className="daily-log-row-amount">{entry.amount} {entry.unit ? getUnitLabel(entry.unit) : ''}</span>
          <span className="daily-log-row-cal">{entry.calories} kcal</span>
        </div>
        <div className="daily-log-row-macros">{macroLine(entry)}</div>
      </div>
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

export default function Log({ mealSlots }: { mealSlots: string[] }) {
  // Seeds the log dialog's instant local results from whatever the shared food store already holds;
  // this view never eagerly fetches the full catalog (the dialog searches the server per keystroke).
  const foods = useFoodStore((state) => state.foods)
  const entries = useFoodLogStore((state) => state.entries)
  const setDailyLog = useFoodLogStore((state) => state.setDailyLog)
  const addEntry = useFoodLogStore((state) => state.addEntry)
  const removeEntry = useFoodLogStore((state) => state.removeEntry)
  const restoreEntry = useFoodLogStore((state) => state.restoreEntry)
  const isMobile = useIsMobile()

  const [today, setToday] = useState<string>(() => getTodayDateString())
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [needsSignIn, setNeedsSignIn] = useState(false)
  // Whether the log dialog is open, and the Meal Slot it was launched from (null = no slot).
  const [dialog, setDialog] = useState<{ slot: string | null } | null>(null)
  // Meal sections are collapsible so the mobile stack stays scannable; all start expanded.
  const [collapsedMeals, setCollapsedMeals] = useState<Record<string, boolean>>({})

  const [actionError, setActionError] = useState<string | null>(null)
  const toast = useRef<Toast>(null)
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
          <span className="undo-toast-message">{`Deleted ${entry.food?.name ?? entry.product?.name ?? 'entry'} \u00b7 ${detail}`}</span>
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
    apiFetchDailyLog(today)
      .then(setDailyLog)
      .catch((err) => (isUnauthorizedError(err) ? setNeedsSignIn(true) : setFetchError(true)))
      .finally(() => setLoading(false))
  }, [today, setDailyLog])

  const total = useMemo(() => sumMacros(entries), [entries])
  const groups = useMemo(() => groupEntriesBySlot(entries, mealSlots), [entries, mealSlots])
  const showEntries = !loading && !needsSignIn && !fetchError

  function handleLogged(entry: FoodLogEntry) {
    // The dialog works out the day at each write, so a log submitted after midnight lands on the new
    // day: follow it (the effect above reloads that day's log) instead of mixing days in the list.
    if (entry.logDate && entry.logDate !== today) {
      setLoading(true)
      setToday(entry.logDate)
      return
    }
    addEntry(entry)
  }

  const macroCard = (m: MacroField) => (
    <div className="macro-stat">
      <span className="macro-stat-value">{total[m.key]}{m.unit}</span>
      <span className="macro-stat-label">{m.label}</span>
    </div>
  )

  return (
    <div className="daily-log">
      <div className="daily-log-content">
        <div className="daily-log-header">
          <p className="daily-log-label">Food Logging</p>
          <h1 className="daily-log-title">Today&apos;s Log</h1>
          <p className="daily-log-date">{formatDisplayDate(new Date(`${today}T00:00:00`))}</p>
        </div>

        {/* Gated on a resolved fetch (like the entries table below) so the singleton store can't flash
            a previous day's or previous user's totals before today's Daily Log loads. On mobile the
            five stat cards become a swipeable carousel instead of a tall stack. */}
        {!loading && !fetchError && !needsSignIn && (
          isMobile ? (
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
            <div className="daily-log-total" aria-label="Today's total">
              {MACRO_FIELDS.map((m) => (
                <div key={m.key} className="macro-stat">
                  <span className="macro-stat-value">{total[m.key]}{m.unit}</span>
                  <span className="macro-stat-label">{m.label}</span>
                </div>
              ))}
            </div>
          )
        )}

        {!showEntries ? (
          <p className="daily-log-empty">
            {loading ? (
              'Loading today’s log…'
            ) : needsSignIn ? (
              <><Link href="/login">Sign in</Link> to see and log your food.</>
            ) : (
              'Could not load today’s log.'
            )}
          </p>
        ) : entries.length === 0 ? (
          <p className="daily-log-empty">Nothing logged yet today. Use “+ Log food” below to start.</p>
        ) : null}

        {actionError && <p className="daily-log-error" role="alert">{actionError}</p>}

        {mealSlots.length === 0 && (
          <button type="button" className="daily-log-meal-add" onClick={() => setDialog({ slot: null })}>
            + Log food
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
                          <LogEntryRow key={e.id} entry={e} onDelete={handleDelete} />
                        ))}
                      </ul>
                    )}
                    {group.kind === 'slot' && (
                      <button
                        type="button"
                        className="daily-log-meal-add"
                        onClick={() => setDialog({ slot: group.label })}
                      >
                        + Log food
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
        mealSlots={mealSlots}
        seedFoods={foods}
        onHide={() => setDialog(null)}
        onLogged={handleLogged}
      />
    </div>
  )
}
