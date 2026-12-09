'use client'

import { useRef, useState } from 'react'
import Modal from '@/components/Modal/Modal'
import { apiUpdatePantryItem } from '@forkful/core/lib/api/pantry'
import type { FillLevel, FillLevelChange } from '@forkful/core/types/PantryItem'
import { fillLevelLabel } from '@forkful/core/utils/fillLevel'
import FillLevelPicker from '@/components/FillLevelPicker/FillLevelPicker'
import './level-check-dialog.scss'

export type LevelCheckDialogProps = {
  changes: FillLevelChange[]
  /** Skip, Esc, the close icon, or a finished save. The server already holds the suggestions. */
  onClose: () => void
  /** Called after Save levels stored at least one level. */
  onSaved?: () => void
}

// Level Check (ADR-0038): after a log or Prepare Meal the server has already moved each Fill Level item to
// its suggested level. The User confirms or corrects the ones that need a check. Skip keeps the suggestions.
// Mount it only while open (key it per check) so the picks start from the suggestions.
export default function LevelCheckDialog({ changes, onClose, onSaved }: LevelCheckDialogProps) {
  const [picks, setPicks] = useState<Record<number, FillLevel>>(() => Object.fromEntries(changes.map((c) => [c.pantryItemId, c.to])))
  // The level the server holds for a row: the suggestion, or a pick that already saved.
  const [stored, setStored] = useState<Record<number, FillLevel>>(() => Object.fromEntries(changes.map((c) => [c.pantryItemId, c.to])))
  const [saving, setSaving] = useState(false)
  // Set synchronously so two clicks in the same tick can't start two saves (state alone updates a render later).
  const savingRef = useRef(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (savingRef.current) return
    const dirty = changes.filter((c) => c.needsCheck && picks[c.pantryItemId] !== stored[c.pantryItemId])
    if (dirty.length === 0) {
      onClose()
      return
    }
    savingRef.current = true
    setSaving(true)
    setError(null)
    const results = await Promise.allSettled(dirty.map((c) => apiUpdatePantryItem(c.pantryItemId, { fillLevel: picks[c.pantryItemId] })))
    const savedNow = dirty.filter((_, i) => results[i].status === 'fulfilled')
    if (savedNow.length > 0) {
      setStored((prev) => ({ ...prev, ...Object.fromEntries(savedNow.map((c) => [c.pantryItemId, picks[c.pantryItemId]])) }))
      onSaved?.()
    }
    savingRef.current = false
    setSaving(false)
    if (savedNow.length === dirty.length) onClose()
    else setError('Could not save every level. Please try again.')
  }

  const footer = (
    <div className="level-check-footer">
      <button type="button" className="ghost-button" onClick={onClose} disabled={saving}>Skip</button>
      <button type="button" className="primary-button" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save levels'}</button>
    </div>
  )

  return (
    <Modal header="Check what's left" visible={changes.length > 0} onHide={() => { if (!savingRef.current) onClose() }} footer={footer} className="level-check-dialog" style={{ width: '460px' }}>
      <ul className="level-check-list">
        {changes.map((c) => (
          <li key={c.pantryItemId} className="level-check-row">
            <span className="level-check-name">{c.name}</span>
            {c.needsCheck ? (
              <span className="level-check-control">
                <FillLevelPicker label={`Level of ${c.name}`} disabled={saving} value={picks[c.pantryItemId]} onChange={(level) => setPicks((prev) => ({ ...prev, [c.pantryItemId]: level as FillLevel }))} />
                {picks[c.pantryItemId] === c.to && <span className="level-check-suggested">(suggested)</span>}
              </span>
            ) : (
              <span className="level-check-auto">{`${fillLevelLabel(c.from)} → ${fillLevelLabel(c.to)}`}</span>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="level-check-error" role="alert">{error}</p>}
    </Modal>
  )
}
