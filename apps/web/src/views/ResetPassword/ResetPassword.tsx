'use client'

import { useState, useMemo } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Password } from 'primereact/password'
import { apiResetPassword, serverMessageOrGeneric } from '@forkful/core/lib/api/auth'
import { PASSWORD_RESET_COPY } from '@forkful/core/utils/passwordResetCopy'
import { validatePassword, isPasswordStrong } from '@forkful/core/utils/password'

type State =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'success' }
  | { phase: 'error'; message: string }

function ResetPassword() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { update } = useSession()

  const token = searchParams.get('token')
  const isTokenMode = !!token

  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [state, setState] = useState<State>({ phase: 'idle' })

  const validation = useMemo(() => validatePassword(newPassword), [newPassword])
  const passwordIsValid = useMemo(() => isPasswordStrong(newPassword), [newPassword])
  const passwordsMatch = useMemo(
    () => newPassword === confirmPassword && confirmPassword.length > 0,
    [newPassword, confirmPassword],
  )
  const canSubmit = passwordIsValid && passwordsMatch && state.phase !== 'loading'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setState({ phase: 'loading' })
    try {
      const data = await apiResetPassword(isTokenMode ? { token, newPassword } : { newPassword })

      if (!isTokenMode && data.passwordChangedAt) {
        // Forced mode: this browser stays signed in (the change signed the others out); the proof says it is this one
        await update({ passwordChangedAt: data.passwordChangedAt, refreshProof: data.refreshProof })
        router.push('/')
        return
      }

      setState({ phase: 'success' })
    } catch (err) {
      setState({ phase: 'error', message: serverMessageOrGeneric(err) })
    }
  }

  // Forced mode (ADR-0043): users never see breach wording, only this.
  const heading = isTokenMode ? 'Set a New Password' : PASSWORD_RESET_COPY.title
  const subheading = isTokenMode
    ? 'Choose a strong password for your account.'
    : PASSWORD_RESET_COPY.body
  const submitLabel = isTokenMode ? 'Set New Password' : PASSWORD_RESET_COPY.button

  return (
    <div className="login">
      <div className="account-content">
        <header className="account-header">
          <div>
            <p className="account-label">Account Security</p>
            <h2 className="account-name">{heading}</h2>
            <p className="account-helper">{subheading}</p>
          </div>
        </header>

        <section className="account-panel">
          <div className="panel-toolbar">
            <div className="toolbar-tabs">
              <span className="tab is-active">New Password</span>
            </div>
          </div>

          <div className="panel-content">
            {state.phase === 'success' && (
              <div className="success-message">
                <h2>Password updated</h2>
                <p>Your password has been changed. Please log in with your new password.</p>
                <Link href="/login" className="primary-button">Go to Login</Link>
              </div>
            )}

            {state.phase !== 'success' && (
              <form className="account-form" onSubmit={handleSubmit}>
                <div className="form-grid">
                  <div className={`form-field form-field-full ${newPassword.length > 0 && !passwordIsValid ? 'has-error' : ''}`}>
                    <span className="field-label">New Password</span>
                    <Password
                      className={`password-input ${newPassword.length > 0 && !passwordIsValid ? 'input-error' : ''}`}
                      value={newPassword}
                      placeholder="Create a strong password"
                      onChange={(e) => setNewPassword(e.target.value)}
                      toggleMask
                      feedback={false}
                      aria-describedby="password-requirements"
                      autoComplete="new-password"
                      autoFocus
                    />
                    <div id="password-requirements" className="password-requirements">
                      <span className={`requirement ${validation.hasMinLength ? 'valid' : ''}`}>{validation.hasMinLength ? '✓' : '○'} At least 8 characters</span>
                      <span className={`requirement ${validation.hasUppercase ? 'valid' : ''}`}>{validation.hasUppercase ? '✓' : '○'} One uppercase letter</span>
                      <span className={`requirement ${validation.hasLowercase ? 'valid' : ''}`}>{validation.hasLowercase ? '✓' : '○'} One lowercase letter</span>
                      <span className={`requirement ${validation.hasNumber ? 'valid' : ''}`}>{validation.hasNumber ? '✓' : '○'} One number</span>
                      <span className={`requirement ${validation.hasSpecialChar ? 'valid' : ''}`}>{validation.hasSpecialChar ? '✓' : '○'} One special character</span>
                      <span className={`requirement ${validation.isNotCommon ? 'valid' : ''}`}>{validation.isNotCommon ? '✓' : '○'} Not a common password</span>
                    </div>
                  </div>

                  <div className={`form-field form-field-full ${confirmPassword.length > 0 && !passwordsMatch ? 'has-error' : ''}`}>
                    <span className="field-label">Confirm Password</span>
                    <Password
                      className={`password-input ${confirmPassword.length > 0 && !passwordsMatch ? 'input-error' : ''}`}
                      value={confirmPassword}
                      placeholder="Confirm your new password"
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      toggleMask
                      feedback={false}
                      aria-describedby={confirmPassword.length > 0 && !passwordsMatch ? 'confirm-error' : 'confirm-hint'}
                      autoComplete="new-password"
                    />
                    {confirmPassword.length > 0 && !passwordsMatch ? (
                      <span id="confirm-error" className="field-error" role="alert">Passwords do not match.</span>
                    ) : (
                      <span id="confirm-hint" className="field-hint">Re-enter your new password.</span>
                    )}
                  </div>
                </div>

                {state.phase === 'error' && (
                  <div className="form-error">{state.message}</div>
                )}

                <div className="form-footer">
                  <div className="footer-actions">
                    {isTokenMode && (
                      <Link href="/login" className="ghost-button">Cancel</Link>
                    )}
                    <button type="submit" className="primary-button" disabled={!canSubmit}>
                      {state.phase === 'loading' ? 'Saving…' : submitLabel}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

export default ResetPassword
