'use client'

import { useCallback, useState, type ReactNode } from 'react'
import LevelCheckDialog from '@/components/LevelCheckDialog/LevelCheckDialog'
import type { FillLevelChange } from '@forkful/core/types/PantryItem'

type Options = {
  /** Called after the User saved changed levels, so a screen that lists Pantry Items can reload them. */
  onSaved?: () => void
}

/**
 * The "Check what's left" prompt (#610), shared by the Pantry, Log and Recipe screens. Render
 * `levelCheckDialog` once in the screen and call `showLevelCheck` with the `levelChanges` of a log or
 * Prepare Meal response. An empty list opens nothing.
 */
export function useLevelCheck({ onSaved }: Options = {}): { levelCheckDialog: ReactNode; showLevelCheck: (changes: FillLevelChange[]) => void } {
  // `key` remounts the dialog for each check so its picks start from that check's suggestions.
  const [check, setCheck] = useState<{ key: number; changes: FillLevelChange[] } | null>(null)

  const showLevelCheck = useCallback((changes: FillLevelChange[]) => {
    if (changes.length === 0) return
    setCheck((prev) => ({ key: (prev?.key ?? 0) + 1, changes }))
  }, [])

  const levelCheckDialog = check ? <LevelCheckDialog key={check.key} changes={check.changes} onClose={() => setCheck(null)} onSaved={onSaved} /> : null
  return { levelCheckDialog, showLevelCheck }
}
