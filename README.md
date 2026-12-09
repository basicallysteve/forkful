# Forkful

Forkful is a recipe management app — save recipes, track your pantry, and manage dietary preferences.

## Tech stack

- **Next.js 15** App Router, TypeScript (strict)
- **Drizzle ORM** + PostgreSQL (Vercel Postgres in production)
- **Zustand** for client-side state
- **PrimeReact** component library, SCSS
- **Vitest** + Testing Library for unit and integration tests

## Getting started

### 1. Install dependencies

```bash
bun install
```

### 2. Configure environment variables

Copy the example env file and fill in your database credentials:

```bash
cp apps/web/.env.example apps/web/.env.local
```

Required variables:

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret used to sign session cookies |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob token (see setup below) |
| `USDA_API_KEY` | USDA FoodData Central key (free: https://fdc.nal.usda.gov/api-key-signup.html). Set it in `.env.local` and in Vercel for **Production and Preview**. Without it, `GET /api/usda/search` returns 503 `{ "unavailable": true, "foods": [], "products": [] }` and logs one warning; the seed and import scripts still require it. |

### 3. Push the database schema

```bash
bun db:push
```

### 4. Start the dev server

```bash
bun dev
```

## Vercel Blob setup (avatar uploads)

Avatar images are stored in [Vercel Blob](https://vercel.com/docs/storage/vercel-blob). You need to set this up once before avatar uploads will work locally or in production.

**1. Link your project to Vercel** (skip if already deployed):

```bash
npx vercel link
```

**2. Add Blob storage in the Vercel dashboard:**

- Go to your project → **Storage** → **Create Database** → **Blob**
- Follow the prompts to enable it

**3. Pull the token into your local environment:**

```bash
npx vercel env pull apps/web/.env.local
```

This adds `BLOB_READ_WRITE_TOKEN` to `.env.local`. Vercel sets it automatically in production once Blob is enabled.

## Commands

```bash
bun dev              # Start Next.js dev server
bun build            # Production build
bun lint             # ESLint
bun test             # Run unit tests (vitest, jsdom)
bun test:watch       # Unit tests in watch mode
bun test:integration # Integration tests (requires .env.local with DB credentials)

bun db:generate      # Generate Drizzle migration from schema changes
bun db:push          # Push schema to DB
bun db:studio        # Open Drizzle Studio UI

bun sandbox:resend   # Provision a FetchSandbox Resend twin into .env.local (--teardown to delete it)

bun seed:usda        # Seed USDA foods into the database in .env.local (dev)
bun seed:usda:prod   # Deliberately seed production (.env.production)
bun seed:usda-branded       # Import USDA Branded products into the database in .env.local (dev)
bun seed:usda-branded:prod  # Deliberately import into production (.env.production)
bun link:product-foods       # AI-link unlinked products to parent foods in .env.local (dev); add -- --dry-run --limit N --concurrency N
bun link:product-foods:prod  # Deliberately link in production (.env.production)
```

## Deploys and database migrations

Migration files in `apps/web/drizzle/` are the only way the production schema changes ([ADR-0033](docs/adr/0033-migration-files-applied-by-locked-script-on-production-build.md)). Every change to `src/db/schema.ts` ships with its generated migration in the same PR. Never hand-run `db:push` on production.

**Production.** Vercel runs `bun run vercel-build`, which runs `bun scripts/migrate.ts` before `next build` only when `VERCEL_ENV=production`. The script applies every pending migration in one transaction guarded by an advisory lock, so overlapping builds can't apply the same migration twice. If a migration fails, the build fails and the previous deploy stays live. To recover, Steve runs `bun db:migrate:prod` by hand. The script connects with full TLS verification using the committed Supabase root CA (`apps/web/certs/supabase-root-2021.crt`, expires 2031-04-26; replace it before then).

**Previews.** Preview builds run `next build` only (the migrate script also refuses to run on any non-production Vercel build). Previews use the production database, so a branch that adds schema won't work on its preview until it merges. Don't do destructive testing on a preview: it works against real data.

**Writing migrations.** Keep them additive and backwards compatible. Drops, renames and NOT NULL go in a later PR, after the code using the old shape is deployed. Avoid statements that can't run in a transaction (such as `CREATE INDEX CONCURRENTLY`). Long backfills are guarded scripts, not migrations, because every pending migration runs in one build transaction. Never edit an applied migration file.

**Checking a database.** `bun db:migrations:status` is read-only. It lists pending migrations and prints the history `INSERT` for each, with a hint when the tables a migration creates already exist; use it to baseline a database. `bun db:migrate` applies pending migrations to dev (`.env.local`).

## Project structure

The repo is a Bun workspace (ADR-0039). The Next.js app lives in `apps/web`; every path below, and the env files (`.env.local`, `.env.production`), are relative to it. The `bun` scripts above run from the repo root and forward to it.

```
apps/web/
  app/            # Next.js App Router pages and API routes
  drizzle/        # Migration files
  scripts/        # Seed, migrate and tooling scripts
  src/
    components/     # Shared UI components
    constants/      # Shared option lists (cuisine, dietary, etc.)
    db/             # Drizzle schema and DB connection
    hooks/          # React hooks
    lib/            # Server-side data functions and client API wrappers
    stores/         # Zustand stores
    types/          # TypeScript types
    utils/          # Utility functions
    views/          # Page-level client components
```

## License

Proprietary. All rights reserved. See [LICENSE](LICENSE). Contributions are welcome within the guidelines in [CONTRIBUTING.md](CONTRIBUTING.md).
