import { vi } from 'vitest'
import { describeCronAuth } from '@/test/cronAuthCases'

// The route's first piece of work is loading foods; an empty list ends the run with "complete".
const work = vi.fn()
vi.mock('@/db', () => ({ db: { select: () => ({ from: () => ({ where: (...a: unknown[]) => work(...a) }) }) } }))
vi.mock('@/lib/usda', () => ({
  normalizeUSDAFoodName: vi.fn(),
  isUSDANameRaw: vi.fn(() => false),
  AIBudgetExhaustedError: class extends Error {},
}))
vi.mock('@/lib/TaskRunner', () => ({ taskRunner: { run: vi.fn() } }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import { GET } from './route'

work.mockResolvedValue([])
describeCronAuth('normalize-usda-names', () => GET, () => work)
