import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ServingsScaler from '@/components/ServingsScaler/ServingsScaler'

describe('ServingsScaler', () => {
  it('shows the current and the recipe servings', () => {
    render(<ServingsScaler recipeServes={4} servings={6} onChange={() => {}} />)
    expect(screen.getByText('Serves')).toBeTruthy()
    expect(screen.getByText('6')).toBeTruthy()
    expect(screen.getByText('(recipe: 4)')).toBeTruthy()
  })
  it('steps up and down by one', async () => {
    const onChange = vi.fn()
    render(<ServingsScaler recipeServes={4} servings={4} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Increase servings' }))
    expect(onChange).toHaveBeenLastCalledWith(5)
    await userEvent.click(screen.getByRole('button', { name: 'Decrease servings' }))
    expect(onChange).toHaveBeenLastCalledWith(3)
  })
  it('cannot go below 1', () => {
    render(<ServingsScaler recipeServes={4} servings={1} onChange={() => {}} />)
    expect((screen.getByRole('button', { name: 'Decrease servings' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('cannot go above 99', () => {
    render(<ServingsScaler recipeServes={4} servings={99} onChange={() => {}} />)
    expect((screen.getByRole('button', { name: 'Increase servings' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('resets to the recipe servings', async () => {
    const onChange = vi.fn()
    render(<ServingsScaler recipeServes={4} servings={7} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: /Reset/ }))
    expect(onChange).toHaveBeenCalledWith(4)
  })
  it('disables Reset when not scaled', () => {
    render(<ServingsScaler recipeServes={4} servings={4} onChange={() => {}} />)
    expect((screen.getByRole('button', { name: /Reset/ }) as HTMLButtonElement).disabled).toBe(true)
  })
})
