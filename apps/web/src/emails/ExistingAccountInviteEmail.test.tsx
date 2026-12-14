import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ExistingAccountInviteEmail } from '@/emails/ExistingAccountInviteEmail'

const signInUrl = 'https://app.example.com/login'
const resetUrl = 'https://app.example.com/forgot-password'

function html() {
  return renderToStaticMarkup(<ExistingAccountInviteEmail signInUrl={signInUrl} resetUrl={resetUrl} />)
}
function text() {
  return html().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
}

describe('ExistingAccountInviteEmail', () => {
  it('uses the approved wording', () => {
    expect(text()).toContain('Your Forkful invite is ready.')
    expect(text()).toContain('You already have an account with this email, so just sign in to get started.')
    expect(text()).toContain('Forgot your password?')
  })

  it('links Sign in to /login and Reset it to /forgot-password', () => {
    expect(html()).toContain(`href="${signInUrl}"`)
    expect(html()).toContain(`href="${resetUrl}"`)
    expect(html()).toMatch(/>\s*Sign in\s*</)
    expect(html()).toMatch(/>\s*Reset it\s*</)
  })

  it('carries no create-account link or code', () => {
    expect(html()).not.toContain('create-account')
    expect(html()).not.toContain('code=')
  })
})
