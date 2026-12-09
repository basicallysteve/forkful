import { type NextRequest, NextResponse } from 'next/server'
import { getProductBySlug, updateProduct, deleteProduct } from '@/lib/products'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { foodErrorResponse } from '@/lib/foodApiGuards'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params
  const product = await getProductBySlug(slug)
  if (!product) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(product)
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { slug } = await params
  const existing = await getProductBySlug(slug)
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const body = await request.json()
  try {
    const updated = await taskRunner.run(() => updateProduct(existing.id, body), 'product.update')
    if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(updated)
  } catch (err) {
    const invalid = foodErrorResponse(err)
    if (invalid) return invalid
    throw err
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // The catalog is shared, so deleting is admin-only (ADR-0034).
  if (!isAdmin(user.userId)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { slug } = await params
  const existing = await getProductBySlug(slug)
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  try {
    await taskRunner.run(() => deleteProduct(existing.id), 'product.delete')
  } catch (err) {
    if (err instanceof Error && err.message.includes('pantry')) {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    throw err
  }
  return new NextResponse(null, { status: 204 })
}
