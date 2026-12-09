import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BarcodeCreationModal from './BarcodeCreationModal'
import type { Food } from '@forkful/core/types/Food'

vi.mock('@forkful/core/lib/api/products', () => ({ apiCreateProduct: vi.fn() }))
vi.mock('@forkful/core/lib/api/foods', () => ({ apiFetchFoods: vi.fn().mockResolvedValue([]) }))
vi.mock('@forkful/core/stores/food', () => ({
  useFoodStore: vi.fn((selector: (s: { foods: Food[]; setFoods: () => void }) => unknown) =>
    selector({ foods: [], setFoods: vi.fn() })
  ),
}))
vi.mock('@/components/FoodSearch/FoodSearch', () => ({
  default: ({ onChange }: { onChange: (f: Food) => void }) => (
    <button onClick={() => onChange({ id: 99, name: 'Oatmeal' } as Food)}>Select Oatmeal</button>
  ),
}))

import { apiCreateProduct } from '@forkful/core/lib/api/products'

describe('BarcodeCreationModal without a barcode', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(apiCreateProduct).mockResolvedValue({ id: 1, name: 'Zed' } as never)
  })

  it('prefills the name from initialName and shows no barcode tag', () => {
    render(<BarcodeCreationModal initialName="Zed Bars" onCreated={vi.fn()} onHide={vi.fn()} />)
    expect(screen.getByLabelText(/Product name/)).toHaveValue('Zed Bars')
    expect(document.querySelector('.bcm-barcode-tag')).toBeNull()
  })

  it('creates the product without a barcode', async () => {
    const user = userEvent.setup()
    const onCreated = vi.fn()
    render(<BarcodeCreationModal initialName="Zed Bars" onCreated={onCreated} onHide={vi.fn()} />)
    await user.click(screen.getByText('Select Oatmeal'))
    await user.click(screen.getByRole('button', { name: 'Add product' }))
    await waitFor(() => expect(apiCreateProduct).toHaveBeenCalled())
    const payload = vi.mocked(apiCreateProduct).mock.calls[0][0]
    expect(payload.name).toBe('Zed Bars')
    expect(payload.barcode).toBeUndefined()
    expect(onCreated).toHaveBeenCalled()
  })
})
