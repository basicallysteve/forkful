# ADR 0042: Product search stays in Postgres behind searchProductGroups

## Status
Accepted (2026-12-21, architecture review #645, P1)

## Context
About 1.77M products after the USDA Branded import (ADR-0027). GiST KNN failed (#574). The btree-on-name pool made rare terms walk the whole index (products.search p95 about 69 s, Dec 2026). A managed engine (Typesense, Meilisearch) would add a second datastore, a sync path and a dev/CI story.

## Decision
- Product search runs in Postgres, in tiers (starts-with via an expression pattern index, then contains via the trigram GIN index), and only through searchProductGroups. No client talks to a search service.
- Revisit only if, after the tiered query ships, products.search p95 > 1 s over 7 days (>=20 samples), or users report typo or ranking problems.

## Consequences
- No typo tolerance yet.
- If a trigger fires, a managed engine replaces the implementation behind the same function, synced from taskRunner writes plus a nightly reconcile on date_updated; Postgres stays the dev and CI adapter.
