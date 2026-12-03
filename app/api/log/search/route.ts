import { NextResponse } from 'next/server'
import { searchLoggables } from '@/lib/foodLog'
import { getSessionUser } from '@/lib/auth'

// One search for the Log food dialog: matching Foods and Products, pantry items first (#538).
export async function GET(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const q = new URL(request.url).searchParams.get('q') ?? ''
  const result = await searchLoggables(user.userId, q)
  return NextResponse.json(result)
}
