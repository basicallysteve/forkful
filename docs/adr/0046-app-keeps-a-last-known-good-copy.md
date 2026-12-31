# ADR 0046: The App keeps a last-known-good copy of a User's data

## Status
Accepted (2026-12-31, architecture review #902). Related: ADR-0032, ADR-0039, ADR-0047, ADR-0048.

## Context
The App must open without a connection, and logging food offline is a launch requirement (ADR-0048). Today it holds nothing on the phone.

## Decision
- The App saves the last good response for the profile, the Pantry, the last 14 viewed log days and the offline food picker. The picker holds suggested foods per Meal Slot, stocked Pantry Items, and the last 100 distinct foods and products logged in the past 90 days.
- It shows the Saved Copy at once, then refreshes. Offline, it says when the copy was last updated.
- Each full response replaces the copy. There is no sync protocol; the server stays the source of truth.
- Copies are versioned and pass through the same parsers as live responses. An unreadable or old copy is ignored.

## Considered Options
- **Zustand persist:** rejected. Dates come back as text, and the log store holds only one day.
- **A local database with sync:** rejected. Far more than this needs.

## Consequences
- A revoked User can read the copy until the phone reconnects; ADR-0032 is checked per request.
- Food data sits on the device, so file protection and backup behaviour must be checked before release (issue #907 compares storage libraries).
- The storage library is native, so it needs a new build, not an over-the-air update.
- Saved Copies belong to one User (ADR-0047).
