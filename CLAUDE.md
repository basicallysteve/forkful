# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Git workflow

**Always work on a feature branch — never commit directly to `main`.**

Before starting any work, create a branch:
```bash
git checkout -b feat/<short-description>   # new feature
git checkout -b fix/<short-description>    # bug fix
git checkout -b chore/<short-description>  # tooling, deps, docs
```

When the work is done, push the branch and open a PR against `main`:
```bash
git push -u origin <branch-name>
gh pr create --base main
```

## Repository layout

Bun workspace (ADR-0039). The Next.js app lives in `apps/web`; `apps/app` (Expo, #656) holds the mobile app. `packages/core` (`@forkful/core`) holds the portable code (#652): `src/{types,utils,stores,lib/api}`, consumed as TypeScript source with no build step (web sets `transpilePackages`). Import it as `@forkful/core/utils/slug`, `@forkful/core/stores/recipes`, `@forkful/core/lib/api/foods`, `@forkful/core/types/Recipe`. Core must not use `@/`, `next/*`, `@/db`, server-only `@/lib/*`, PrimeReact, SCSS or DOM globals; `packages/core/eslint.config.js` enforces it. Core has its own vitest config (jsdom) and tsconfig. **Every other path in this file (`src/`, `app/`, `scripts/`, `drizzle/`, `drizzle.config.ts`, `.env.local`, `.env.production`) is relative to `apps/web`; core paths are written `packages/core/...`.** At the root: `package.json` (workspace root, forwards scripts to `apps/web`; `lint` and `test` also run `packages/core`), `bun.lock`, `.github/`, `.claude/`, `.agents/`, `docs/`, `CLAUDE.md`, `CONTEXT.md`. Run `bun install` once at the root. Env files sit in `apps/web` (where Next.js loads them), never at the root. To run something that isn't a script (e.g. one test file), `cd apps/web` first. Vercel's Root Directory is `apps/web`. **Pinned versions (#656):** `apps/web` pins `react`, `react-dom` (19.3.0) and `@sentry/nextjs` (10.75.2) to match Expo's React Native and `@sentry/react-native`, so Bun hoists a single copy of each; upgrade them together with the matching `apps/app` versions.

## Commands

Run from the repo root (each forwards to `apps/web`) or from `apps/web`.

```bash
bun dev              # Start Next.js dev server
bun build            # Production build
bun lint             # ESLint
bun run test         # Run unit tests (vitest, jsdom) — use "bun run test", NOT "bun test" (the latter invokes Bun's own runner and bypasses Vitest/jsdom)
bun run test:watch   # Unit tests in watch mode
bun run test:integration # Integration tests against a real Postgres DB (requires .env.local)

# Run a single test file (from apps/web)
bunx vitest run src/stores/pantry.test.ts   # core tests: cd packages/core first

# Database schema management
bun db:generate      # Generate new Drizzle migration from schema changes
bun db:push          # Push schema to DB (dev and CI base schema only; production is never pushed. CI builds from the base schema plus new migrations, ADR-0033)
bun db:migrate       # Apply pending migration files to dev (.env.local)
bun db:migrations:status # Read-only: list pending migrations and baselining hints
bun db:migrate:prod  # Apply migrations to production (Steve only; recovery)
bun db:studio        # Open Drizzle Studio UI

# Resend sandbox (dev): provision/tear down a FetchSandbox Resend twin in .env.local
bun sandbox:resend             # needs FETCHSANDBOX_API_KEY in .env.local
bun sandbox:resend --teardown

# USDA food seeding
bun seed:usda        # Seed foods into the database in .env.local (dev)
bun seed:usda:prod   # Deliberately seed production (.env.production); the script refuses the prod URL otherwise
bun seed:usda-branded       # Import USDA Branded products into the database in .env.local (dev)
bun seed:usda-branded:prod  # Deliberately import into production (.env.production); the script refuses the prod URL otherwise
bun link:product-foods       # AI-link unlinked products to parent foods in .env.local (dev); add -- --dry-run --limit N --concurrency N
bun link:product-foods:prod  # Deliberately link in production (.env.production); the script refuses the prod URL otherwise
```

CI uses Bun (`bun install --frozen-lockfile` at the root, then lint, `tsc` and `bunx vitest run --changed` inside `apps/web` and again inside `packages/core`; `--changed` applies to pull requests only, pushes to `main`, the weekly schedule and manual runs run the full suites). A separate job runs lint, `tsc`, Jest (jest-expo, `bunx jest`) and a web export (`expo export`) in `apps/app`.

## Architecture

### Tech stack
Next.js 15 App Router, TypeScript (strict), Drizzle ORM, Zustand, PrimeReact, SCSS.

### Path alias
`@/` resolves to `apps/web/src/`; use it for web code. Code in `@forkful/core` is imported by package path, and core's own files use relative imports.

### Colors
Colors come only from `--fork-*` tokens defined in `src/assets/styles/theme.scss`. `bun lint` also runs `scripts/rawColors.ts`, which fails on raw hex, `rgb()`/`hsl()` and named colors in other SCSS files (allowlist and reasons are in that script).

### Data flow — three distinct layers

**1. DB schema** — `src/db/schema.ts`  
Drizzle table definitions; `docs/erd.md` is the full diagram. Numeric columns (macros, quantities) are stored as `numeric`/`varchar` in Postgres and must be coerced with `Number(...)` when mapping to TypeScript types.

**2. Server-side data functions** — `src/lib/{foods,recipes,pantry,users}.ts`  
Pure async functions that query the DB directly. Used only in Next.js Server Components and API route handlers. Each file exports `get*`, `create*`, `update*`, `delete*` functions.

**3. Client-side API wrappers** — `packages/core/src/lib/api/*.ts`  
Thin `fetch` wrappers that call the Next.js API routes (`/api/…`). Shared by the web app and the Expo app. The wrappers call `apiFetch` (`errors.ts`), which wraps `apiRequest` (`client.ts`: base URL, Access Token, 30 s timeout) and throws the typed errors.

### Next.js App Router conventions
- `app/` contains only page files and API routes; they import views from `src/views/`.
- List pages (Recipes, Foods, Pantry): the client view fetches its list on mount and fills the Zustand store (ADR-0012); the server page passes only small extras (for example the User's Meal Slots). Some other pages read server data and pass it as props.
- `app/layout.tsx` is `force-dynamic`; it reads the session and the invite-only flag and passes them to `ClientLayout` for the nav. It fetches no recipes.

### Zustand stores — `packages/core/src/stores/`
- `useRecipeStore`, `useFoodStore`, `usePantryStore`, `useFoodLogStore`, `useShoppingListStore`
- Stores are the single source of truth for client-side state after initial hydration.
- Each store exports a `reset*Store()` helper used in tests.

### API routes — `app/api/`
All write operations in API routes must go through the `taskRunner` singleton (`src/lib/TaskRunner.ts`) via `taskRunner.run(() => ...)`. This centralises the point where retry logic or audit hooks can be added.

### Database connection — `src/db/index.ts`
Uses `postgres` (postgres.js) with `{ prepare: false }` via a Supabase Transaction Pooler connection string. Single `DATABASE_URL` env var used for all environments (local and production).

`drizzle.config.ts` (logic in `src/db/resolveDrizzleEnv.ts`) does not trust `.env`, which drizzle-kit loads itself and which points at production. Instead it explicitly loads `.env.local` and uses only its values. It throws if `.env.local` is missing, or if its URL equals the one in `.env.production`. To target production on purpose, run with `DRIZZLE_ENV=production`, which loads `.env.production` instead. On Vercel (`VERCEL` set) no env files are read; the platform's env vars are used. Production migrations are applied by `scripts/migrate.ts` in `vercel-build` (production only; ADR-0033), not by drizzle-kit. Setting `VERCEL` locally bypasses the file-based guard, so never do that. `DRIZZLE_ENV=ci` is an explicit opt-in used only by the CI schema-push step: it takes the URL from process.env (`DATABASE_URL`, then `POSTGRES_URL`, matching `src/db/index.ts`), reads no `.env.local`, and still refuses the URL in `.env.production` if that file exists.

### Soft-delete pattern
Most entities (recipes, pantry items, users, foods, products) are never hard-deleted. Set `dateDeleted = new Date()` and filter with `isNull(table.dateDeleted)` in queries. Food and product deletes are admin-only (ADR-0034).

### Slug convention
URLs use slugs derived from names (`toSlug()` in `packages/core/src/utils/slug.ts`). Slugs are auto-generated on create/update whenever `name` changes. Food and product API routes accept slugs as path params (e.g., `/api/foods/[slug]`); recipes use their Recipe Short ID (`/api/recipes/[id]`, ADR-0011).

### Unit conversion
`packages/core/src/utils/unitConversion.ts` handles mass (g/kg/oz/lb/mg) and volume (ml/l/cup/Tbs/tsp/fl-oz) conversions. Custom units (slice, piece, etc.) are not convertible. `calculateCalories()` returns `null` when cross-category conversion is attempted.

## Testing

**Unit tests** (`vitest.config.ts`, jsdom environment):
- Exclude `*.integration.test.ts` files.
- Global `fetch` is mocked in `src/test/setup.ts` — mutations echo back the request body.
- Next.js modules (`next/link`, `next/navigation`) are mocked via `src/test/mocks/`.

**Integration tests** (`vitest.integration.config.ts`, node environment):
- Require a real Postgres connection. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to your Supabase Transaction Pooler URL before running.
- Run serially (`fileParallelism: false`), 30-second timeout.
- Tests clean up after themselves by deleting rows matching `name LIKE 'ITest%'` (usernames `itest%`). The `ITest` prefix keeps the suite from colliding with the manual `Test…` data that agents create in the shared dev database; never use `Test%` in integration tests.
- In CI, the schema is pushed with `db:push` before tests run; `DATABASE_URL` env var is used (not the individual `DATABASE_*` vars).
