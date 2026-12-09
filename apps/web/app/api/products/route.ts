import { NextResponse } from 'next/server'
import { getProducts, createProduct } from '@/lib/products'
import { getSessionUser } from '@/lib/auth'
import { taskRunner } from '@/lib/TaskRunner'
import { foodErrorResponse } from '@/lib/foodApiGuards'
import { captureError } from '@/lib/logger'
import type { Product } from '@forkful/core/types/Product'
import type { ProductQueryOptions } from '@/lib/products'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const options: ProductQueryOptions = {}
  const search = searchParams.get('search')
  const sortBy = searchParams.get('sortBy') as ProductQueryOptions['sortBy']
  const sortDir = searchParams.get('sortDir') as ProductQueryOptions['sortDir']
  if (search) options.search = search
  if (sortBy) options.sortBy = sortBy
  if (sortDir) options.sortDir = sortDir
  // The signed-in user's used variant represents a name group (#574); signed out gets the newest.
  const user = options.search ? await getSessionUser() : null
  try {
    const list = await getProducts({ ...options, userId: user?.userId })
    return NextResponse.json(list)
  } catch (error) {
    captureError(error, { area: 'products' })
    return NextResponse.json({ error: 'Failed to fetch products' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body: Omit<Product, 'id'> = await request.json()
  try {
    const product = await taskRunner.run(() => createProduct(body), 'product.create')
    return NextResponse.json(product, { status: 201 })
  } catch (err) {
    const invalid = foodErrorResponse(err)
    if (invalid) return invalid
    throw err
  }
}
