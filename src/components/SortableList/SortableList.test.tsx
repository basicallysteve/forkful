import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SortableList from './SortableList'

interface Fruit {
  key: string
  name: string
}

const fruits: Fruit[] = [
  { key: 'a', name: 'Apple' },
  { key: 'b', name: 'Banana' },
  { key: 'c', name: 'Cherry' },
]

function renderList(props: Partial<React.ComponentProps<typeof SortableList<Fruit>>> = {}) {
  const onReorder = vi.fn()
  render(
    <SortableList
      items={fruits}
      getId={(f) => f.key}
      onReorder={onReorder}
      renderItem={(f, { handle, isDragging, index }) => (
        <div data-testid="row" data-dragging={isDragging} data-index={index}>
          {handle}
          <span>{f.name}</span>
        </div>
      )}
      {...props}
    />,
  )
  return onReorder
}

describe('SortableList', () => {
  let rectSpy: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    // jsdom has no layout; stack the items so dnd-kit can tell which is above or below.
    rectSpy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const item = this.closest('.sortable-item')
      const index = item ? Array.from(item.parentElement!.children).indexOf(item) : 0
      const top = item ? index * 100 : 0
      return { x: 0, y: top, top, left: 0, right: 300, bottom: top + 80, width: 300, height: 80, toJSON: () => ({}) } as DOMRect
    })
  })
  afterEach(() => rectSpy.mockRestore())

  it('renders each item with the handle and context passed to renderItem', () => {
    renderList()
    const rows = screen.getAllByTestId('row')
    expect(rows.map((r) => r.textContent)).toEqual(['Apple', 'Banana', 'Cherry'])
    expect(rows.map((r) => r.getAttribute('data-index'))).toEqual(['0', '1', '2'])
    expect(rows.every((r) => r.getAttribute('data-dragging') === 'false')).toBe(true)
  })

  it('defaults handle names to "Reorder item N"', () => {
    renderList()
    for (const n of [1, 2, 3]) {
      expect(screen.getByRole('button', { name: `Reorder item ${n}` }).tabIndex).toBeGreaterThanOrEqual(0)
    }
  })

  it('takes handle names from getItemLabel', () => {
    renderList({ getItemLabel: (f) => f.name })
    expect(screen.getByRole('button', { name: 'Reorder Banana' })).toBeInTheDocument()
  })

  it('reorders with the keyboard and calls onReorder once with the new id order', async () => {
    const user = userEvent.setup()
    const onReorder = renderList({ getItemLabel: (f) => f.name })
    screen.getByRole('button', { name: 'Reorder Apple' }).focus()
    await user.keyboard(' ')
    await user.keyboard('{ArrowDown}')
    await user.keyboard(' ')
    await waitFor(() => expect(onReorder).toHaveBeenCalledTimes(1))
    expect(onReorder).toHaveBeenCalledWith(['b', 'a', 'c'])
  })

  it('does not call onReorder when the drag is cancelled', async () => {
    const user = userEvent.setup()
    const onReorder = renderList({ getItemLabel: (f) => f.name })
    screen.getByRole('button', { name: 'Reorder Apple' }).focus()
    await user.keyboard(' ')
    await user.keyboard('{ArrowDown}')
    await user.keyboard('{Escape}')
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('does not call onReorder when dropped back in place', async () => {
    const user = userEvent.setup()
    const onReorder = renderList({ getItemLabel: (f) => f.name })
    screen.getByRole('button', { name: 'Reorder Apple' }).focus()
    await user.keyboard(' ')
    await user.keyboard(' ')
    expect(onReorder).not.toHaveBeenCalled()
  })

  it('applies itemClassName to every item wrapper', () => {
    renderList({ itemClassName: 'my-item' })
    expect(document.querySelectorAll('.sortable-item.my-item')).toHaveLength(3)
  })
})
