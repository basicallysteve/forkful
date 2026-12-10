'use client'

import { useMemo, useState } from 'react'
import { Checkbox } from 'primereact/checkbox'
import Modal from '@/components/Modal/Modal'
import type { GapFillCheck } from '@forkful/core/types/ShoppingList'
import { fillLevelLabel } from '@forkful/core/utils/fillLevel'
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
  // The server builds one check line per (Food, unit); the dialog shows one row per Food, since ticking a
  // Food adds all of its lines. A Food's lines share its pantry stock, so the first Fill Level stands for it.
  const rows = useMemo(() => {
    const byFood = new Map<number, { foodId: number; name: string; amounts: string[]; fillLevel: GapFillCheck['check'][number]['fillLevel'] }>()
    for (const c of check) {
      const amount = `${c.amount} ${c.unit}`
      const row = byFood.get(c.foodId)
      if (row) row.amounts.push(amount)
      else byFood.set(c.foodId, { foodId: c.foodId, name: c.name, amounts: [amount], fillLevel: c.fillLevel })
    }
    return [...byFood.values()]
  }, [check])
  const [ticked, setTicked] = useState<Set<number>>(() => new Set(rows.map((r) => r.foodId)))
  const allTicked = ticked.size === rows.length

  function toggle(key: number) {
    setTicked((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }

  const footer = (
    <div className="gap-fill-footer">
      <button type="button" className="ghost-button" onClick={onSkip} disabled={submitting}>Skip</button>
      <button
        type="button"
        className="primary-button"
        onClick={() => onAdd(rows.filter((r) => ticked.has(r.foodId)).map((r) => r.foodId))}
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
          onChange={() => setTicked(allTicked ? new Set() : new Set(rows.map((r) => r.foodId)))}
        />
        <label htmlFor="gap-fill-all">Select all</label>
      </div>
      <ul className="gap-fill-list">
        {rows.map((r) => (
          <li key={r.foodId} className="gap-fill-row">
            <Checkbox inputId={`gap-fill-${r.foodId}`} checked={ticked.has(r.foodId)} onChange={() => toggle(r.foodId)} />
            <label htmlFor={`gap-fill-${r.foodId}`} className="gap-fill-item">
              <span className="gap-fill-name">{r.name}</span>
              <span className="gap-fill-amount">{r.amounts.join(' + ')}</span>
              <span className="gap-fill-level">{fillLevelLabel(r.fillLevel)}</span>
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
