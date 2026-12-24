import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRouter } from 'next/navigation'
import { signIn } from 'next-auth/react'
import Login from './Login'

vi.mock('next-auth/react', () => ({
  signIn: vi.fn().mockResolvedValue({ error: null, code: undefined, ok: true, url: '/' }),
}))

function renderWithProviders(ui: React.ReactElement) {
  return render(ui)
}

describe('Login Page existing-account note', () => {
  it('shows the note when arriving from an invite link for an existing account', () => {
    render(<Login existingAccount />)
    expect(screen.getByText('You already have an account. Sign in.')).toBeInTheDocument()
  })

  it('shows no note by default', () => {
    render(<Login />)
    expect(screen.queryByText('You already have an account. Sign in.')).not.toBeInTheDocument()
  })
})

describe('Login Page signed-out note (a session cut off by a password change or reset)', () => {
  it('shows exactly "You\'ve been signed out. Sign in again to continue." when arriving with signedOut', () => {
    render(<Login signedOut />)
    expect(screen.getByRole('status')).toHaveTextContent("You've been signed out. Sign in again to continue.")
    expect(screen.getByText("You've been signed out. Sign in again to continue.")).toBeInTheDocument()
  })

  it('shows no signed-out note by default', () => {
    render(<Login />)
    expect(screen.queryByText(/signed out/i)).not.toBeInTheDocument()
  })

  it('shows only one note when both flags are set: the signed-out one wins', () => {
    render(<Login signedOut existingAccount />)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByText("You've been signed out. Sign in again to continue.")).toBeInTheDocument()
  })
})

describe('Login Page', () => {
  describe('Form Rendering', () => {
    it('renders the login form with required fields', () => {
      renderWithProviders(<Login />)

      expect(screen.getByText('Login to Your Account')).toBeInTheDocument()
      expect(screen.getByPlaceholderText('Enter your username')).toBeInTheDocument()
      expect(screen.getByPlaceholderText('Enter your password')).toBeInTheDocument()
    })

    it('displays welcome back message', () => {
      renderWithProviders(<Login />)

      expect(screen.getByText('Welcome Back')).toBeInTheDocument()
      expect(screen.getByText('Access your saved recipes and meal plans.')).toBeInTheDocument()
    })

    it('renders login button', () => {
      renderWithProviders(<Login />)

      expect(screen.getByRole('button', { name: /^login$/i })).toBeInTheDocument()
    })

    it('renders create account link', () => {
      renderWithProviders(<Login />)

      expect(screen.getByText("Don't have an account?")).toBeInTheDocument()
      const createAccountLink = screen.getByRole('link', { name: /create account/i })
      expect(createAccountLink).toBeInTheDocument()
      expect(createAccountLink).toHaveAttribute('href', '/create-account')
    })

    it('renders forgot password link', () => {
      renderWithProviders(<Login />)

      const forgotPasswordLink = screen.getByRole('link', { name: /forgot password/i })
      expect(forgotPasswordLink).toBeInTheDocument()
      expect(forgotPasswordLink).toHaveAttribute('href', '/forgot-password')
    })
  })

  describe('Form Validation', () => {
    it('disables login button when form is empty', () => {
      renderWithProviders(<Login />)

      const loginButton = screen.getByRole('button', { name: /^login$/i })
      expect(loginButton).toBeDisabled()
    })

    it('disables login button when username is empty', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Login />)

      const passwordInput = screen.getByPlaceholderText('Enter your password')
      await user.type(passwordInput, 'password123')

      const loginButton = screen.getByRole('button', { name: /^login$/i })
      expect(loginButton).toBeDisabled()
    })

    it('disables login button when password is empty', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Login />)

      const usernameInput = screen.getByPlaceholderText('Enter your username')
      await user.type(usernameInput, 'testuser')

      const loginButton = screen.getByRole('button', { name: /^login$/i })
      expect(loginButton).toBeDisabled()
    })

    it('enables login button when both fields are filled', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Login />)

      await user.type(screen.getByPlaceholderText('Enter your username'), 'testuser')
      await user.type(screen.getByPlaceholderText('Enter your password'), 'password123')

      const loginButton = screen.getByRole('button', { name: /^login$/i })
      expect(loginButton).not.toBeDisabled()
    })
  })

  describe('Input Fields', () => {
    it('accepts username input', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Login />)

      const usernameInput = screen.getByPlaceholderText('Enter your username')
      await user.type(usernameInput, 'testuser')

      expect(usernameInput).toHaveValue('testuser')
    })

    it('accepts email input', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Login />)

      const usernameInput = screen.getByPlaceholderText('Enter your username')
      await user.type(usernameInput, 'test@example.com')

      expect(usernameInput).toHaveValue('test@example.com')
    })

    it('accepts password input', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Login />)

      const passwordInput = screen.getByPlaceholderText('Enter your password')
      await user.type(passwordInput, 'mypassword')

      expect(passwordInput).toHaveValue('mypassword')
    })

    it('password field masks input', () => {
      renderWithProviders(<Login />)

      const passwordInput = screen.getByPlaceholderText('Enter your password')
      expect(passwordInput).toHaveAttribute('type', 'password')
    })

    it('password field has toggle mask button', () => {
      renderWithProviders(<Login />)

      const toggleButton = screen.getByRole('switch', { name: /show password/i })
      expect(toggleButton).toBeInTheDocument()
    })

    it('toggle mask button reveals and hides password', async () => {
      const user = userEvent.setup()
      renderWithProviders(<Login />)

      const passwordInput = screen.getByPlaceholderText('Enter your password')
      expect(passwordInput).toHaveAttribute('type', 'password')

      const toggleButton = screen.getByRole('switch', { name: /show password/i })
      await user.click(toggleButton)

      expect(passwordInput).toHaveAttribute('type', 'text')

      await user.click(screen.getByRole('switch', { name: /hide password/i }))
      expect(passwordInput).toHaveAttribute('type', 'password')
    })

    it('username field has correct autocomplete attribute', () => {
      renderWithProviders(<Login />)

      const usernameInput = screen.getByPlaceholderText('Enter your username')
      expect(usernameInput).toHaveAttribute('autocomplete', 'username')
    })

    it('password field has correct autocomplete attribute', () => {
      renderWithProviders(<Login />)

      const passwordInput = screen.getByPlaceholderText('Enter your password')
      expect(passwordInput).toHaveAttribute('autocomplete', 'current-password')
    })
  })

  describe('Form Submission', () => {

    it('does not submit form when pressing login with empty fields', () => {
      renderWithProviders(<Login />)

      const loginButton = screen.getByRole('button', { name: /^login$/i })
      expect(loginButton).toBeDisabled()

      // Should not be able to click disabled button
      expect(screen.queryByText('Welcome back! 👋')).not.toBeInTheDocument()
    })
  })

  describe('Navigation', () => {
    beforeEach(() => {
      vi.mocked(signIn).mockResolvedValue({ error: undefined, code: undefined, status: 200, ok: true, url: '/' })
    })

    it('renders cancel button linking to home', () => {
      renderWithProviders(<Login />)

      const cancelButton = screen.getByRole('link', { name: /cancel/i })
      expect(cancelButton).toHaveAttribute('href', '/')
    })

    it('redirects to home after successful login', async () => {
      const mockPush = vi.fn()
      vi.mocked(useRouter).mockReturnValue({ push: mockPush, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), bfcacheId: '' })

      const user = userEvent.setup()
      renderWithProviders(<Login />)

      await user.type(screen.getByPlaceholderText('Enter your username'), 'testuser')
      await user.type(screen.getByPlaceholderText('Enter your password'), 'password123')

      await user.click(screen.getByRole('button', { name: /^login$/i }))

      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith('/')
      })
    })
  })

  describe('Account Deactivation', () => {
    const deactivatedResult = { code: 'ACCOUNT_DEACTIVATED', error: 'CredentialsSignin', status: 401, ok: false, url: null }
    const successResult = { error: undefined, code: undefined, status: 200, ok: true, url: '/' }

    beforeEach(() => {
      vi.mocked(signIn).mockResolvedValue(successResult)
    })

    async function triggerDeactivatedLogin() {
      vi.mocked(signIn).mockResolvedValueOnce(deactivatedResult)
      const user = userEvent.setup()
      renderWithProviders(<Login />)
      await user.type(screen.getByPlaceholderText('Enter your username'), 'testuser')
      await user.type(screen.getByPlaceholderText('Enter your password'), 'mypassword')
      await user.click(screen.getByRole('button', { name: /^login$/i }))
      await waitFor(() => {
        expect(screen.getByText('Account Deactivated')).toBeInTheDocument()
      })
      return user
    }

    it('shows the reactivation prompt when sign-in returns ACCOUNT_DEACTIVATED', async () => {
      await triggerDeactivatedLogin()
      expect(screen.getByText(/Your account is currently deactivated/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /yes, reactivate my account/i })).toBeInTheDocument()
    })

    it('hides the login form when showing the reactivation prompt', async () => {
      await triggerDeactivatedLogin()
      expect(screen.queryByPlaceholderText('Enter your username')).not.toBeInTheDocument()
    })

    it('reactivates and redirects on confirmation', async () => {
      const mockPush = vi.fn()
      vi.mocked(useRouter).mockReturnValue({ push: mockPush, replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), bfcacheId: '' })
      vi.mocked(signIn).mockResolvedValueOnce(deactivatedResult).mockResolvedValueOnce(successResult)

      const user = await triggerDeactivatedLogin()
      await user.click(screen.getByRole('button', { name: /yes, reactivate my account/i }))

      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith('/')
      })
    })

    it('returns to the login form when cancel is clicked', async () => {
      const user = await triggerDeactivatedLogin()
      await user.click(screen.getByRole('button', { name: /cancel/i }))

      expect(screen.getByPlaceholderText('Enter your username')).toBeInTheDocument()
      expect(screen.queryByText('Account Deactivated')).not.toBeInTheDocument()
    })

    it('shows an error when the reactivation API call fails', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(new Response(
        JSON.stringify({ error: 'Too many attempts' }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      ))

      const user = await triggerDeactivatedLogin()
      await user.click(screen.getByRole('button', { name: /yes, reactivate my account/i }))

      await waitFor(() => {
        expect(screen.getByText('Too many attempts')).toBeInTheDocument()
      })
    })
  })

  describe('Hints and Labels', () => {
    it('displays hint for username field', () => {
      renderWithProviders(<Login />)

      expect(screen.getByText('Enter your username.')).toBeInTheDocument()
    })

    it('displays hint for password field', () => {
      renderWithProviders(<Login />)

      expect(screen.getByText('Enter your password.')).toBeInTheDocument()
    })

    it('username field has proper aria-describedby', () => {
      renderWithProviders(<Login />)

      const usernameInput = screen.getByPlaceholderText('Enter your username')
      expect(usernameInput).toHaveAttribute('aria-describedby', 'username-hint')
    })

    it('password field has proper aria-describedby', () => {
      renderWithProviders(<Login />)

      const passwordInput = screen.getByPlaceholderText('Enter your password')
      expect(passwordInput).toHaveAttribute('aria-describedby', 'password-hint')
    })
  })
})

describe('Waitlisted User sign-in (#379)', () => {
  it('shows the waitlist message and does not navigate when sign-in returns WAITLISTED', async () => {
    // Earlier describes leave queued mockResolvedValueOnce results behind; start from a clean mock.
    vi.mocked(signIn).mockReset()
    vi.mocked(signIn).mockResolvedValueOnce({ code: 'WAITLISTED', error: 'CredentialsSignin', status: 401, ok: false, url: null })
    const user = userEvent.setup()
    render(<Login />)
    await user.type(screen.getByPlaceholderText('Enter your username'), 'sam')
    await user.type(screen.getByPlaceholderText('Enter your password'), 'pw')
    await user.click(screen.getByRole('button', { name: /^login$/i }))
    expect(
      await screen.findByText("Your account is on the waitlist. We'll email you when your invite is ready."),
    ).toBeInTheDocument()
    expect(screen.queryByText('Invalid username or password')).not.toBeInTheDocument()
  })
})
