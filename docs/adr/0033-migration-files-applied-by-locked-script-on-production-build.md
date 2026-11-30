# ADR 0033: Migration files are the schema history; production applies them with a locked migrate script in the build

## Status
Accepted (2026-11-30, #276). Supersedes the "migrate on production only" part of ADR-0031, which was on hold. ADR-0031's no-preview-database decision still stands.

## Context
Production's schema was changed with hand-run `db:push`, so `drizzle.__drizzle_migrations` drifted from the journal (0033–0035 applied without history rows and baselined by hand on 2026-11-18; 0036 pushed by hand after that). `drizzle-kit migrate` failed on Vercel because its `pg` driver verifies the Supabase pooler certificate (`ssl: true`) without Supabase's root CA (`self-signed certificate in certificate chain`), so `vercel-build` was reverted to `next build` (#273, PR #319). drizzle-orm's `migrate()` reads the newest history row outside its transaction and takes no lock, so two overlapping production builds could apply the same migration.

Preview and Production deployments get the same database variables in Vercel (checked 2026-11-30: every `POSTGRES_*` / `DATABASE_*` variable is scoped to both). Previews therefore run against the production database.

## Decision
- Migration files in `drizzle/` (journal order) are the only way the production schema changes. No hand `db:push` on production. Every change to `src/db/schema.ts` ships with its generated migration in the same PR.
- One migrate script applies them over postgres.js (`prepare: false`), using the same URL lookup as the app (`DATABASE_URL`, `POSTGRES_URL`, `DATABASE_POSTGRES_URL`). In one transaction it takes `pg_advisory_xact_lock`, re-reads the newest history row, applies every newer journal entry with drizzle's own file reader and hashes, and records each. Any error prints the real message and exits non-zero.
- TLS: Supabase's public root certificate (Supabase Root 2021 CA, expires 2031-04-26) is committed at `certs/supabase-root-2021.crt`. The script connects to Supabase with full verification (`ssl: { ca }`). Local and CI Postgres connect without SSL. (The app's own connection still uses `ssl: 'require'`; switching it to verify is #465.)
- `vercel-build` runs the script before `next build` only when `VERCEL_ENV=production`. The script also refuses to run inside Vercel unless `VERCEL_ENV=production`, so a preview can never migrate.
- A failed migration fails the production build; Vercel keeps the previous deployment live.
- Previews run `next build` only. They use the production database and schema, so a branch that adds schema breaks on its preview until it merges (expand/contract for previews is #318).
- `db:migrations:status` (read-only) lists pending migrations and prints the history INSERT for each, with a hint when the tables it creates already exist; it is used to baseline a database. `db:migrate:prod` is Steve's hand-run recovery command and reads `.env.production` explicitly. Neither runs inside a Vercel build.
- Dev is migrated the same way (through `.claude/team/dev_drizzle.py`); `push` on dev is retired. CI builds its test database from the base branch's schema (`db:push` at origin/main), records the base journal as applied, then runs the migrate script so only the PR's new migrations apply; it also fails if `schema.ts` changed with no migration file. The journal is not replayable from an empty database (0019 alters `food_source`, which no migration creates; it came from an earlier `db:push`), and history is not rewritten (decision A, 2026-11-30).
- Migrations stay additive and backwards compatible (ADR-0031). Drops, renames and NOT NULL ship in their own later PR after the code using the old shape is deployed. Small data fixes may be `drizzle-kit generate --custom` migrations; long backfills stay as guarded scripts, because every pending migration runs in one build transaction.
- The merge ask for a PR with a migration shows the migration's name and SQL first; merging applies it. The manager's daily check flags a failed production build (error line only, no secrets).

## Considered Options
- **`drizzle-kit migrate` in the build:** rejected. Its SSL handling fails on the pooler without the CA, and it hides errors in non-interactive builds.
- **Plain drizzle-orm `migrate()`:** rejected. No lock, and it reads history outside the transaction.
- **Session advisory lock on the non-pooling URL:** rejected. It needs a second URL; a transaction-scoped lock works on the transaction pooler.
- **CA as an env var instead of a committed file:** rejected. The certificate is public, and committing it means one file for Vercel, local and recovery with no setup.
- **`ssl: 'require'` (encrypt, no verification):** rejected for migrations. Verifying the server is cheap now that the CA is in the repo.
- **Keep hand `db:push`:** rejected. It's how history drifted.

## Consequences
- Merging a PR with a migration applies it; the merge ask shows the SQL first.
- Applied migration files must never be edited (their hashes are recorded).
- No `CREATE INDEX CONCURRENTLY` or other statements that can't run in a transaction.
- The CA expires 2031-04-26 and must be replaced before then.
- If previews need their own database, revisit together with #318.
- The migration history is a record of changes since the `db:push` era, not a from-scratch build script; a fresh database is created with `db:push` plus baselined history rows (`db:migrations:status`).
