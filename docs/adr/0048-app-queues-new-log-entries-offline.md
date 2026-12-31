# ADR 0048: The App queues new Food Log Entries offline

## Status
Accepted (2026-12-31, architecture review #902). Related: ADR-0025, ADR-0040, ADR-0044, ADR-0046, ADR-0047.

## Context
Logging food offline is a must-have at launch (Steve, 2026-12-31). A retried save must never log twice or deduct stock twice.

## Decision
- Only new Food Log Entries queue, and only in the App. Editing or deleting saved entries and every Pantry change still need a connection.
- Each entry carries a client key, so a repeat never adds an entry or a deduction (ADR-0025 amendment).
- Entries send oldest first while the App is open. Retryable failures stay queued; after 10 failures over at least a day an entry needs attention and the next one sends.
- A refused entry is kept with its reason until the User edits or discards it. Nothing is dropped silently, and there is no time limit.
- An entry can be changed until the App starts sending it; after the first send attempt it is locked until the server answers.
- The server decides plan access when the entry arrives (ADR-0044). If the plan has lapsed, the entry is refused but kept, marked "Needs the Paid Plan", and retried when the plan is active.
- If the Pantry Item is gone when the entry is sent, the entry is saved and stock is left alone (ADR-0025 amendment).

## Considered Options
- **Queueing Pantry edits too:** rejected. Absolute amounts would overwrite newer stock.
- **Background sending:** rejected. More native work for little gain.

## Consequences
- Entries reach the server only when the App is opened, and deleting the App loses unsent ones.
- A late deduction can apply to restocked food.
- The queue must stay readable across App updates, and the server must keep accepting older request shapes.
