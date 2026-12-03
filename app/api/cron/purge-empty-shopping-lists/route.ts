import { NextResponse } from 'next/server'
import { isCronAuthorized } from '@/lib/cron'
import { captureError } from '@/lib/logger'
import { purgeEmptyArchivedShoppingLists } from '@/lib/shoppingList'

export const dynamic = 'force-dynamic'

// Scheduled cleanup: remove archived Shopping Lists that never had a bought line (trips completed with
// nothing purchased). They carry no price history and are already hidden from the history UI, so this
// just reclaims the dead rows. Guarded by the shared CRON_SECRET like the other cron routes.
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await purgeEmptyArchivedShoppingLists()
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    captureError(err, { area: 'cron' })
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
