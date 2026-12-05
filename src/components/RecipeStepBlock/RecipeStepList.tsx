'use client'

import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { RecipeStep } from '@/types/RecipeStep'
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

type BlockProps = Omit<Props, 'steps' | 'onReorder'>

function SortableStep({ step, index, total, ...block }: BlockProps & { step: RecipeStep; index: number; total: number }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: step.id })
  const style = {
    // Vertical list: ignore any sideways drift of the pointer.
    transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : null),
    transition,
  }
  return (
    <div ref={setNodeRef} style={style} className={`step-sortable${isDragging ? ' is-dragging' : ''}`}>
      <RecipeStepBlock
        step={step}
        index={index}
        totalSteps={total}
        {...block}
        dragHandle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            className="step-drag-handle"
            {...attributes}
            {...listeners}
            aria-label={`Reorder step ${index + 1}`}
          >
            <i className="pi pi-bars" aria-hidden="true" />
          </button>
        }
      />
    </div>
  )
}

export default function RecipeStepList({ steps, onReorder, ...block }: Props) {
  const sensors = useSensors(
    // Mouse and pen drag from the handle after a few pixels. Touch needs a long-press
    // (and the handle keeps touch-action: manipulation), so scrolling still works.
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const label = (id: string | number) => `step ${steps.findIndex(s => s.id === id) + 1}`
  const position = (id: string | number) => steps.findIndex(s => s.id === id) + 1
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${label(active.id)} of ${steps.length}.`,
    onDragOver: ({ active, over }) =>
      over ? `${label(active.id)} moved to position ${position(over.id)} of ${steps.length}.` : undefined,
    onDragEnd: ({ active, over }) =>
      `${label(active.id)} dropped at position ${position(over?.id ?? active.id)} of ${steps.length}.`,
    onDragCancel: ({ active }) => `Reordering cancelled. ${label(active.id)} returned to its position.`,
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const from = steps.findIndex(s => s.id === active.id)
    const to = steps.findIndex(s => s.id === over.id)
    if (from === -1 || to === -1) return
    onReorder(arrayMove(steps, from, to).map(s => s.id))
  }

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
    <DndContext
      id="recipe-steps-dnd"
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            'To pick up a step, press space or enter. Use the up and down arrow keys to move it, then press space or enter to drop it, or escape to cancel.',
        },
      }}
    >
      <SortableContext items={steps.map(s => s.id)} strategy={verticalListSortingStrategy}>
        {steps.map((step, idx) => (
          <SortableStep key={step.id} step={step} index={idx} total={steps.length} {...block} />
        ))}
      </SortableContext>
    </DndContext>
  )
}
