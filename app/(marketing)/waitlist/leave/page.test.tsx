import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const mockLeave = vi.fn()
const mockVerify = vi.fn()
const mockDeactivates = vi.fn()
const mockOffers = vi.fn()
vi.mock('@/lib/waitlist', () => ({
  leaveWaitlist: (...a: unknown[]) => mockLeave(...a),
  verifyWaitlistLeaveToken: (...a: unknown[]) => mockVerify(...a),
  leaveDeactivatesAccount: (...a: unknown[]) => mockDeactivates(...a),
  leaveOffersMarketingOptOut: (...a: unknown[]) => mockOffers(...a),
}))

import WaitlistLeavePage from './page'

beforeEach(() => {
  mockLeave.mockReset()
  mockVerify.mockReset()
  mockDeactivates.mockReset().mockResolvedValue(false)
  mockOffers.mockReset().mockResolvedValue(false)
})

async function renderPage(token?: string) {
  const ui = await WaitlistLeavePage({ searchParams: Promise.resolve(token === undefined ? {} : { token }) })
  render(ui)
}

describe('GET /waitlist/leave', () => {
  it('shows a confirmation button for a valid token and does NOT delete', async () => {
    mockVerify.mockReturnValue('sam@example.com')
    await renderPage('good-token')
    expect(screen.getByRole('button', { name: 'Remove me from the waitlist' })).toBeInTheDocument()
    expect(screen.queryByText("You've been removed from the waitlist")).not.toBeInTheDocument()
    expect(mockLeave).not.toHaveBeenCalled()
  })

  it('shows "This link is invalid" for a tampered token and deletes nothing', async () => {
    mockVerify.mockReturnValue(null)
    await renderPage('bad-token')
    expect(screen.getByText('This link is invalid')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove me from the waitlist' })).not.toBeInTheDocument()
    expect(mockLeave).not.toHaveBeenCalled()
  })

  it('shows "This link is invalid" when the token is missing', async () => {
    await renderPage()
    expect(screen.getByText('This link is invalid')).toBeInTheDocument()
    expect(mockLeave).not.toHaveBeenCalled()
  })

  it('for a notice recipient, says plainly that the account will be deactivated and does NOT deactivate', async () => {
    mockVerify.mockReturnValue('pat@example.com')
    mockDeactivates.mockResolvedValue(true)
    await renderPage('good-token')
    expect(screen.getByRole('heading', { name: 'Leave the waitlist and deactivate your account?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Leave and deactivate my account' })).toBeInTheDocument()
    expect(mockLeave).not.toHaveBeenCalled()
  })

  it('does not look up an account for an invalid token', async () => {
    mockVerify.mockReturnValue(null)
    await renderPage('bad-token')
    expect(mockDeactivates).not.toHaveBeenCalled()
  })

  it('offers the marketing opt-out checkbox (checked) when the lib says the account qualifies', async () => {
    mockVerify.mockReturnValue('sam@example.com')
    mockOffers.mockResolvedValue(true)
    await renderPage('good-token')
    expect(screen.getByRole('checkbox', { name: 'Also stop marketing emails from EatForkful' })).toBeChecked()
  })

  it('shows no checkbox when the account does not qualify (no account or already opted out)', async () => {
    mockVerify.mockReturnValue('sam@example.com')
    await renderPage('good-token')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('does not look up the opt-out offer for an invalid token', async () => {
    mockVerify.mockReturnValue(null)
    await renderPage('bad-token')
    expect(mockOffers).not.toHaveBeenCalled()
  })
})
