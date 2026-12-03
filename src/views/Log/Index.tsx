'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Calendar, type CalendarDateTemplateEvent } from 'primereact/calendar'
import { Carousel } from 'primereact/carousel'
import { Toast, type ToastMessage } from 'primereact/toast'
import { useSwipeable } from 'react-swipeable'
import { useFoodStore } from '@/stores/food'
import { useFoodLogStore, sumMacros } from '@/stores/foodLog'
import { isUnauthorizedError } from '@/lib/api/errors'
import { apiFetchDailyLog, apiFetchLoggedDays, apiDeleteFoodLogEntry, apiRestoreFoodLogEntry } from '@/lib/api/foodLog'
import { getTodayDateString, formatDateForInput, isValidLogDate, addDaysToLogDate, formatLogDay, getMonthStart, getMonthEnd, parseLogDate } from '@/utils/dateHelpers'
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

  const router = useRouter()
  const dateParam = useSearchParams().get('date')
  // The URL holds the viewed day (/log?date=YYYY-MM-DD); a missing or invalid date means today.
  const urlDate = isValidLogDate(dateParam) ? dateParam : null
  const [today, setToday] = useState<string>(() => getTodayDateString())
  const viewed = urlDate ?? today
  const isToday = viewed === today
  const [calOpen, setCalOpen] = useState(false)
  // A month the User paged to in the calendar; it only applies to the day it was paged from.
  const [pagedMonth, setPagedMonth] = useState<{ from: string; month: string } | null>(null)
  // First day of the month the calendar shows, and the days in that month that have entries (for the dots).
  const calMonth = pagedMonth?.from === viewed ? pagedMonth.month : getMonthStart(viewed)
  // Stable Date objects: PrimeReact re-syncs its header from `value` whenever the prop's identity changes,
  // so a fresh Date each render snapped the header back to the viewed day's year after every page.
  const calValue = useMemo(() => parseLogDate(viewed), [viewed])
  const calViewDate = useMemo(() => parseLogDate(calMonth), [calMonth])
  const panelId = useId()
  const labelRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [loggedDays, setLoggedDays] = useState<Set<string>>(new Set())
  // How the fetch for a day ended; no outcome for the viewed day yet means it is still loading.
  const [outcome, setOutcome] = useState<{ day: string; status: 'ok' | 'error' | 'signin' } | null>(null)
  const settled = outcome?.day === viewed ? outcome.status : null
  const loading = settled === null
  const fetchError = settled === 'error'
  const needsSignIn = settled === 'signin'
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
    let stale = false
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

  useEffect(() => {
    if (!calOpen) return
    let stale = false
    apiFetchLoggedDays(calMonth, getMonthEnd(calMonth))
      .then((days) => { if (!stale) setLoggedDays(new Set(days)) })
      .catch(() => { if (!stale) setLoggedDays(new Set()) }) // the dots are decoration; the calendar still works
    return () => { stale = true }
  }, [calOpen, calMonth])

  // The calendar is a dropdown: Escape (focus returns to the date label) or a press outside it closes it.
  useEffect(() => {
    if (!calOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setCalOpen(false)
      labelRef.current?.focus()
    }
    const onOutside = (event: Event) => {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !labelRef.current?.contains(target)) setCalOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onOutside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onOutside)
    }
  }, [calOpen])

  // The viewed day's dot follows the live list (so a log or delete updates it at once); other days use the fetched month.
  function calendarDay(d: CalendarDateTemplateEvent) {
    const iso = `${d.year}-${String(d.month + 1).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
    const has = iso === viewed && !loading ? entries.length > 0 : loggedDays.has(iso)
    return <span className="daily-log-cal-day">{d.day}{has && <span className="daily-log-cal-dot" aria-label="Has entries" />}</span>
  }

  const total = useMemo(() => sumMacros(entries), [entries])
  const groups = useMemo(() => groupEntriesBySlot(entries, mealSlots), [entries, mealSlots])
  // Logging files under the day being viewed, so off today the buttons name it.
  const logLabel = isToday ? '+ Log food' : `+ Log food to ${formatLogDay(viewed)}`
  const showEntries = !loading && !needsSignIn && !fetchError

  function handleLogged(entry: FoodLogEntry) {
    // The dialog works out the day at each write, so a log submitted after midnight lands on the new
    // day: follow it (the effect above reloads that day's log) instead of mixing days in the list.
    if (entry.logDate && entry.logDate !== viewed) {
      setToday(getTodayDateString())
      goToDay(entry.logDate)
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
          <h1 className="daily-log-title">{isToday ? "Today's Log" : 'Daily Log'}</h1>
          <div className="daily-log-date-nav">
            <button type="button" className="daily-log-date-arrow" aria-label="Previous day" onClick={() => goToDay(addDaysToLogDate(viewed, -1))}>
              <i className="pi pi-chevron-left" aria-hidden="true" />
            </button>
            <button
              type="button"
              ref={labelRef}
              className="daily-log-date-label"
              aria-expanded={calOpen}
              aria-controls={panelId}
              onClick={() => setCalOpen((open) => !open)}
            >
              {formatLogDay(viewed)} <i className={`pi pi-chevron-${calOpen ? 'up' : 'down'}`} aria-hidden="true" />
            </button>
            <button type="button" className="daily-log-date-arrow" aria-label="Next day" onClick={() => goToDay(addDaysToLogDate(viewed, 1))}>
              <i className="pi pi-chevron-right" aria-hidden="true" />
            </button>
            {calOpen && (
              <div id={panelId} ref={panelRef} className="daily-log-calendar-panel">
                <Calendar
                  inline
                  className="daily-log-calendar"
                  value={calValue}
                  viewDate={calViewDate}
                  onViewDateChange={(e) => setPagedMonth({ from: viewed, month: getMonthStart(formatDateForInput(e.value as Date)) })}
                  onChange={(e) => {
                    if (e.value instanceof Date) {
                      setCalOpen(false)
                      labelRef.current?.focus()
                      goToDay(formatDateForInput(e.value))
                    }
                  }}
                  dateTemplate={(d) => calendarDay(d as CalendarDateTemplateEvent)}
                />
              </div>
            )}
          </div>
          {!isToday && (
            <button type="button" className="daily-log-today-chip" onClick={() => goToDay(today)}>Back to today</button>
          )}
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
            <div className="daily-log-total" aria-label={isToday ? "Today's total" : 'Daily total'}>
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
              `Loading ${isToday ? 'today’s' : 'this day’s'} log…`
            ) : needsSignIn ? (
              <><Link href="/login">Sign in</Link> to see and log your food.</>
            ) : (
              `Could not load ${isToday ? 'today’s' : 'this day’s'} log.`
            )}
          </p>
        ) : entries.length === 0 ? (
          <p className="daily-log-empty">{isToday ? 'Nothing logged yet today.' : `Nothing logged on ${formatLogDay(viewed)}.`} Use “{logLabel}” below to start.</p>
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
        seedFoods={foods}
        onHide={() => setDialog(null)}
        onLogged={handleLogged}
      />
    </div>
  )
}
