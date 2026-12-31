# Launch checklist

Steps to do when sign-up opens to the public. Add to it as launch work is found.

- [ ] Change the `invite-only-access` code default (`defaultValue` in `apps/web/src/lib/inviteOnly.ts`, and the `catch` fallback in `isInviteOnly`) from on to open, then turn the Vercel flag off. Until the default changes, an unreadable flag still means waitlist mode: sign-up stays on the Waitlist (new emails join it and no account is created) (ADR-0032; B25 in the 2026-12-31 architecture review).
