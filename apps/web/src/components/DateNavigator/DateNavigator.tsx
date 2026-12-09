'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Calendar, type CalendarDateTemplateEvent } from 'primereact/calendar'
import { formatDateForInput, addDaysToLogDate, formatLogDayWithYear, getMonthStart, getMonthEnd, parseLogDate } from '@forkful/core/utils/dateHelpers'
import './date-navigator.scss'

export interface DateNavigatorProps {
  // The day being viewed (YYYY-MM-DD).
  value: string
  onChange: (day: string) => void
  // Days (YYYY-MM-DD) in [from, to] to mark with a dot; called when the calendar opens and when its month changes.
  markedDays?: (from: string, to: string) => Promise<string[]>
  // Latest day (YYYY-MM-DD) that can be picked or stepped to; no limit when omitted.
  maxDate?: string
  // Overrides whether `value` itself carries a dot (e.g. a live list); undefined falls back to `markedDays`.
  valueMarked?: boolean
}

export default function DateNavigator({ value, onChange, markedDays, maxDate, valueMarked }: DateNavigatorProps) {
  const [open, setOpen] = useState(false)
  // A month the User paged to in the calendar; it only applies to the day it was paged from.
  const [pagedMonth, setPagedMonth] = useState<{ from: string; month: string } | null>(null)
  // First day of the month the calendar shows, and the days in that month that are marked.
  const calMonth = pagedMonth?.from === value ? pagedMonth.month : getMonthStart(value)
  // Stable Date objects: PrimeReact re-syncs its header from `value` whenever the prop's identity changes,
  // so a fresh Date each render snapped the header back to the viewed day's year after every page.
  const calValue = useMemo(() => parseLogDate(value), [value])
  const calViewDate = useMemo(() => parseLogDate(calMonth), [calMonth])
  const calMax = useMemo(() => (maxDate ? parseLogDate(maxDate) : undefined), [maxDate])
  const panelId = useId()
  const labelRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [marked, setMarked] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open || !markedDays) return
    let stale = false
    markedDays(calMonth, getMonthEnd(calMonth))
      .then((days) => { if (!stale) setMarked(new Set(days)) })
      .catch(() => { if (!stale) setMarked(new Set()) }) // the dots are decoration; the calendar still works
    return () => { stale = true }
  }, [open, calMonth, markedDays])

  // The calendar is a dropdown: Escape (focus returns to the date label) or a press outside it closes it.
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      labelRef.current?.focus()
    }
    const onOutside = (event: Event) => {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !labelRef.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onOutside)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onOutside)
    }
  }, [open])

  function dayCell(d: CalendarDateTemplateEvent) {
    const iso = `${d.year}-${String(d.month + 1).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
    const has = iso === value && valueMarked !== undefined ? valueMarked : marked.has(iso)
    return <span className="date-navigator-day">{d.day}{has && <span className="date-navigator-dot" aria-label="Has entries" />}</span>
  }

  const next = addDaysToLogDate(value, 1)
  return (
    <div className="date-navigator">
      <button type="button" className="date-navigator-arrow" aria-label="Previous day" onClick={() => onChange(addDaysToLogDate(value, -1))}>
        <i className="pi pi-chevron-left" aria-hidden="true" />
      </button>
      <button
        type="button"
        ref={labelRef}
        className="date-navigator-label"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
      >
        {formatLogDayWithYear(value)} <i className={`pi pi-chevron-${open ? 'up' : 'down'}`} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="date-navigator-arrow"
        aria-label="Next day"
        disabled={maxDate !== undefined && next > maxDate}
        onClick={() => onChange(next)}
      >
        <i className="pi pi-chevron-right" aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} ref={panelRef} className="date-navigator-panel">
          <Calendar
            inline
            className="date-navigator-calendar"
            value={calValue}
            viewDate={calViewDate}
            maxDate={calMax}
            onViewDateChange={(e) => setPagedMonth({ from: value, month: getMonthStart(formatDateForInput(e.value as Date)) })}
            onChange={(e) => {
              if (e.value instanceof Date) {
                setOpen(false)
                labelRef.current?.focus()
                onChange(formatDateForInput(e.value))
              }
            }}
            dateTemplate={(d) => dayCell(d as CalendarDateTemplateEvent)}
          />
        </div>
      )}
    </div>
  )
}
