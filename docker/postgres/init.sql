-- Executed by the Postgres image the first time the data volume is created.
-- Migrations (Phase 2) also run CREATE EXTENSION IF NOT EXISTS, so this is just
-- a convenience for local dev.
CREATE EXTENSION IF NOT EXISTS vector;
