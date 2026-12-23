# ADR 0035: Request bodies validated with zod schemas in the portable core

## Status
Accepted (2026-12-01, architecture review #354, P8)

## Context
API routes cast request bodies to TypeScript types with no runtime check, so bad input reaches the database or becomes a 500 (#442, #296, #425). Some rules exist only in React views (password strength, recipe readiness), so any non-web client (the planned Expo app, #344) or a direct request can skip them. zod 4 is already in the dependency tree but unused by our code.

## Decision
- Add `zod` (v4) as a direct dependency.
- Write request schemas by hand in `packages/core/src/utils/validation/` (portable core; no `next/*`, `@/db` or DOM imports). Do not generate them from Drizzle tables: wire shapes differ from table shapes.
- Routes `safeParse` the body; on failure they return 400 `{ error }` with a fixed, user-facing message through the shared route error seam. Steve-approved wording is kept as custom messages.
- Web views reuse the same schemas or rule functions instead of keeping their own copies.

## Consequences
- One rule per write body, enforced on the server and shared by web and the future Expo app.
- New write routes add a schema; reviewers check it.
- Validation errors never echo raw input or database errors.
