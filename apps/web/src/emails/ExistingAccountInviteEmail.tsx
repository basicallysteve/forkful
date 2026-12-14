import { BaseEmail } from './BaseEmail'

interface Props {
  /** Link to /login. */
  signInUrl: string
  /** Link to /forgot-password. */
  resetUrl: string
}

const linkStyle = { color: '#10b981', fontWeight: 600 }

/** Sent when an admin invites an email that already has an account: no code, just sign in (#772). */
export function ExistingAccountInviteEmail({ signInUrl, resetUrl }: Props) {
  return (
    <BaseEmail
      subject="Your invite is ready"
      previewText="Your Forkful invite is ready. Sign in to get started."
      variant="functional"
    >
      <h1 style={{ margin: '0 0 20px', fontSize: 24, fontWeight: 700, color: '#09090b' }}>
        Your invite is ready
      </h1>

      <p style={{ margin: '0 0 24px' }}>
        Your Forkful invite is ready. You already have an account with this email, so just sign in to get started.
      </p>

      <table cellPadding={0} cellSpacing={0} style={{ marginBottom: 24 }}>
        <tbody>
          <tr>
            <td style={{ borderRadius: 8, backgroundColor: '#10b981' }}>
              <a
                href={signInUrl}
                style={{
                  display: 'inline-block',
                  padding: '12px 28px',
                  fontSize: 15,
                  fontWeight: 600,
                  color: '#ffffff',
                  textDecoration: 'none',
                  borderRadius: 8,
                }}
              >
                Sign in
              </a>
            </td>
          </tr>
        </tbody>
      </table>

      <p style={{ margin: 0, fontSize: 13, color: '#71717a' }}>
        Forgot your password?{' '}
        <a href={resetUrl} style={linkStyle}>Reset it</a>
      </p>
    </BaseEmail>
  )
}
