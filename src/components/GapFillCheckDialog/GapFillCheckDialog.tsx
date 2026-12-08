// Stub so the failing tests assert on missing behavior, not a missing import. Replaced in the implementation commit.
import type { GapFillCheck } from '@/lib/shoppingList'

export interface GapFillCheckDialogProps {
  visible: boolean
  check: GapFillCheck['check']
  missingCount: number
  submitting: boolean
  onAdd: (ids: number[]) => void
  onSkip: () => void
  onHide: () => void
}

export default function GapFillCheckDialog(_props: GapFillCheckDialogProps) {
  return null
}
