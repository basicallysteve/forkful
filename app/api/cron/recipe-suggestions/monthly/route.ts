import { NextResponse } from 'next/server'
import { isCronAuthorized } from '@/lib/cron'
import { captureError } from '@/lib/logger'
import { processRecipeSuggestions } from '@/lib/emailJobs'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const result = await processRecipeSuggestions('monthly')
    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    captureError(err, { area: 'cron' })
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
