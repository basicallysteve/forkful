import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminRequirePasswordReset from './AdminRequirePasswordReset'
import { ApiError } from '@forkful/core/lib/api/errors'

const api = vi.hoisted(() => ({ apiRequirePasswordReset: vi.fn() }))
vi.mock('@forkful/core/lib/api/adminUsers', () => api)

const button = () => screen.getByRole('button', { name: 'Require a password reset' })

async function typeName(name: string) {
  await userEvent.type(screen.getByLabelText('Username'), name)
}

beforeEach(() => {
  api.apiRequirePasswordReset.mockReset().mockResolvedValue(undefined)
})

describe('AdminRequirePasswordReset', () => {
  it('asks for confirmation naming the user and does nothing until confirmed', async () => {
    render(<AdminRequirePasswordReset />)
    await typeName('pat')
    await userEvent.click(button())
    expect(screen.getByText(/sign pat out of every device/i)).toBeInTheDocument()
    expect(api.apiRequirePasswordReset).not.toHaveBeenCalled()
  })

  it('Cancel closes the confirm step without calling the API', async () => {
    render(<AdminRequirePasswordReset />)
    await typeName('pat')
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
    expect(api.apiRequirePasswordReset).not.toHaveBeenCalled()
  })

  it('Confirm sends the trimmed username, then shows a success message and clears the field', async () => {
    render(<AdminRequirePasswordReset />)
    await typeName('  pat ')
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(api.apiRequirePasswordReset).toHaveBeenCalledWith('pat'))
    expect(await screen.findByText('pat is signed out everywhere and must reset their password at next sign-in.')).toBeInTheDocument()
    expect(screen.getByLabelText('Username')).toHaveValue('')
  })

  it('does not open the confirm step for an empty username and says why', async () => {
    render(<AdminRequirePasswordReset />)
    await userEvent.click(button())
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a username')
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('shows the 404 message for an unknown user', async () => {
    api.apiRequirePasswordReset.mockRejectedValue(new ApiError({ status: 404, kind: 'not_found', message: 'User not found' }))
    render(<AdminRequirePasswordReset />)
    await typeName('nobody')
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('User not found')
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('shows the 409 Google message for an account with no password', async () => {
    api.apiRequirePasswordReset.mockRejectedValue(
      new ApiError({ status: 409, kind: 'invalid', message: 'This account signs in with Google and has no password' }),
    )
    render(<AdminRequirePasswordReset />)
    await typeName('gina')
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('This account signs in with Google and has no password')
  })

  it('disables Confirm while the request is in flight', async () => {
    api.apiRequirePasswordReset.mockReturnValue(new Promise(() => {}))
    render(<AdminRequirePasswordReset />)
    await typeName('pat')
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  })

  it('says the username is too long instead of "Enter a username" for over-limit input', async () => {
    render(<AdminRequirePasswordReset />)
    await userEvent.click(screen.getByLabelText('Username'))
    await userEvent.paste('x'.repeat(300))
    await userEvent.click(button())
    expect(screen.getByRole('alert')).toHaveTextContent('Username is too long')
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
    expect(api.apiRequirePasswordReset).not.toHaveBeenCalled()
  })

  it('moves focus to Confirm when the confirm step opens, with Cancel still reachable', async () => {
    render(<AdminRequirePasswordReset />)
    await typeName('pat')
    await userEvent.click(button())
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })
})
