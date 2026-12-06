import { type NextRequest, NextResponse } from 'next/server'
import { searchOpenFoodFacts } from '@/lib/openFoodFacts'
import { getSessionUser } from '@/lib/auth'
import { captureError } from '@/lib/logger'

export async function GET(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const q = request.nextUrl.searchParams.get('q')
  if (!q || q.trim().length < 2) {
    return NextResponse.json({ products: [] })
  }

  try {
    const products = await searchOpenFoodFacts(q.trim())
    return NextResponse.json({ products })
  } catch (err) {
    captureError(err, { area: 'openfoodfacts' })
    return NextResponse.json({ error: 'Search failed' }, { status: 502 })
  }
}
