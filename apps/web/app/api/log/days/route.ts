import { NextResponse } from 'next/server'
import { getLoggedDates } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'
import { isValidLogDate } from '@forkful/core/utils/dateHelpers'

// A calendar month plus a little padding; keeps one request from scanning the whole history.
const MAX_RANGE_DAYS = 62

export async function GET(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const params = new URL(request.url).searchParams
  const from = params.get('from')
  const to = params.get('to')
  if (!isValidLogDate(from) || !isValidLogDate(to)) {
    return NextResponse.json({ error: 'Valid from and to dates (YYYY-MM-DD) are required' }, { status: 400 })
  }
  const spanDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000
  if (spanDays < 0 || spanDays > MAX_RANGE_DAYS) {
    return NextResponse.json({ error: `from must not be after to, and the range is at most ${MAX_RANGE_DAYS} days` }, { status: 400 })
  }

  const dates = await getLoggedDates(user.userId, from, to)
  return NextResponse.json({ dates })
}
