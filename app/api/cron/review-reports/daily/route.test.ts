import { vi } from 'vitest'
import { describeCronAuth } from '@/test/cronAuthCases'

const work = vi.fn()
vi.mock('@/lib/reviews', () => ({ getReportsSince: (...a: unknown[]) => work(...a) }))
vi.mock('@/lib/email', () => ({ sendReviewReportSummaryEmail: vi.fn() }))
vi.mock('@/lib/users', () => ({ getUser: vi.fn() }))
vi.mock('@/lib/logger', () => ({ captureError: vi.fn() }))

import { GET } from './route'

work.mockResolvedValue([])
process.env.ADMIN_USER_ID = '1'
describeCronAuth('review-reports/daily', () => GET, () => work)
