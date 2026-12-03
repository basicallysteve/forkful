import { vi } from 'vitest'
import { describeCronAuth } from '@/test/cronAuthCases'

const work = vi.fn()
vi.mock('@/lib/users', () => ({ processDeactivatedAccounts: (...a: unknown[]) => work(...a) }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import { GET } from './route'

work.mockResolvedValue({ processed: 0 })
describeCronAuth('deactivated-accounts', () => GET, () => work)
