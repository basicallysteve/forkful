/**
 * Fixed list for the fake Pwned Passwords adapter (tests, dev and QA; ADR-0043). Not real breach
 * data and not common passwords: nothing the existing tests sign in with is on it.
 */
export const FAKE_PWNED_PASSWORDS: readonly string[] = [
  'ForkfulPwned1!',
  'ForkfulPwned2!',
  'ForkfulPwned3!',
]
