import { vi } from 'vitest'
import { describeCronAuth } from '@/test/cronAuthCases'

const work = vi.fn()
vi.mock('@/lib/shoppingList', () => ({ purgeEmptyArchivedShoppingLists: (...a: unknown[]) => work(...a) }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import { GET } from './route'

work.mockResolvedValue({ purged: 0 })
describeCronAuth('purge-empty-shopping-lists', () => GET, () => work)
