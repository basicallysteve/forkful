'use client'

import { useCallback, useRef, type ReactNode } from 'react'
import { Toast, type ToastMessage } from 'primereact/toast'
import { apiRestorePantryItem } from '@/lib/api/pantry'
import type { ClearedPantryItem, PantryItem } from '@/types/PantryItem'

// How long the Undo toast stays up. The removal is already saved (soft-deleted), so Undo is a restore.
const UNDO_WINDOW_MS = 8000

type Options = {
  /** Called with the restored item after Undo, so a screen that lists Pantry Items can show it again. */
  onRestored?: (item: PantryItem) => void
}

/**
 * The "<name> used up, removed from pantry. Undo" toast (#555), shared by the Pantry, Log and Recipe
 * screens. Render `usedUpToast` once in the screen and call `showUsedUp` with the response's
 * `clearedPantryItems`.
 */
export function useUsedUpToast({ onRestored }: Options = {}): { usedUpToast: ReactNode; showUsedUp: (items: ClearedPantryItem[]) => void } {
  const toast = useRef<Toast>(null)
  const onRestoredRef = useRef(onRestored)
  onRestoredRef.current = onRestored

  const showUsedUp = useCallback((items: ClearedPantryItem[]) => {
    for (const cleared of items) {
      const message: ToastMessage = {
        life: UNDO_WINDOW_MS,
        closable: false,
        className: 'undo-toast',
        content: (
          <div className="undo-toast-content">
            <span className="undo-toast-message">{cleared.name} used up, removed from pantry.</span>
            <button
              type="button"
              className="undo-toast-button"
              onClick={async () => {
                toast.current?.remove(message)
                try {
                  const restored = await apiRestorePantryItem(cleared.id)
                  onRestoredRef.current?.(restored)
                } catch {
                  toast.current?.show({ severity: 'error', summary: `Could not restore ${cleared.name}`, detail: 'Please try again.', life: 4000 })
                }
              }}
            >
              Undo
            </button>
          </div>
        ),
      }
      toast.current?.show(message)
    }
  }, [])

  return { usedUpToast: <Toast ref={toast} position="bottom-left" className="pantry-toast" />, showUsedUp }
}
