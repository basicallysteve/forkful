'use client'

import { useState } from 'react'
import { useSubmitGuard } from '@/hooks/useSubmitGuard'
import { apiPreviewPasswordResetAll, apiRequirePasswordResetAll, RESET_ALL_PHRASE as PHRASE, type PasswordResetAllCounts } from '@forkful/core/lib/api/adminUsers'
import '@/views/Admin/admin.scss'
import '@/views/Admin/adminWaitlist.scss'

type Message = { kind: 'error' | 'note'; text: string }

const users = (n: number) => `${n} ${n === 1 ? 'user' : 'users'}`

function doneText({ affected, skippedOAuth }: PasswordResetAllCounts) {
  const skipped = skippedOAuth > 0 ? ` ${skippedOAuth} Google-only ${skippedOAuth === 1 ? 'account' : 'accounts'} skipped.` : ''
  return `${users(affected)} signed out and must reset their password.${skipped}`
}

/** Admin: make every other user reset their password and sign them out everywhere; needs the typed phrase (#882). */
export default function AdminRequirePasswordResetAll() {
  const [preview, setPreview] = useState<PasswordResetAllCounts | null>(null)
  const [typed, setTyped] = useState('')
  const { busy, tryStart, reset } = useSubmitGuard()
  const [message, setMessage] = useState<Message | null>(null)

  async function start() {
    if (!tryStart()) return
    setMessage(null)
    try {
      const counts = await apiPreviewPasswordResetAll()
      if (counts.affected === 0) setMessage({ kind: 'note', text: 'No other users have a password to reset.' })
      else setPreview(counts)
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Something went wrong. Please try again.' })
    } finally {
      reset()
    }
  }

  function close() {
    setPreview(null)
    setTyped('')
  }

  async function confirm() {
    if (!tryStart()) return
    try {
      setMessage({ kind: 'note', text: doneText(await apiRequirePasswordResetAll()) })
    } catch (err) {
      setMessage({ kind: 'error', text: err instanceof Error ? err.message : 'Something went wrong. Please try again.' })
    } finally {
      reset()
      close()
    }
  }

  return (
    <div className="admin-waitlist-invite">
      <div className="admin-waitlist-invite-row is-stackable">
        <button type="button" className="ghost-button" disabled={busy !== null || preview !== null} onClick={() => void start()}>
          Require a reset for all users
        </button>
      </div>
      {preview && (
        <div role="group" aria-label="Confirm password reset for all users">
          <p className="admin-waitlist-message is-note">
            This will sign out {users(preview.affected)} on every device. Type {PHRASE} to confirm.
          </p>
          <div className="admin-waitlist-invite-row is-stackable">
            <input
              aria-label={`Type ${PHRASE} to confirm`}
              className="text-input"
              value={typed}
              autoComplete="off"
              autoFocus
              onChange={(ev) => setTyped(ev.target.value)}
            />
            <button type="button" className="danger-button" disabled={busy !== null || typed !== PHRASE} onClick={() => void confirm()}>
              Confirm
            </button>
            <button type="button" className="ghost-button" disabled={busy !== null} onClick={close}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <p
        className={`admin-waitlist-message ${message?.kind === 'note' ? 'is-note' : 'is-error'}`}
        role={message?.kind === 'error' ? 'alert' : 'status'}
      >
        {message?.text}
      </p>
    </div>
  )
}
