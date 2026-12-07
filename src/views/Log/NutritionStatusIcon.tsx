'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

interface NutritionStatusIconProps {
  hasEstimates: boolean
  hasMissing: boolean
}

const EDGE_GAP = 8

// The Calories card's icon (D12): the day total includes estimates and/or some entries are missing
// nutrition. The tooltip opens on hover, keyboard focus and click or tap (a tap toggles it, because iOS
// Safari does not focus buttons), closes on Escape or a tap elsewhere, and is kept inside the viewport.
// It is portaled so the mobile carousel's overflow cannot clip it.
export default function NutritionStatusIcon({ hasEstimates, hasMissing }: NutritionStatusIconProps) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const pressing = useRef(false) // a pointer press is in progress, so a focus that follows belongs to the same click or tap
  const justOpened = useRef(false) // hover or the press's own focus opened it: that click keeps it open instead of toggling
  const tipId = useId()
  const lines = [hasEstimates ? 'Includes estimates' : null, hasMissing ? 'Some entries are missing nutrition' : null].filter(
    (l): l is string => l !== null,
  )

  useLayoutEffect(() => {
    const button = buttonRef.current
    const tip = tipRef.current
    if (!open || !button || !tip) return
    const rect = button.getBoundingClientRect()
    const left = rect.left + rect.width / 2 - tip.offsetWidth / 2
    tip.style.left = `${Math.max(EDGE_GAP, Math.min(left, window.innerWidth - tip.offsetWidth - EDGE_GAP))}px`
    tip.style.top = `${rect.bottom + 4}px`
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!buttonRef.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  if (lines.length === 0) return null
  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        className="macro-stat-status"
        aria-label={lines.join('. ')}
        aria-describedby={open ? tipId : undefined}
        onPointerDown={() => {
          pressing.current = true
        }}
        onPointerCancel={() => {
          pressing.current = false
        }}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return
          justOpened.current = true
          setOpen(true)
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return
          justOpened.current = false
          setOpen(false)
        }}
        onFocus={() => {
          justOpened.current = pressing.current
          setOpen(true)
        }}
        onBlur={() => {
          pressing.current = false
          justOpened.current = false
          setOpen(false)
        }}
        onKeyDown={() => {
          justOpened.current = false
        }}
        onClick={() => {
          pressing.current = false
          if (justOpened.current) {
            justOpened.current = false // this click or tap opened it; a later one toggles it closed
            return
          }
          setOpen((o) => !o)
        }}
      >
        <i className="pi pi-exclamation-circle" aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div ref={tipRef} id={tipId} role="tooltip" className="fork-tooltip">
            {lines.map((l) => (
              <div key={l}>{l}</div>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
