'use client'

import { Tag } from 'primereact/tag'
import { Dialog } from 'primereact/dialog'
import type { FillLevel } from '@/types/PantryItem'
import { fillLevelLabel } from '@/utils/fillLevel'

const SEVERITY: Record<FillLevel, 'success' | 'info' | 'warning'> = {
  full: 'success',
  partially_used: 'info',
  almost_empty: 'warning',
}

type FillLevelBadgeProps = { level: FillLevel; itemName: string; onOpen: () => void }

// The level shown in place of the estimated amount (ADR-0038). Tapping it opens the level picker.
export function FillLevelBadge({ level, itemName, onOpen }: FillLevelBadgeProps) {
  return (
    <button type="button" className="fill-level-badge" aria-label={`Fill level of ${itemName}: ${fillLevelLabel(level)}. Change`} onClick={onOpen}>
      <Tag severity={SEVERITY[level]} value={fillLevelLabel(level)} />
    </button>
  )
}

type FillLevelPickerProps = {
  itemName: string | null
  current: FillLevel | null
  onPick: (level: FillLevel | 'empty') => void
  onHide: () => void
}

const OPTIONS: (FillLevel | 'empty')[] = ['full', 'partially_used', 'almost_empty', 'empty']

export function FillLevelPicker({ itemName, current, onPick, onHide }: FillLevelPickerProps) {
  return (
    <Dialog header={itemName ? `Set level: ${itemName}` : 'Set level'} visible={itemName !== null} onHide={onHide} modal dismissableMask className="fill-level-picker" style={{ width: 'min(22rem, 92vw)' }}>
      <div className="fill-level-options">
        {OPTIONS.map((level) => (
          <button key={level} type="button" className={`fill-level-option${level === current ? ' is-current' : ''}`} aria-pressed={level === current} onClick={() => onPick(level)}>
            {level === 'empty' ? 'Empty' : fillLevelLabel(level)}
          </button>
        ))}
      </div>
      <p className="fill-level-hint">Empty removes the item. You can undo it.</p>
    </Dialog>
  )
}
