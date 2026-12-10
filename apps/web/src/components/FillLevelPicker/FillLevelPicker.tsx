'use client'

import { useId, useRef } from 'react'
import type { FillLevel } from '@forkful/core/types/PantryItem'
import { fillLevelLabel } from '@forkful/core/utils/fillLevel'
import './fill-level-picker.scss'

export type PickerLevel = FillLevel | 'empty'

// Jar order, lowest first. Empty is offered only where the caller allows it (the edit form), never in the list row.
const ORDER: PickerLevel[] = ['empty', 'almost_empty', 'partially_used', 'full']
// How much of the jar is drawn filled for each level (the Fill Level shares of ADR-0038, rounded for the drawing).
const SHARE: Record<PickerLevel, number> = { empty: 0, almost_empty: 0.15, partially_used: 0.5, full: 1 }

const BODY = { x: 4, y: 9, width: 16, height: 21, rx: 4 }

const labelFor = (level: PickerLevel) => (level === 'empty' ? 'Empty' : fillLevelLabel(level))

function Jar({ level }: { level: PickerLevel }) {
  const clipId = useId()
  const fillHeight = BODY.height * SHARE[level]
  return (
    <svg className="fill-level-jar" viewBox="0 0 24 32" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clipId}><rect {...BODY} /></clipPath>
      </defs>
      <rect className="jar-lid" x="7" y="3" width="10" height="5" rx="1.5" />
      <rect className="jar-body" {...BODY} />
      {fillHeight > 0 && <rect className="jar-fill" x={BODY.x} y={BODY.y + BODY.height - fillHeight} width={BODY.width} height={fillHeight} clipPath={`url(#${clipId})`} />}
    </svg>
  )
}

type FillLevelPickerProps = {
  /** Accessible name of the group, e.g. "Fill level of Olive Oil". */
  label: string
  value: PickerLevel
  onChange: (level: PickerLevel) => void
  /** Offer the Empty jar (the edit form). Off for the list row. */
  includeEmpty?: boolean
  disabled?: boolean
  /** The list row: smaller jars only (the name is each jar's title). The default is the larger picker with names under the jars. */
  compact?: boolean
  /** Show the current level's name beside the jars. */
  showName?: boolean
}

// The jar picker for a Fill Level (#716): an accessible radio group. Tapping or arrowing to a jar selects it.
export default function FillLevelPicker({ label, value, onChange, includeEmpty = false, disabled = false, compact = false, showName = false }: FillLevelPickerProps) {
  const levels = includeEmpty ? ORDER : ORDER.filter((l) => l !== 'empty')
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  // With no jar matching the value (an Empty value on a 3-jar row), the first jar takes the tab stop.
  const tabStop = levels.includes(value) ? value : levels[0]

  function select(level: PickerLevel) {
    if (disabled || level === value) return
    onChange(level)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const next = levels[(index + step + levels.length) % levels.length]
    refs.current[next]?.focus()
    select(next)
  }

  return (
    <div className={`fill-level-picker${compact ? ' is-compact' : ''}`} role="radiogroup" aria-label={label}>
      {levels.map((level, index) => (
        <button
          key={level}
          ref={(el) => { refs.current[level] = el }}
          type="button"
          role="radio"
          aria-checked={level === value}
          aria-label={labelFor(level)}
          title={compact ? labelFor(level) : undefined}
          tabIndex={level === tabStop ? 0 : -1}
          disabled={disabled}
          className={`fill-level-jar-button${level === value ? ' is-selected' : ''}${level === 'almost_empty' ? ' is-low' : ''}`}
          onClick={() => select(level)}
          onKeyDown={(e) => onKeyDown(e, index)}
        >
          <Jar level={level} />
          {!compact && <span className="fill-level-jar-name" aria-hidden="true">{labelFor(level)}</span>}
        </button>
      ))}
      {showName && <span className="fill-level-name">{labelFor(value)}</span>}
    </div>
  )
}
