import { NextResponse, after } from 'next/server'
import { recordAdminEvent } from '@/lib/adminSignals'
import { captureError } from '@/lib/logger'
import { getSessionUser } from '@/lib/auth'
import { createReviewReport } from '@/lib/reviews'
import { taskRunner } from '@/lib/TaskRunner'
import type { ReviewReportReason } from '@forkful/core/types/Review'

type Params = { params: Promise<{ reviewId: string }> }

const VALID_REASONS: ReviewReportReason[] = ['spam', 'offensive_language', 'harassment', 'off_topic']

export async function POST(request: Request, { params }: Params) {
  const { reviewId } = await params
  const session = await getSessionUser()
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { reason, comment } = body

  if (!VALID_REASONS.includes(reason)) {
    return NextResponse.json({ error: 'Invalid reason' }, { status: 400 })
  }
  if (comment !== undefined && (typeof comment !== 'string' || comment.length > 500)) {
    return NextResponse.json({ error: 'Comment must be 500 characters or fewer' }, { status: 400 })
  }

  try {
    await taskRunner.run(() =>
      createReviewReport({ userId: session.userId, reviewId: Number(reviewId), reason, comment }),
      'review.report',
    )
    // After the response: emailing the admin must never slow or fail the report (it never throws).
    after(() => recordAdminEvent('review-report').catch((error) => captureError(error, { area: 'admin-signals' })))
    return NextResponse.json({ reported: true }, { status: 201 })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to submit report'
    return NextResponse.json({ error: message }, { status: 409 })
  }
}
