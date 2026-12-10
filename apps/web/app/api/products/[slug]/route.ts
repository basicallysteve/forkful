import { type NextRequest, NextResponse } from 'next/server'
import { getProductBySlug, updateProduct, deleteProduct } from '@/lib/products'
import { getSessionUser, isAdmin } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { foodErrorResponse } from '@/lib/foodApiGuards'
import { errorResponse, readJson } from '@/lib/http/errors'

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
  const parsed = await readJson<Record<string, unknown>>(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  try {
    const updated = await taskRunner.run(() => updateProduct(existing.id, body), 'product.update')
    if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(updated)
  } catch (err) {
    const invalid = foodErrorResponse(err)
    if (invalid) return invalid
    return errorResponse(err, 'products')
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
    return errorResponse(err, 'products')
  }
  return new NextResponse(null, { status: 204 })
}
