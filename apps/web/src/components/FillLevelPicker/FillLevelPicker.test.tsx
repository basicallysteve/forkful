import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import FillLevelPicker from './FillLevelPicker'

function setup(props: Partial<React.ComponentProps<typeof FillLevelPicker>> = {}) {
  const onChange = vi.fn()
  render(<FillLevelPicker label="Level of Olive Oil" value="partially_used" onChange={onChange} {...props} />)
  return { onChange }
}

const names = () => screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))

describe('FillLevelPicker (#716)', () => {
  it('is a radio group with an accessible name and one radio per level, in jar order', () => {
    setup({ includeEmpty: true })
    expect(screen.getByRole('radiogroup', { name: 'Level of Olive Oil' })).toBeTruthy()
    expect(names()).toEqual(['Empty', 'Almost empty', 'Partially used', 'Full'])
  })

  it('marks only the current level as checked', () => {
    setup()
    expect(screen.getByRole('radio', { name: 'Partially used' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Full' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('radio', { name: 'Almost empty' }).getAttribute('aria-checked')).toBe('false')
  })

  it('shows three jars and no Empty by default (the list row)', () => {
    setup()
    expect(names()).toEqual(['Almost empty', 'Partially used', 'Full'])
    expect(screen.queryByRole('radio', { name: 'Empty' })).toBeNull()
  })

  it('shows the Empty jar only when includeEmpty is set', () => {
    setup({ includeEmpty: true })
    expect(screen.getByRole('radio', { name: 'Empty' })).toBeTruthy()
  })

  it('draws each jar as an inline svg with no colour literals', () => {
    setup({ includeEmpty: true })
    for (const radio of screen.getAllByRole('radio')) {
      expect(radio.querySelector('svg')).not.toBeNull()
      expect(radio.innerHTML).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(/i)
    }
  })

  it('tapping a jar calls onChange with that level', async () => {
    const { onChange } = setup()
    await userEvent.click(screen.getByRole('radio', { name: 'Almost empty' }))
    expect(onChange).toHaveBeenCalledWith('almost_empty')
  })

  it('tapping the current jar does not call onChange', async () => {
    const { onChange } = setup()
    await userEvent.click(screen.getByRole('radio', { name: 'Partially used' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('only the current jar is in the tab order', () => {
    setup()
    expect(screen.getByRole('radio', { name: 'Partially used' }).getAttribute('tabindex')).toBe('0')
    expect(screen.getByRole('radio', { name: 'Full' }).getAttribute('tabindex')).toBe('-1')
  })

  it('arrow keys move to the neighbouring jar', async () => {
    const onChange = vi.fn()
    function Controlled() {
      const [value, setValue] = useState<React.ComponentProps<typeof FillLevelPicker>['value']>('partially_used')
      return <FillLevelPicker label="Level of Olive Oil" value={value} onChange={(l) => { onChange(l); setValue(l) }} />
    }
    render(<Controlled />)
    screen.getByRole('radio', { name: 'Partially used' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenLastCalledWith('full')
    await userEvent.keyboard('{ArrowLeft}')
    expect(onChange).toHaveBeenLastCalledWith('partially_used')
  })

  it('ArrowRight on the last jar wraps to the first', async () => {
    const { onChange } = setup({ value: 'full' })
    screen.getByRole('radio', { name: 'Full' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenLastCalledWith('almost_empty')
  })

  it('Space and Enter select the focused jar', async () => {
    const { onChange } = setup()
    screen.getByRole('radio', { name: 'Full' }).focus()
    await userEvent.keyboard(' ')
    expect(onChange).toHaveBeenLastCalledWith('full')
    onChange.mockClear()
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenLastCalledWith('full')
  })

  it('disabled: jars are disabled and ignore clicks', async () => {
    const { onChange } = setup({ disabled: true })
    for (const radio of screen.getAllByRole('radio')) expect((radio as HTMLButtonElement).disabled).toBe(true)
    await userEvent.click(screen.getByRole('radio', { name: 'Full' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('names the current level beside the jars when showName is set, and marks Almost empty as low', () => {
    setup({ value: 'almost_empty', showName: true })
    expect(screen.getByText('Almost empty', { selector: '.fill-level-name' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Almost empty' }).className).toContain('is-low')
  })
})
