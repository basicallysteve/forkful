# ADR 0043: A reset-required flag replaces 90-day rotation; known-breached passwords are caught at sign-in

## Status
Accepted (2026-12-21, architecture review #645; Steve's design). Supersedes the 90-day enforcement in ADR-0006.

## Context
Supersedes ADR-0006's 90-day rule. It applied only to web pages (proxy.ts); the App and the API never enforced it. Scheduled rotation pushes weak, predictable changes. A password that is already known to attackers is the real risk.

## Decision
- users.password_reset_required (boolean, default false) is the only reason to force a reset. Nothing sets it on a schedule; the 90-day timer is removed.
- It is set at sign-in when the password is in HIBP Pwned Passwords (k-anonymity range API; only a 5-character SHA-1 prefix leaves the server; no key), and by an admin per user. If the check is unreachable, sign-in proceeds.
- When it is set, the user's other sessions and Access Tokens are cut off at once (users.sessions_revoked_at for cookies, revoked token rows for the App). An admin flag cuts every device.
- It is enforced on every request: pages redirect to the reset screen; the API answers 403 {"error":"password_reset_required"}. A successful change or reset clears it.
- The reset routes stay reachable while the flag is set: the reset screen and the endpoints it needs (sign-in, the password change or reset, sign-out) are exempt from the flag check. A user who has been cut off can sign in again, get a session or Access Token issued after the cutoff, and complete the reset.
- Users never see breach wording: "Time to reset your password" / "For your security, it's time to reset your password. Choose a new password to continue to Forkful." Other devices see "You've been signed out. Sign in again to continue."
- The breach list is not checked when a password is set or changed (Steve, 2026-12-21).

## Consequences
- One more account lookup per signed-in request (proxy), and one outbound call per credential sign-in (2 s cap).
- Tests, dev and QA use a fake Pwned Passwords adapter; CI makes no real calls.
- passwordChangedAt is kept as a record but drives nothing.
