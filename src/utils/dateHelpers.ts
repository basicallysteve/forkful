import moment from 'moment'

// These format a date in *local* time (the `<input type="date">` convention).

// Format a date as local-time YYYY-MM-DD for date inputs.
export function formatDateForInput(date: Date): string {
  return moment(date).format('YYYY-MM-DD')
}

// A plain user-local calendar day: YYYY-MM-DD that is also a real date (rejects 2026-13-40).
export function isValidLogDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && value === d.toISOString().slice(0, 10)
}

// Moves a YYYY-MM-DD day by whole days with calendar arithmetic (no UTC or DST drift).
export function addDaysToLogDate(logDate: string, days: number): string {
  return moment(logDate, 'YYYY-MM-DD').add(days, 'days').format('YYYY-MM-DD')
}

// "Tue, Dec 1": the day label on the Daily Log, built from explicit parts (not a locale joiner).
export function formatLogDay(logDate: string): string {
  return moment(logDate, 'YYYY-MM-DD').format('ddd, MMM D')
}

// Like formatLogDay, but days outside the current year carry it, built explicitly: "Fri, Dec 31, 2027".
export function formatLogDayWithYear(logDate: string): string {
  const day = moment(logDate, 'YYYY-MM-DD')
  const base = day.format('ddd, MMM D')
  return day.year() === new Date().getFullYear() ? base : `${base}, ${day.year()}`
}

// A Log Date (YYYY-MM-DD) as a local-midnight Date, which is what PrimeReact's Calendar works in.
export function parseLogDate(logDate: string): Date {
  return moment(logDate, 'YYYY-MM-DD').toDate()
}

// First day (YYYY-MM-DD) of the month a Log Date falls in.
export function getMonthStart(logDate: string): string {
  return moment(logDate, 'YYYY-MM-DD').startOf('month').format('YYYY-MM-DD')
}

// Last day (YYYY-MM-DD) of the month a Log Date falls in.
export function getMonthEnd(logDate: string): string {
  return moment(logDate, 'YYYY-MM-DD').endOf('month').format('YYYY-MM-DD')
}

// Today's date as local-time YYYY-MM-DD for date inputs.
export function getTodayDateString(): string {
  return moment().format('YYYY-MM-DD')
}

// A human-readable local-time date for display (e.g. "Aug 1, 2026"). Shared by the pantry and the
// shopping-history views so the app formats calendar dates the same everywhere.
export function formatDisplayDate(date: Date): string {
  return moment(date).format('MMM D, YYYY')
}

// Date-only values (an expiration day, no time-of-day) are stored as UTC-midnight timestamps. Format
// and parse them in UTC — not local time like formatDateForInput — so the calendar day never shifts
// for users outside UTC (a 2026-08-01T00:00:00Z timestamp must read back as "2026-08-01" everywhere).
export function formatUtcDateForInput(date: Date): string {
  return moment.utc(date).format('YYYY-MM-DD')
}

// Display counterpart of formatUtcDateForInput (e.g. "Dec 25, 2026") for date-only values.
export function formatUtcDisplayDate(date: Date): string {
  return moment.utc(date).format('MMM D, YYYY')
}

export function parseInputDateAsUtc(value: string): Date {
  return moment.utc(value, 'YYYY-MM-DD').toDate()
}

// PrimeReact's Calendar works in local time (a picked day is local midnight). These bridge that to the
// UTC-midnight, date-only representation we persist, so the calendar day never shifts: read a stored
// date into a Calendar value on the same Y/M/D, and write a picked value back to UTC midnight.
export function utcDateToCalendarValue(date: Date): Date {
  const utc = moment.utc(date)
  return moment([utc.year(), utc.month(), utc.date()]).toDate()
}

export function calendarValueToUtcDate(date: Date): Date {
  return moment.utc([date.getFullYear(), date.getMonth(), date.getDate()]).toDate()
}
