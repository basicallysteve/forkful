import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminRequirePasswordResetAll from './AdminRequirePasswordResetAll'
import { ApiError } from '@forkful/core/lib/api/errors'

const api = vi.hoisted(() => ({ apiPreviewPasswordResetAll: vi.fn(), apiRequirePasswordResetAll: vi.fn() }))
vi.mock('@forkful/core/lib/api/adminUsers', async (orig) => ({ ...(await orig<object>()), ...api }))

/** Calls the button's React onClick twice before React re-renders: what a same-tick double-click does if the DOM has not yet been disabled. */
function clickTwiceInOneTick(button: HTMLElement) {
  const key = Object.keys(button).find((k) => k.startsWith('__reactProps'))!
  const onClick = (button as unknown as Record<string, { onClick: () => void }>)[key].onClick
  act(() => {
    onClick()
    onClick()
  })
}

const start = () => screen.getByRole('button', { name: 'Require a reset for all users' })

beforeEach(() => {
  api.apiPreviewPasswordResetAll.mockReset().mockResolvedValue({ affected: 7, skippedOAuth: 2 })
  api.apiRequirePasswordResetAll.mockReset().mockResolvedValue({ affected: 7, skippedOAuth: 2 })
})

describe('AdminRequirePasswordResetAll', () => {
  it('shows the count from the preview and changes nothing yet', async () => {
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    expect(await screen.findByText(/This will sign out 7 users on every device/)).toBeInTheDocument()
    expect(api.apiRequirePasswordResetAll).not.toHaveBeenCalled()
  })

  it('keeps Confirm disabled until RESET ALL is typed exactly', async () => {
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    await screen.findByText(/This will sign out 7 users/)
    const confirm = screen.getByRole('button', { name: 'Confirm' })
    await userEvent.type(screen.getByLabelText('Type RESET ALL to confirm'), 'reset all')
    expect(confirm).toBeDisabled()
    await userEvent.clear(screen.getByLabelText('Type RESET ALL to confirm'))
    await userEvent.type(screen.getByLabelText('Type RESET ALL to confirm'), 'RESET ALL')
    expect(confirm).toBeEnabled()
  })

  it('confirming runs it and reports who was signed out and who was skipped', async () => {
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    await screen.findByText(/This will sign out 7 users/)
    await userEvent.type(screen.getByLabelText('Type RESET ALL to confirm'), 'RESET ALL')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(api.apiRequirePasswordResetAll).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('7 users signed out and must reset their password. 2 Google-only accounts skipped.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Type RESET ALL to confirm')).not.toBeInTheDocument()
  })

  it('uses the singular for one user and omits the skipped sentence when none', async () => {
    api.apiPreviewPasswordResetAll.mockResolvedValue({ affected: 1, skippedOAuth: 0 })
    api.apiRequirePasswordResetAll.mockResolvedValue({ affected: 1, skippedOAuth: 0 })
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    expect(await screen.findByText(/This will sign out 1 user\b/)).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Type RESET ALL to confirm'), 'RESET ALL')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText('1 user signed out and must reset their password.')).toBeInTheDocument()
  })

  it('Cancel closes the confirm step without running it', async () => {
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    await screen.findByText(/This will sign out 7 users/)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
    expect(api.apiRequirePasswordResetAll).not.toHaveBeenCalled()
  })

  it('says so and offers no confirm when nobody would be affected', async () => {
    api.apiPreviewPasswordResetAll.mockResolvedValue({ affected: 0, skippedOAuth: 0 })
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    expect(await screen.findByText('No other users have a password to reset.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('shows the error when the preview fails', async () => {
    api.apiPreviewPasswordResetAll.mockRejectedValue(new ApiError({ status: 403, kind: 'forbidden', message: 'Forbidden' }))
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden')
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('disables Confirm while the request is in flight', async () => {
    api.apiRequirePasswordResetAll.mockReturnValue(new Promise(() => {}))
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    await screen.findByText(/This will sign out 7 users/)
    await userEvent.type(screen.getByLabelText('Type RESET ALL to confirm'), 'RESET ALL')
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  })

  it('a double-click in the same tick starts the preview once (useSubmitGuard)', async () => {
    api.apiPreviewPasswordResetAll.mockReturnValue(new Promise(() => {}))
    render(<AdminRequirePasswordResetAll />)
    clickTwiceInOneTick(start())
    expect(api.apiPreviewPasswordResetAll).toHaveBeenCalledTimes(1)
  })

  it('a double-click in the same tick on Confirm runs it once (useSubmitGuard)', async () => {
    render(<AdminRequirePasswordResetAll />)
    await userEvent.click(start())
    await screen.findByText(/This will sign out 7 users/)
    await userEvent.type(screen.getByLabelText('Type RESET ALL to confirm'), 'RESET ALL')
    const confirm = screen.getByRole('button', { name: 'Confirm' })
    clickTwiceInOneTick(confirm)
    await waitFor(() => expect(api.apiRequirePasswordResetAll).toHaveBeenCalledTimes(1))
  })
})
