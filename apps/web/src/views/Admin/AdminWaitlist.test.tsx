import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminWaitlist from './AdminWaitlist'
import type { WaitlistAdminRow } from '@forkful/core/lib/api/waitlistAdmin'

const api = vi.hoisted(() => ({
  apiListWaitlist: vi.fn(),
  apiInvite: vi.fn(),
  apiRevokeInvite: vi.fn(),
  apiDeleteWaitlistEntry: vi.fn(),
  apiSendWaitlistNotice: vi.fn(),
}))
vi.mock('@forkful/core/lib/api/waitlistAdmin', () => api)

function row(over: Partial<WaitlistAdminRow>): WaitlistAdminRow {
  return {
    entryId: 1,
    email: 'pat@example.com',
    name: null,
    marketingEmailOptIn: false,
    dateAdded: '2026-11-20T12:00:00.000Z',
    inviteId: null,
    invited: false,
    hasAccount: false,
    ...over,
  }
}

const pending = row({ entryId: 1, email: 'pat@example.com', marketingEmailOptIn: true })
const invited = row({ entryId: 2, email: 'sam@example.com', invited: true, inviteId: 20, hasAccount: true })

function renderPage(emailsEnabled = true, inviteOnly = true) {
  return render(<AdminWaitlist emailsEnabled={emailsEnabled} inviteOnly={inviteOnly} />)
}

function rowOf(email: string) {
  return screen.getByText(email).closest('li') as HTMLElement
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset())
  api.apiListWaitlist.mockResolvedValue([pending, invited])
})

describe('AdminWaitlist', () => {
  it('shows skeleton rows while loading', () => {
    api.apiListWaitlist.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(screen.getAllByTestId('waitlist-skeleton')).toHaveLength(3)
  })

  it('shows the empty text', async () => {
    api.apiListWaitlist.mockResolvedValue([])
    renderPage()
    expect(await screen.findByText('No one is on the waitlist yet.')).toBeInTheDocument()
  })

  it('shows a banner with Retry when loading fails, and Retry reloads', async () => {
    api.apiListWaitlist.mockRejectedValueOnce(new Error('Boom'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom')
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('pat@example.com')).toBeInTheDocument()
  })

  it('lists entries with opt-in, Invited mark and has-account', async () => {
    renderPage()
    await screen.findByText('pat@example.com')
    expect(within(rowOf('pat@example.com')).getByText('Marketing opt-in')).toBeInTheDocument()
    expect(within(rowOf('pat@example.com')).getByRole('button', { name: 'Invite' })).toBeInTheDocument()
    const sam = rowOf('sam@example.com')
    expect(within(sam).getByText('Invited')).toBeInTheDocument()
    expect(within(sam).getByText('Has account')).toBeInTheDocument()
    expect(within(sam).getByRole('button', { name: 'Revoke' })).toBeInTheDocument()
    expect(within(sam).queryByRole('button', { name: 'Invite' })).toBeNull()
  })

  it('invites an entry, flips the row to Invited and toasts', async () => {
    api.apiInvite.mockResolvedValue({ status: 'created', inviteId: 9, email: 'pat@example.com', code: 'X', emailSent: true })
    renderPage()
    await screen.findByText('pat@example.com')
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: 'Invite' }))
    expect(api.apiInvite).toHaveBeenCalledWith({ entryId: 1 })
    expect(await screen.findByText('Invite sent to pat@example.com')).toBeInTheDocument()
    expect(within(rowOf('pat@example.com')).getByText('Invited')).toBeInTheDocument()
  })

  it('toasts that the email was not sent when emails are disabled', async () => {
    api.apiInvite.mockResolvedValue({ status: 'created', inviteId: 9, email: 'pat@example.com', code: 'X', emailSent: true })
    renderPage(false)
    await screen.findByText('pat@example.com')
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: 'Invite' }))
    expect(await screen.findByText('Invite created (email not sent in this environment)')).toBeInTheDocument()
  })

  it('shows a row-level error and keeps the row usable when an invite fails', async () => {
    api.apiInvite.mockRejectedValue(new Error('Something went wrong'))
    renderPage()
    await screen.findByText('pat@example.com')
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: 'Invite' }))
    expect(await within(rowOf('pat@example.com')).findByRole('alert')).toHaveTextContent('Something went wrong')
    expect(within(rowOf('pat@example.com')).getByRole('button', { name: 'Invite' })).toBeEnabled()
  })

  it('shows a row note for Already invited as neutral, but the same API error text stays a red error', async () => {
    api.apiInvite.mockResolvedValueOnce({ status: 'already-invited' })
    renderPage()
    await screen.findByText('pat@example.com')
    const pat = () => rowOf('pat@example.com')
    await userEvent.click(within(pat()).getByRole('button', { name: 'Invite' }))
    const note = await within(pat()).findByText('Already invited')
    expect(note.className).toContain('is-note')
    expect(within(pat()).queryByRole('alert')).toBeNull()

    api.apiInvite.mockRejectedValueOnce(new Error('Already invited'))
    await userEvent.click(within(pat()).getByRole('button', { name: 'Invite' }))
    await waitFor(() => expect(within(pat()).getByRole('alert')).toHaveTextContent('Already invited'))
    expect(within(pat()).getByRole('alert').className).toContain('is-error')
  })

  describe('waitlist notice', () => {
    const sendButton = () => screen.getByRole('button', { name: 'Send waitlist notice' })

    it('disables the button and explains why when invite-only is off', async () => {
      renderPage(true, false)
      expect(sendButton()).toBeDisabled()
      expect(screen.getByText(/invite-only is off/i)).toBeInTheDocument()
      await userEvent.setup().click(sendButton())
      expect(api.apiSendWaitlistNotice).not.toHaveBeenCalled()
    })

    it('keeps the button enabled when invite-only is on', () => {
      renderPage(true, true)
      expect(sendButton()).toBeEnabled()
      expect(screen.queryByText(/invite-only is off/i)).not.toBeInTheDocument()
    })

    it('sends the notice and reports how many accounts it went to', async () => {
      api.apiSendWaitlistNotice.mockResolvedValue({ sent: 3, failed: 0 })
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(sendButton())
      expect(api.apiSendWaitlistNotice).toHaveBeenCalledTimes(1)
      expect(await screen.findByText('Notice sent to 3 accounts')).toBeInTheDocument()
    })

    it('says Already sent to everyone when nothing was left to send', async () => {
      api.apiSendWaitlistNotice.mockResolvedValue({ sent: 0, failed: 0 })
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(sendButton())
      expect(await screen.findByText('Already sent to everyone')).toBeInTheDocument()
    })

    it('says the email was not sent when emails are disabled in this environment', async () => {
      api.apiSendWaitlistNotice.mockResolvedValue({ sent: 2, failed: 0 })
      renderPage(false)
      await screen.findByText('pat@example.com')
      await userEvent.click(sendButton())
      expect(await screen.findByText('Notice recorded for 2 accounts (email not sent in this environment)')).toBeInTheDocument()
    })

    it('reports failures as an error and keeps the button usable so a click retries them', async () => {
      api.apiSendWaitlistNotice.mockResolvedValue({ sent: 2, failed: 1 })
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(sendButton())
      expect(await screen.findByRole('alert')).toHaveTextContent('Notice sent to 2 accounts, 1 failed. Click again to retry.')
      expect(sendButton()).toBeEnabled()
    })

    it('shows the error when the request fails', async () => {
      api.apiSendWaitlistNotice.mockRejectedValue(new Error('Something went wrong'))
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(sendButton())
      expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong')
      expect(sendButton()).toBeEnabled()
    })

    it('disables the button while sending so a double click sends once', async () => {
      let resolve!: (v: { sent: number; failed: number }) => void
      api.apiSendWaitlistNotice.mockReturnValue(new Promise((r) => { resolve = r }))
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(sendButton())
      expect(sendButton()).toBeDisabled()
      resolve({ sent: 1, failed: 0 })
      await screen.findByText('Notice sent to 1 account')
      expect(api.apiSendWaitlistNotice).toHaveBeenCalledTimes(1)
    })
  })

  describe('focus', () => {
    const btn = (email: string, name: string | RegExp) => within(rowOf(email)).getByRole('button', { name })

    it('moves focus to Cancel (the safe choice) when the confirm pair opens, and back to the opener on Cancel', async () => {
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(btn('pat@example.com', 'Delete'))
      expect(btn('pat@example.com', /^Cancel/)).toHaveFocus()
      await userEvent.keyboard('{Enter}')
      expect(btn('pat@example.com', 'Delete')).toHaveFocus()
    })

    it('Escape cancels the confirm and restores focus to the opener', async () => {
      renderPage()
      await screen.findByText('sam@example.com')
      await userEvent.click(btn('sam@example.com', 'Revoke'))
      await userEvent.keyboard('{Escape}')
      expect(api.apiRevokeInvite).not.toHaveBeenCalled()
      expect(btn('sam@example.com', 'Revoke')).toHaveFocus()
    })

    it('keeps focus in the row after a confirmed revoke and after a failed delete', async () => {
      api.apiRevokeInvite.mockResolvedValue(undefined)
      renderPage()
      await screen.findByText('sam@example.com')
      await userEvent.click(btn('sam@example.com', 'Revoke'))
      await userEvent.click(btn('sam@example.com', /^Confirm/))
      await waitFor(() => expect(rowOf('sam@example.com').contains(document.activeElement)).toBe(true))

      api.apiDeleteWaitlistEntry.mockRejectedValue(new Error('Nope'))
      await userEvent.click(btn('pat@example.com', 'Delete'))
      await userEvent.click(btn('pat@example.com', /^Confirm/))
      await within(rowOf('pat@example.com')).findByRole('alert')
      expect(rowOf('pat@example.com').contains(document.activeElement)).toBe(true)
    })

    it('moves focus to Revoke after a successful Invite', async () => {
      api.apiInvite.mockResolvedValueOnce({ status: 'created', inviteId: 9, email: 'pat@example.com', code: 'X', emailSent: true })
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(btn('pat@example.com', 'Invite'))
      await waitFor(() => expect(btn('pat@example.com', 'Revoke')).toHaveFocus())
    })

    it('leaves focus on Invite when the invite fails', async () => {
      api.apiInvite.mockRejectedValueOnce(new Error('Nope'))
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(btn('pat@example.com', 'Invite'))
      await within(rowOf('pat@example.com')).findByRole('alert')
      expect(btn('pat@example.com', 'Invite')).toHaveFocus()
    })

    it('moves focus to a remaining row when the confirmed row disappears', async () => {
      api.apiDeleteWaitlistEntry.mockResolvedValue(undefined)
      renderPage()
      await screen.findByText('pat@example.com')
      await userEvent.click(btn('pat@example.com', 'Delete'))
      await userEvent.click(btn('pat@example.com', /^Confirm/))
      await waitFor(() => expect(screen.queryByText('pat@example.com')).toBeNull())
      expect(document.activeElement).not.toBe(document.body)
      expect(rowOf('sam@example.com').contains(document.activeElement)).toBe(true)
    })
  })

  it('keeps an Invited entry as an invite-only row after Delete (Invited and Revoke, no Delete)', async () => {
    api.apiDeleteWaitlistEntry.mockResolvedValue(undefined)
    renderPage()
    await screen.findByText('sam@example.com')
    await userEvent.click(within(rowOf('sam@example.com')).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(rowOf('sam@example.com')).getByRole('button', { name: /^Confirm/ }))
    await waitFor(() => expect(within(rowOf('sam@example.com')).queryByRole('button', { name: 'Delete' })).toBeNull())
    expect(within(rowOf('sam@example.com')).getByText('Invited')).toBeInTheDocument()
    expect(within(rowOf('sam@example.com')).getByRole('button', { name: 'Revoke' })).toBeInTheDocument()
  })

  it('links the email field to its message with aria-describedby', async () => {
    renderPage()
    await screen.findByText('pat@example.com')
    await userEvent.type(screen.getByLabelText('Invite an email'), 'pat@')
    await userEvent.click(screen.getByRole('button', { name: 'Send invite' }))
    expect(screen.getByLabelText('Invite an email')).toHaveAccessibleDescription('Enter a valid email like pat@example.com')
  })

  it('revokes after an inline confirm', async () => {
    api.apiRevokeInvite.mockResolvedValue(undefined)
    renderPage()
    await screen.findByText('sam@example.com')
    await userEvent.click(within(rowOf('sam@example.com')).getByRole('button', { name: 'Revoke' }))
    expect(api.apiRevokeInvite).not.toHaveBeenCalled()
    const sam = within(rowOf('sam@example.com'))
    // Buttons only: no confirmation sentence. The accessible names say which action they confirm.
    expect(sam.queryByText(/Revoke the invite/)).toBeNull()
    expect(sam.getByRole('button', { name: 'Confirm revoke for sam@example.com' })).toBeInTheDocument()
    expect(sam.getByRole('button', { name: 'Cancel revoke for sam@example.com' })).toBeInTheDocument()
    expect(sam.queryByRole('button', { name: 'Revoke' })).toBeNull()
    await userEvent.click(within(rowOf('sam@example.com')).getByRole('button', { name: /^Confirm/ }))
    expect(api.apiRevokeInvite).toHaveBeenCalledWith(20)
    await waitFor(() => expect(within(rowOf('sam@example.com')).queryByText('Invited')).toBeNull())
  })

  it('cancels a confirm without calling the API', async () => {
    renderPage()
    await screen.findByText('pat@example.com')
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: 'Delete' }))
    const pat = within(rowOf('pat@example.com'))
    expect(pat.queryByText(/from the waitlist/)).toBeNull()
    expect(pat.getByRole('button', { name: 'Confirm delete for pat@example.com' })).toBeInTheDocument()
    expect(pat.getByRole('button', { name: 'Cancel delete for pat@example.com' })).toBeInTheDocument()
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: /^Cancel/ }))
    expect(api.apiDeleteWaitlistEntry).not.toHaveBeenCalled()
    expect(within(rowOf('pat@example.com')).getByRole('button', { name: 'Delete' })).toBeInTheDocument()
  })

  it('deletes an entry after confirm and removes the row', async () => {
    api.apiDeleteWaitlistEntry.mockResolvedValue(undefined)
    renderPage()
    await screen.findByText('pat@example.com')
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: /^Confirm/ }))
    expect(api.apiDeleteWaitlistEntry).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByText('pat@example.com')).toBeNull())
  })

  it('shows a row error when delete fails', async () => {
    api.apiDeleteWaitlistEntry.mockRejectedValue(new Error('Nope'))
    renderPage()
    await screen.findByText('pat@example.com')
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(rowOf('pat@example.com')).getByRole('button', { name: /^Confirm/ }))
    expect(await within(rowOf('pat@example.com')).findByRole('alert')).toHaveTextContent('Nope')
    expect(screen.getByText('pat@example.com')).toBeInTheDocument()
  })

  describe('Invite an email box', () => {
    async function submit(value: string) {
      await screen.findByText('pat@example.com')
      await userEvent.type(screen.getByLabelText('Invite an email'), value)
      await userEvent.click(screen.getByRole('button', { name: 'Send invite' }))
    }

    it('invites a valid email and toasts', async () => {
      api.apiInvite.mockResolvedValue({ status: 'created', inviteId: 5, email: 'new@example.com', code: 'X', emailSent: true })
      renderPage()
      await submit('new@example.com')
      expect(api.apiInvite).toHaveBeenCalledWith({ email: 'new@example.com' })
      expect(await screen.findByText('Invite sent to new@example.com')).toBeInTheDocument()
    })

    it('shows a validation error under the field and does not call the API', async () => {
      renderPage()
      await submit('pat@')
      expect(screen.getByText('Enter a valid email like pat@example.com')).toBeInTheDocument()
      expect(api.apiInvite).not.toHaveBeenCalled()
    })

    it('shows Already invited as a neutral note, not an error', async () => {
      api.apiInvite.mockResolvedValue({ status: 'already-invited' })
      renderPage()
      await submit('sam@example.com')
      const note = await screen.findByText('Already invited')
      expect(note).toBeInTheDocument()
      expect(note.closest('[role="alert"]')).toBeNull()
      expect(screen.queryByText(/Invite sent/)).toBeNull()
    })

    it('shows a failure message under the field', async () => {
      api.apiInvite.mockRejectedValue(new Error('Server down'))
      renderPage()
      await submit('new@example.com')
      expect(await screen.findByText('Server down')).toBeInTheDocument()
    })
  })

  it('keeps Invite on a "Has account" row and marks it Invited afterwards', async () => {
    const withAccount = row({ entryId: 3, email: 'kim@example.com', hasAccount: true })
    api.apiListWaitlist.mockResolvedValue([withAccount])
    api.apiInvite.mockResolvedValue({ status: 'created', inviteId: 31, email: 'kim@example.com', code: 'C', emailSent: true })
    renderPage()
    const li = await waitFor(() => rowOf('kim@example.com'))
    expect(within(li).getByText('Has account')).toBeInTheDocument()
    await userEvent.click(within(li).getByRole('button', { name: 'Invite' }))
    await waitFor(() => expect(within(rowOf('kim@example.com')).getByText('Invited')).toBeInTheDocument())
    expect(api.apiInvite).toHaveBeenCalledWith({ entryId: 3 })
  })
})
