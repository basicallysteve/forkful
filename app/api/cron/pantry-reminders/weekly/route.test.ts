import { vi } from 'vitest'
import { describeCronAuth } from '@/test/cronAuthCases'

const work = vi.fn()
vi.mock('@/lib/emailJobs', () => ({ processPantryReminders: (...a: unknown[]) => work(...a) }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import { GET } from './route'

work.mockResolvedValue({ sent: 0 })
describeCronAuth('pantry-reminders/weekly', () => GET, () => work)
