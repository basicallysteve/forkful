import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WaitlistLeaveConfirm from './WaitlistLeaveConfirm'

function res(status: number, body: object) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

beforeEach(() => {
  vi.mocked(fetch).mockReset()
})

describe('WaitlistLeaveConfirm', () => {
  it('removes nothing until the button is pressed', () => {
    render(<WaitlistLeaveConfirm token="tok" />)
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Remove me from the waitlist' })).toBeInTheDocument()
  })

  it('POSTs the token and then confirms the removal', async () => {
    vi.mocked(fetch).mockImplementation(() => res(200, { ok: true }))
    const user = userEvent.setup()
    render(<WaitlistLeaveConfirm token="tok" />)
    await user.click(screen.getByRole('button', { name: 'Remove me from the waitlist' }))
    expect(await screen.findByText("You've been removed from the waitlist")).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/waitlist/leave', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ token: 'tok' }),
    }))
  })

  it('moves focus to the confirmation heading after a successful removal', async () => {
    vi.mocked(fetch).mockImplementation(() => res(200, { ok: true }))
    const user = userEvent.setup()
    render(<WaitlistLeaveConfirm token="tok" />)
    await user.click(screen.getByRole('button', { name: 'Remove me from the waitlist' }))
    const heading = await screen.findByRole('heading', { name: "You've been removed from the waitlist" })
    expect(heading).toHaveFocus()
  })

  it('shows "This link is invalid" when the server rejects the token', async () => {
    vi.mocked(fetch).mockImplementation(() => res(400, { error: 'This link is invalid' }))
    const user = userEvent.setup()
    render(<WaitlistLeaveConfirm token="tok" />)
    await user.click(screen.getByRole('button', { name: 'Remove me from the waitlist' }))
    expect(await screen.findByText('This link is invalid')).toBeInTheDocument()
  })

  it('shows an error and keeps the button when the request fails', async () => {
    vi.mocked(fetch).mockImplementation(() => Promise.reject(new Error('offline')))
    const user = userEvent.setup()
    render(<WaitlistLeaveConfirm token="tok" />)
    await user.click(screen.getByRole('button', { name: 'Remove me from the waitlist' }))
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove me from the waitlist' })).toBeInTheDocument()
  })

  describe('when leaving also deactivates the account', () => {
    it('states what will happen and changes nothing until the button is pressed', () => {
      render(<WaitlistLeaveConfirm token="tok" deactivates />)
      expect(fetch).not.toHaveBeenCalled()
      expect(screen.getByRole('heading', { name: 'Leave the waitlist and deactivate your account?' })).toBeInTheDocument()
      expect(screen.getByText(/your account will be deactivated/i)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Remove me from the waitlist' })).not.toBeInTheDocument()
    })

    it('POSTs the token and then confirms the deactivation', async () => {
      vi.mocked(fetch).mockImplementation(() => res(200, { ok: true }))
      const user = userEvent.setup()
      render(<WaitlistLeaveConfirm token="tok" deactivates />)
      await user.click(screen.getByRole('button', { name: 'Leave and deactivate my account' }))
      expect(await screen.findByRole('heading', { name: 'Your account has been deactivated' })).toBeInTheDocument()
      expect(fetch).toHaveBeenCalledWith('/api/waitlist/leave', expect.objectContaining({ body: JSON.stringify({ token: 'tok' }) }))
    })
  })

  describe('marketing opt-out for an account that stays active', () => {
    const label = 'Also stop marketing emails from EatForkful'

    it('shows no checkbox unless the page offers it', () => {
      render(<WaitlistLeaveConfirm token="tok" />)
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    })

    it('shows the checkbox checked by default with the approved label and hint', () => {
      render(<WaitlistLeaveConfirm token="tok" offerMarketingOptOut />)
      expect(screen.getByRole('checkbox', { name: label })).toBeChecked()
      expect(screen.getByText('(you can turn them back on in Settings)')).toBeInTheDocument()
    })

    it('sends optOutMarketing: true when left checked', async () => {
      vi.mocked(fetch).mockImplementation(() => res(200, { ok: true }))
      const user = userEvent.setup()
      render(<WaitlistLeaveConfirm token="tok" offerMarketingOptOut />)
      await user.click(screen.getByRole('button', { name: 'Remove me from the waitlist' }))
      expect(fetch).toHaveBeenCalledWith('/api/waitlist/leave', expect.objectContaining({
        body: JSON.stringify({ token: 'tok', optOutMarketing: true }),
      }))
    })

    it('sends optOutMarketing: false when unchecked', async () => {
      vi.mocked(fetch).mockImplementation(() => res(200, { ok: true }))
      const user = userEvent.setup()
      render(<WaitlistLeaveConfirm token="tok" offerMarketingOptOut />)
      await user.click(screen.getByRole('checkbox', { name: label }))
      expect(screen.getByRole('checkbox', { name: label })).not.toBeChecked()
      await user.click(screen.getByRole('button', { name: 'Remove me from the waitlist' }))
      expect(fetch).toHaveBeenCalledWith('/api/waitlist/leave', expect.objectContaining({
        body: JSON.stringify({ token: 'tok', optOutMarketing: false }),
      }))
    })

    it('does not show the checkbox for an account being deactivated', () => {
      render(<WaitlistLeaveConfirm token="tok" deactivates offerMarketingOptOut />)
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    })
  })
})
