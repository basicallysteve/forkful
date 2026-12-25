import { describe, it, expect } from 'vitest'
import { PASSWORD_RESET_COPY } from './passwordResetCopy'

describe('PASSWORD_RESET_COPY', () => {
  it('holds the approved wording, shared by web and the App', () => {
    expect(PASSWORD_RESET_COPY).toEqual({
      title: 'Time to reset your password',
      body: "For your security, it's time to reset your password. Choose a new password to continue to Forkful.",
      button: 'Save new password',
      signedOut: "You've been signed out. Sign in again to continue.",
    })
  })
})
