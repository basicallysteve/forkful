'use client'

import type { ReactNode } from 'react'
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
import './sortable-list.scss'

type Id = string | number

export interface SortableItemContext {
  /** The drag handle button. Render it wherever it belongs inside the item. */
  handle: ReactNode
  isDragging: boolean
  index: number
}

export interface SortableListProps<T> {
  items: T[]
  getId: (item: T) => Id
  renderItem: (item: T, ctx: SortableItemContext) => ReactNode
  /** Called once per drop with the full new id order. Not called for a cancelled or no-op drag. */
  onReorder: (orderedIds: Id[]) => void
  /**
   * Noun phrase for an item, used in the handle name ("Reorder <label>") and the screen
   * reader announcements. Defaults to "item N".
   */
  getItemLabel?: (item: T, index: number) => string
  /** Unique per list on a page; keeps the dnd-kit aria ids stable between server and client. */
  id?: string
  /** 'ul' renders a list with li items; 'div' (default) renders plain wrappers. */
  as?: 'div' | 'ul'
  ariaLabel?: string
  className?: string
  /** Extra class on every item wrapper. */
  itemClassName?: string
  /** Pointer distance in px before a mouse or pen drag starts. Default 4. */
  mouseDistance?: number
  /** Touch long-press delay in ms and finger tolerance in px. Default 250 and 8. */
  touchDelay?: number
  touchTolerance?: number
}

type ItemProps<T> = {
  item: T
  index: number
  id: Id
  as: 'div' | 'ul'
  className?: string
  label: string
  renderItem: SortableListProps<T>['renderItem']
}

function SortableItem<T>({ item, index, id, as, className, label, renderItem }: ItemProps<T>) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id })
  const style = {
    // Vertical list: ignore any sideways drift of the pointer.
    transform: CSS.Transform.toString(transform ? { ...transform, x: 0 } : null),
    transition,
  }
  const handle = (
    <button
      type="button"
      ref={setActivatorNodeRef}
      className="sortable-handle"
      {...attributes}
      {...listeners}
      aria-label={`Reorder ${label}`}
    >
      <i className="pi pi-bars" aria-hidden="true" />
    </button>
  )
  const Tag = as === 'ul' ? 'li' : 'div'
  return (
    <Tag
      ref={setNodeRef}
      style={style}
      className={`sortable-item${isDragging ? ' is-dragging' : ''}${className ? ` ${className}` : ''}`}
    >
      {renderItem(item, { handle, isDragging, index })}
    </Tag>
  )
}

export default function SortableList<T>({
  items,
  getId,
  renderItem,
  onReorder,
  getItemLabel,
  id = 'sortable-list',
  as = 'div',
  ariaLabel,
  className,
  itemClassName,
  mouseDistance = 4,
  touchDelay = 250,
  touchTolerance = 8,
}: SortableListProps<T>) {
  const sensors = useSensors(
    // Mouse and pen drag from the handle after a few pixels. Touch needs a long-press (and the
    // handle keeps touch-action: manipulation), so scrolling the page still works.
    useSensor(MouseSensor, { activationConstraint: { distance: mouseDistance } }),
    useSensor(TouchSensor, { activationConstraint: { delay: touchDelay, tolerance: touchTolerance } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const ids = items.map(getId)
  const indexOf = (itemId: Id) => ids.indexOf(itemId)
  const labelOf = (itemId: Id) => {
    const i = indexOf(itemId)
    return getItemLabel && i !== -1 ? getItemLabel(items[i], i) : `item ${i + 1}`
  }
  const position = (itemId: Id) => indexOf(itemId) + 1

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${labelOf(active.id)}, position ${position(active.id)} of ${items.length}.`,
    onDragOver: ({ active, over }) =>
      over ? `${labelOf(active.id)} moved to position ${position(over.id)} of ${items.length}.` : undefined,
    onDragEnd: ({ active, over }) =>
      `${labelOf(active.id)} dropped at position ${position(over?.id ?? active.id)} of ${items.length}.`,
    onDragCancel: ({ active }) => `Reordering cancelled. ${labelOf(active.id)} returned to position ${position(active.id)}.`,
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const from = indexOf(active.id)
    const to = indexOf(over.id)
    if (from === -1 || to === -1) return
    onReorder(arrayMove(ids, from, to))
  }

  const List = as
  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            'To pick up an item, press space or enter. Use the up and down arrow keys to move it, then press space or enter to drop it, or escape to cancel.',
        },
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <List className={className} aria-label={ariaLabel}>
          {items.map((item, index) => (
            <SortableItem
              key={ids[index]}
              item={item}
              index={index}
              id={ids[index]}
              as={as}
              className={itemClassName}
              label={labelOf(ids[index])}
              renderItem={renderItem}
            />
          ))}
        </List>
      </SortableContext>
    </DndContext>
  )
}
