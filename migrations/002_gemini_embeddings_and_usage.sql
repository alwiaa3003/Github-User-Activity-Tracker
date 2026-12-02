-- 002_gemini_embeddings_and_usage.sql
-- 1. Switch embeddings to Gemini's 768-dimension vectors (was 1024 for Voyage).
-- 2. Add per-day usage counters for plan limits (Phase 10).
-- 3. Store a profile's language breakdown (Phase 5).

-- Old vectors have the wrong size, so they are cleared. Events with a NULL
-- embedding are re-embedded automatically the next time they are needed.
DROP INDEX IF EXISTS activity_events_embedding_hnsw_idx;
ALTER TABLE activity_events ALTER COLUMN embedding TYPE vector(768) USING NULL;
CREATE INDEX activity_events_embedding_hnsw_idx
  ON activity_events USING hnsw (embedding vector_cosine_ops);

-- Helps the "which events still need an embedding?" query.
CREATE INDEX activity_events_missing_embedding_idx
  ON activity_events (user_id) WHERE embedding IS NULL;

-- Language name -> number of the profile's repos using it, e.g. {"TypeScript": 4}.
ALTER TABLE github_profiles ADD COLUMN languages jsonb NOT NULL DEFAULT '{}'::jsonb;

-- One row per user, metric and UTC day. Incremented atomically by the API.
CREATE TABLE usage_counters (
  user_id  uuid    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric   text    NOT NULL CHECK (metric IN ('chat_message')),
  day      date    NOT NULL,
  count    integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (user_id, metric, day)
);
