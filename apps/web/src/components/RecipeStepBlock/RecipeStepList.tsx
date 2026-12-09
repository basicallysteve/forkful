'use client'

import SortableList from '@/components/SortableList/SortableList'
import type { RecipeStep } from '@forkful/core/types/RecipeStep'
import RecipeStepBlock from './RecipeStepBlock'

interface Props {
  steps: RecipeStep[]
  editMode: boolean
  onChange: (id: number, field: 'title' | 'content', value: string) => void
  onMove: (id: number, direction: 'up' | 'down') => void
  onDelete: (id: number) => void
  onImageUpload: (id: number, file: File) => void
  /** Called once per drop with the full new id order. */
  onReorder: (orderedIds: number[]) => void
}

/** Recipe steps, reorderable by drag in edit mode. A thin wrapper over SortableList. */
export default function RecipeStepList({ steps, onReorder, ...block }: Props) {
  if (!block.editMode) {
    return (
      <>
        {steps.map((step, idx) => (
          <RecipeStepBlock key={step.id} step={step} index={idx} totalSteps={steps.length} {...block} />
        ))}
      </>
    )
  }

  return (
    <SortableList
      id="recipe-steps-dnd"
      items={steps}
      getId={(s) => s.id}
      getItemLabel={(_, index) => `step ${index + 1}`}
      itemClassName="step-sortable"
      onReorder={(ids) => onReorder(ids as number[])}
      renderItem={(step, { handle, index }) => (
        <RecipeStepBlock step={step} index={index} totalSteps={steps.length} {...block} dragHandle={handle} />
      )}
    />
  )
}
