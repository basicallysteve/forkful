import type { FillLevel } from '@/types/PantryItem'
import { fillLevelLabel } from '@/utils/fillLevel'

const LEVELS: FillLevel[] = ['full', 'partially_used', 'almost_empty']

type LevelSelectProps = { itemName: string; value: FillLevel; onChange: (level: FillLevel) => void }

// The level control for one row of the Level Check. Kept small and self-contained so #716 can swap it for
// the jar picker without touching the dialog.
export default function LevelSelect({ itemName, value, onChange }: LevelSelectProps) {
  return (
    <select className="level-select" aria-label={`Level of ${itemName}`} value={value} onChange={(e) => onChange(e.target.value as FillLevel)}>
      {LEVELS.map((level) => (
        <option key={level} value={level}>{fillLevelLabel(level)}</option>
      ))}
    </select>
  )
}
