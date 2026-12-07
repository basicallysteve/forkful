'use client'

import { useRef, type RefObject } from 'react'
import { Tooltip } from 'primereact/tooltip'

interface NutritionStatusIconProps {
  hasEstimates: boolean
  hasMissing: boolean
}

// The Calories card's icon (D12): the day total includes estimates and/or some entries are missing
// nutrition. A focusable button so the tooltip shows on hover, keyboard focus and tap.
export default function NutritionStatusIcon({ hasEstimates, hasMissing }: NutritionStatusIconProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const lines = [hasEstimates ? 'Includes estimates' : null, hasMissing ? 'Some entries are missing nutrition' : null].filter(
    (l): l is string => l !== null,
  )
  if (lines.length === 0) return null
  return (
    <>
      <button type="button" ref={ref} className="macro-stat-status" aria-label={lines.join('. ')}>
        <i className="pi pi-exclamation-circle" aria-hidden="true" />
      </button>
      <Tooltip target={ref as RefObject<HTMLElement>} event="both" position="bottom" className="fork-tooltip">
        {lines.map((l) => (
          <div key={l}>{l}</div>
        ))}
      </Tooltip>
    </>
  )
}
