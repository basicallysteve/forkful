'use client'

import { useState } from 'react'
import { Checkbox } from 'primereact/checkbox'
import Modal from '@/components/Modal/Modal'
import type { GapFillCheck } from '@/lib/api/shoppingList'
import { fillLevelLabel } from '@/utils/fillLevel'
import './gap-fill-check-dialog.scss'

export interface GapFillCheckDialogProps {
  visible: boolean
  check: GapFillCheck['check']
  // Clearly missing lines that are added whatever is ticked here.
  missingCount: number
  submitting: boolean
  // Add the clearly missing items plus the ticked pantry items (Food ids).
  onAdd: (foodIds: number[]) => void
  // Add only the clearly missing items.
  onSkip: () => void
  // Esc or the close icon: add nothing.
  onHide: () => void
}

// Gap-Fill Check (ADR-0038): Partially used and Almost empty stock isn't trusted as cover, so the user
// confirms which of those items still need buying. Every box starts ticked. Mount it only while open so
// the ticks reset for each check.
export default function GapFillCheckDialog({ visible, check, missingCount, submitting, onAdd, onSkip, onHide }: GapFillCheckDialogProps) {
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(check.map((c) => c.foodId)))
  const allTicked = ticked.size === check.length

  function toggle(foodId: number) {
    setTicked((prev) => {
      const next = new Set(prev)
      if (!next.delete(foodId)) next.add(foodId)
      return next
    })
  }

  const footer = (
    <div className="gap-fill-footer">
      <button type="button" className="ghost-button" onClick={onSkip} disabled={submitting}>Skip</button>
      <button
        type="button"
        className="primary-button"
        onClick={() => onAdd(check.filter((c) => ticked.has(c.foodId)).map((c) => c.foodId))}
        disabled={submitting}
      >
        Add selected
      </button>
    </div>
  )

  return (
    <Modal
      header="Add missing to list"
      visible={visible}
      onHide={onHide}
      footer={footer}
      className="gap-fill-check-dialog"
      style={{ width: '460px' }}
    >
      <p className="gap-fill-intro">Check these pantry items:</p>
      <div className="gap-fill-row">
        <Checkbox
          inputId="gap-fill-all"
          checked={allTicked}
          onChange={() => setTicked(allTicked ? new Set() : new Set(check.map((c) => c.foodId)))}
        />
        <label htmlFor="gap-fill-all">Select all</label>
      </div>
      <ul className="gap-fill-list">
        {check.map((c) => (
          <li key={c.foodId} className="gap-fill-row">
            <Checkbox inputId={`gap-fill-${c.foodId}`} checked={ticked.has(c.foodId)} onChange={() => toggle(c.foodId)} />
            <label htmlFor={`gap-fill-${c.foodId}`} className="gap-fill-item">
              <span className="gap-fill-name">{c.name}</span>
              <span className="gap-fill-amount">{`${c.amount} ${c.unit}`}</span>
              <span className="gap-fill-level">{fillLevelLabel(c.fillLevel)}</span>
            </label>
          </li>
        ))}
      </ul>
      {missingCount > 0 && (
        <p className="gap-fill-note">
          {`${missingCount} other missing ${missingCount === 1 ? 'item' : 'items'} will be added.`}
        </p>
      )}
    </Modal>
  )
}
