import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import GapFillCheckDialog from './GapFillCheckDialog'

const check = [
  { foodId: 1, name: 'Rice', amount: 0.5, unit: 'lb', fillLevel: 'almost_empty' as const },
  { foodId: 2, name: 'Olive Oil', amount: 2, unit: 'Tbs', fillLevel: 'partially_used' as const },
]

function setup(over: Partial<React.ComponentProps<typeof GapFillCheckDialog>> = {}) {
  const props = { visible: true, check, missingCount: 4, submitting: false, onAdd: vi.fn(), onSkip: vi.fn(), onHide: vi.fn(), ...over }
  render(<GapFillCheckDialog {...props} />)
  return props
}

const boxes = () => screen.getAllByRole('checkbox') as HTMLInputElement[]

describe('GapFillCheckDialog (#613)', () => {
  it('renders the mockup with every box ticked', () => {
    setup()
    expect(screen.getByText('Add missing to list')).toBeTruthy()
    expect(screen.getByText('Check these pantry items:')).toBeTruthy()
    expect(screen.getByText('4 other missing items will be added.')).toBeTruthy()
    expect(screen.getByText('Rice')).toBeTruthy()
    expect(screen.getByText('0.5 lb')).toBeTruthy()
    expect(screen.getByText('Almost empty')).toBeTruthy()
    expect(screen.getByText('Olive Oil')).toBeTruthy()
    expect(screen.getByText('2 Tbs')).toBeTruthy()
    expect(screen.getByText('Partially used')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add selected' })).toBeTruthy()
    // Select all + one per item.
    expect(boxes()).toHaveLength(3)
    expect(boxes().every((b) => b.checked)).toBe(true)
  })

  it('uses the singular for one other missing item', () => {
    setup({ missingCount: 1 })
    expect(screen.getByText('1 other missing item will be added.')).toBeTruthy()
  })

  it('Select all unticks everything, then ticks everything again', () => {
    setup()
    fireEvent.click(screen.getByLabelText('Select all'))
    expect(boxes().every((b) => !b.checked)).toBe(true)
    fireEvent.click(screen.getByLabelText('Select all'))
    expect(boxes().every((b) => b.checked)).toBe(true)
  })

  it('Add selected sends the ticked ids only', () => {
    const props = setup()
    fireEvent.click(screen.getByLabelText(/Rice/))
    fireEvent.click(screen.getByRole('button', { name: 'Add selected' }))
    expect(props.onAdd).toHaveBeenCalledWith([{ foodId: 2, unit: 'Tbs' }])
  })

  it('Skip calls onSkip and not onAdd', () => {
    const props = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(props.onSkip).toHaveBeenCalledTimes(1)
    expect(props.onAdd).not.toHaveBeenCalled()
  })

  it('Esc and the close icon call onHide only', () => {
    const props = setup()
    fireEvent.click(document.querySelector('.p-dialog-header-close') as HTMLElement)
    expect(props.onHide).toHaveBeenCalled()
    expect(props.onAdd).not.toHaveBeenCalled()
    expect(props.onSkip).not.toHaveBeenCalled()
  })

  describe('one Food in two units', () => {
    const twoUnits = [
      { foodId: 1, name: 'Rice', amount: 0.5, unit: 'lb', fillLevel: 'almost_empty' as const },
      { foodId: 1, name: 'Rice', amount: 2, unit: 'cup', fillLevel: 'almost_empty' as const },
      { foodId: 2, name: 'Olive Oil', amount: 2, unit: 'Tbs', fillLevel: 'partially_used' as const },
    ]

    it('gives every row a unique checkbox id', () => {
      setup({ check: twoUnits })
      const ids = boxes().map((b) => b.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect(boxes()).toHaveLength(4)
    })

    it('Select all unticks and reticks every row, and the master box follows the rows', () => {
      setup({ check: twoUnits })
      fireEvent.click(screen.getByLabelText('Select all'))
      expect(boxes().every((b) => !b.checked)).toBe(true)
      fireEvent.click(screen.getByLabelText('Select all'))
      expect(boxes().every((b) => b.checked)).toBe(true)
    })

    it('Select all then Add selected sends every row', () => {
      const props = setup({ check: twoUnits })
      fireEvent.click(screen.getByRole('button', { name: 'Add selected' }))
      expect(props.onAdd).toHaveBeenCalledWith([
        { foodId: 1, unit: 'lb' },
        { foodId: 1, unit: 'cup' },
        { foodId: 2, unit: 'Tbs' },
      ])
    })

    it('unticking one unit of a Food sends only the other unit', () => {
      const props = setup({ check: twoUnits })
      fireEvent.click(screen.getByLabelText(/0\.5 lb/))
      fireEvent.click(screen.getByRole('button', { name: 'Add selected' }))
      expect(props.onAdd).toHaveBeenCalledWith([
        { foodId: 1, unit: 'cup' },
        { foodId: 2, unit: 'Tbs' },
      ])
    })

    it('sends nothing for a Food once every row of it is unticked', () => {
      const props = setup({ check: twoUnits })
      fireEvent.click(screen.getByLabelText(/0\.5 lb/))
      fireEvent.click(screen.getByLabelText(/2 cup/))
      fireEvent.click(screen.getByRole('button', { name: 'Add selected' }))
      expect(props.onAdd).toHaveBeenCalledWith([{ foodId: 2, unit: 'Tbs' }])
    })
  })
})
