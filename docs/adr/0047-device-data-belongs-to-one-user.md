# ADR 0047: Data kept on the device belongs to one User

## Status
Accepted (2026-12-31, architecture review #902). Related: ADR-0040, ADR-0043, ADR-0046, ADR-0048.

## Context
Saved Copies (ADR-0046) and unsent entries (ADR-0048) live on a phone that more than one person may sign in on. Mixing them would show or send one User's data as another's.

## Decision
- Everything saved is keyed by User id. All session ends go through one function.
- A 401 deletes Saved Copies and keeps unsent entries for that same User only.
- Signing out warns if entries are unsent, then deletes both. Account Deletion deletes both.
- A required password reset hides Saved Copies and pauses sending.
- Another User's entries are never shown or sent.
- Network errors, timeouts and 5xx never end the session or delete anything.

## Consequences
- After a 401, unsent entries stay on the phone until that User returns or the App is deleted.
- The token response must carry the User's id (ADR-0040 amendment).
