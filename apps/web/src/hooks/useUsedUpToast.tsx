'use client'

import { useCallback, useRef, type ReactNode, type RefObject } from 'react'
import { Toast, type ToastMessage } from 'primereact/toast'
import { apiRestorePantryItem, apiFetchPantryItem } from '@forkful/core/lib/api/pantry'
import { apiDeleteFoodLogEntry } from '@forkful/core/lib/api/foodLog'
import type { ClearedPantryItem, PantryItem } from '@forkful/core/types/PantryItem'

// How long the Undo toast stays up. The removal is already saved (soft-deleted), so Undo is a restore.
const UNDO_WINDOW_MS = 8000

type Options = {
  /** Called with the restored item after Undo, so a screen that lists Pantry Items can show it again. */
  onRestored?: (item: PantryItem) => void
  /** Called with the entry id after Undo deleted the log that used the item up (#844), so a screen listing the day's log can drop it. */
  onEntryUndone?: (entryId: number) => void
  /**
   * The screen's own Toast. Messages are shown on it so they stack with the screen's other toasts in one
   * corner instead of overlapping them. Without it the hook renders its own Toast (`usedUpToast`).
   */
  toast?: RefObject<Toast | null>
}

/**
 * The "<name> used up, removed from pantry. Undo" toast (#555), shared by the Pantry, Log and Recipe
 * screens. Pass the screen's Toast ref as `toast` (otherwise render `usedUpToast` once in the screen) and
 * call `showUsedUp` with the response's `clearedPantryItems`. When a log used the item up (`logEntryId`),
 * Undo undoes the whole log (#844): the entry is deleted, which gives the stock back and revives the item.
 * Otherwise (an edit or Empty) it only restores the removal.
 */
export function useUsedUpToast({ onRestored, onEntryUndone, toast: pageToast }: Options = {}): { usedUpToast: ReactNode; showUsedUp: (items: ClearedPantryItem[]) => void } {
  const ownToast = useRef<Toast>(null)
  const toast = pageToast ?? ownToast
  // Ids whose restore has been sent, so a second click on Undo can't send another.
  const restoring = useRef(new Set<number>())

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
                if (restoring.current.has(cleared.id)) return
                restoring.current.add(cleared.id)
                toast.current?.remove(message)
                try {
                  if (cleared.logEntryId != null) {
                    try {
                      await apiDeleteFoodLogEntry(cleared.logEntryId)
                    } catch (err) {
                      // 404: the entry is already deleted elsewhere, which is the state Undo wanted.
                      if ((err as { status?: number }).status !== 404) throw err
                    }
                    // The entry is gone now: drop it before anything else can fail.
                    onEntryUndone?.(cleared.logEntryId)
                    // Null when the item is still removed (the entry was already deleted, so nothing gave the stock back).
                    const restored = (await apiFetchPantryItem(cleared.id)) ?? (await apiRestorePantryItem(cleared.id))
                    onRestored?.(restored)
                    return
                  }
                  const restored = await apiRestorePantryItem(cleared.id)
                  onRestored?.(restored)
                } catch (err) {
                  // 404: already restored (or not removed), which is the outcome Undo wanted.
                  if ((err as { status?: number }).status === 404) return
                  restoring.current.delete(cleared.id)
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
  }, [onRestored, onEntryUndone, toast])

  return { usedUpToast: pageToast ? null : <Toast ref={ownToast} position="bottom-left" className="pantry-toast" />, showUsedUp }
}
