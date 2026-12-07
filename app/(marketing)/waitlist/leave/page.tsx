import type { Metadata } from 'next'
import { leaveDeactivatesAccount, leaveOffersMarketingOptOut, verifyWaitlistLeaveToken } from '@/lib/waitlist'
import WaitlistLeaveConfirm from '@/views/Waitlist/WaitlistLeaveConfirm'
import WaitlistLeaveView from '@/views/Waitlist/WaitlistLeaveView'

export const metadata: Metadata = {
  title: 'Leave the waitlist',
  robots: { index: false },
}

/**
 * A GET never removes anyone (email scanners prefetch links). A valid token shows a
 * confirmation button that POSTs the removal (says so when that also deactivates an account, and offers the marketing opt-out to an opted-in account that stays active); anything else shows "This link is invalid".
 */
export default async function WaitlistLeavePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>
}) {
  const { token } = await searchParams
  const value = typeof token === 'string' ? token : undefined
  if (!value || !verifyWaitlistLeaveToken(value)) return <WaitlistLeaveView status="invalid" />
  const [deactivates, offerMarketingOptOut] = await Promise.all([
    leaveDeactivatesAccount(value),
    leaveOffersMarketingOptOut(value),
  ])
  return <WaitlistLeaveConfirm token={value} deactivates={deactivates} offerMarketingOptOut={offerMarketingOptOut} />
}
