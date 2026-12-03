import { type NextRequest, NextResponse } from 'next/server'
import { searchUSDAFoods, searchUSDABranded, isUSDAConfigured } from '@/lib/usda'
import { captureError, logWarn } from '@/lib/logger'
import { getSessionUser } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const q = request.nextUrl.searchParams.get('q')
  const type = request.nextUrl.searchParams.get('type') ?? 'foods'

  if (!q || q.trim().length < 2) {
    return NextResponse.json({ foods: [], products: [] })
  }

  // No key configured: report "unavailable" (503, not an error) so the UI can say so.
  // A warning log, not captureError: this is a config gap, not an exception.
  if (!isUSDAConfigured()) {
    logWarn('USDA search unavailable: API key not configured')
    return NextResponse.json({ unavailable: true, foods: [], products: [] }, { status: 503 })
  }

  try {
    const [foodResults, brandedResults] = await Promise.all([
      type === 'foods' || type === 'all' ? searchUSDAFoods(q.trim()) : Promise.resolve([]),
      type === 'branded' || type === 'all' ? searchUSDABranded(q.trim()) : Promise.resolve([]),
    ])
    return NextResponse.json({ foods: foodResults, products: brandedResults })
  } catch (err) {
    // Upstream failure: tagged by area so it can be filtered/alerted separately.
    captureError(err, { area: 'usda', attributes: { type } })
    return NextResponse.json({ error: 'USDA search failed' }, { status: 502 })
  }
}
