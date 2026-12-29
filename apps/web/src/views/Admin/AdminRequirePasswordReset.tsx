'use client'

import { useEffect, useRef, useState } from 'react'
import { apiRequirePasswordReset } from '@forkful/core/lib/api/adminUsers'
import '@/views/Admin/admin.scss'
import '@/views/Admin/adminWaitlist.scss'

const MAX_USERNAME_LENGTH = 255

type Message = { kind: 'error' | 'note'; text: string }

/** Admin form: make one user reset their password at next sign-in and sign them out everywhere (ADR-0043). */
export default function AdminRequirePasswordReset() {
  const [username, setUsername] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const name = username.trim()

  useEffect(() => {
    if (confirming) confirmRef.current?.focus()
  }, [confirming])

  function ask(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!name || name.length > MAX_USERNAME_LENGTH) {
      setMessage({ kind: 'error', text: name ? 'Username is too long' : 'Enter a username' })
      return
    }
    setMessage(null)
    setConfirming(true)
  }

  async function confirm() {
    setBusy(true)
    try {
      await apiRequirePasswordReset(name)
      setMessage({ kind: 'note', text: `${name} is signed out everywhere and must reset their password at next sign-in.` })
      setUsername('')
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Something went wrong. Please try again.' })
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }

  return (
    <form className="admin-waitlist-invite" onSubmit={ask} noValidate>
      <label htmlFor="require-reset-username" className="admin-waitlist-label">
        Username
      </label>
      <div className="admin-waitlist-invite-row is-stackable">
        <input
          id="require-reset-username"
          aria-describedby="require-reset-message"
          className="text-input"
          value={username}
          autoComplete="off"
          onChange={(ev) => {
            setUsername(ev.target.value)
            setConfirming(false)
          }}
          aria-invalid={message?.kind === 'error'}
        />
        <button type="submit" className="ghost-button" disabled={busy || confirming}>
          Require a password reset
        </button>
      </div>
      {confirming && (
        <div className="admin-waitlist-invite-row is-stackable" role="group" aria-label="Confirm password reset">
          <span className="admin-waitlist-message is-note">This will sign {name} out of every device. Continue?</span>
          <button ref={confirmRef} type="button" className="danger-button" disabled={busy} onClick={() => void confirm()}>
            Confirm
          </button>
          <button type="button" className="ghost-button" disabled={busy} onClick={() => setConfirming(false)}>
            Cancel
          </button>
        </div>
      )}
      <p
        id="require-reset-message"
        className={`admin-waitlist-message ${message?.kind === 'note' ? 'is-note' : 'is-error'}`}
        role={message?.kind === 'error' ? 'alert' : 'status'}
      >
        {message?.text}
      </p>
    </form>
  )
}
