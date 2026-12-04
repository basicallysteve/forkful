import { NextResponse } from 'next/server'
import { searchLoggables } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'

// One search for the Log food dialog: matching Foods and Products, suggestions and pantry items first (#538, #525).
export async function GET(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const params = new URL(request.url).searchParams
  const result = await searchLoggables(user.userId, params.get('q') ?? '', params.get('slot') ?? undefined, params.get('today') ?? undefined)
  return NextResponse.json(result)
}
