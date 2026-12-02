# Decisions

One line per decision: what was chosen, and why.

## Phase 2 — Database

- Embeddings changed from `vector(1024)` to `vector(768)` in a new migration (`002`), not by editing `001`. `001` was already applied on Neon, and applied migrations must never change.
- Existing vectors are cleared (`USING NULL`) when the dimension changes; events with a NULL embedding are re-embedded on demand. No data loss, because vectors can be recomputed.
- Usage limits use a `usage_counters` table keyed by (user, metric, UTC day), and the increment is a single atomic `INSERT … ON CONFLICT … WHERE count < limit`, so concurrent requests can't exceed the limit.
- Daily limits reset at midnight **UTC**: simple, the same for every user and server, and computed by Postgres.
- Profile limits are counted from `github_profiles` rows rather than a counter, so deleting a profile frees a slot.
- Language stats are stored as a `languages jsonb` column on `github_profiles` (language → repo count) instead of a separate table. They're small and only read together with the profile.
- Row types mirror the SQL columns in snake_case; bigint ids come back as strings (node-postgres default, avoids precision loss).
- Tests use Vitest 5; `@types/node` was bumped to `^22` to match the Node 22 runtime and Vitest's peer requirement.
- DB integration tests run against PGlite (Postgres + pgvector compiled to WASM) through its wire-protocol server, then against Neon. They live outside the repo because they need a database; unit tests in the repo mock the DB.
