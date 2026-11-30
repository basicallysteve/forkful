import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

// Expose the `prefetch` prop as a data attribute so tests can assert on it.
vi.mock('next/link', () => ({
  default: ({ href, children, prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean; [k: string]: unknown }) => (
    <a href={href} data-prefetch={prefetch === undefined ? 'default' : String(prefetch)} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock('../ThemedLogo', () => ({ default: () => null }))
import MarketingNav from './MarketingNav'
import MarketingFooter from './MarketingFooter'

describe('low-value marketing links do not prefetch (#450)', () => {
  it.each([
    ['About', '/about'],
    ['Blog', '/blog'],
    ['Privacy Policy', '/privacy'],
    ['Terms', '/terms'],
  ])('footer "%s" link has prefetch disabled', (name, href) => {
    render(<MarketingFooter />)
    const link = screen.getByRole('link', { name })
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveAttribute('data-prefetch', 'false')
  })

  it.each([
    ['About', '/about'],
    ['Blog', '/blog'],
  ])('nav "%s" link has prefetch disabled', (name, href) => {
    render(<MarketingNav />)
    const link = screen.getByRole('link', { name })
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveAttribute('data-prefetch', 'false')
  })

  it('keeps the default prefetch on Log in', () => {
    render(<MarketingNav />)
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('data-prefetch', 'default')
  })
})
