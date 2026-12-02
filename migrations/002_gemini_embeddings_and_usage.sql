DROP INDEX IF EXISTS activity_events_embedding_hnsw_idx;
ALTER TABLE activity_events ALTER COLUMN embedding TYPE vector(768) USING NULL;
CREATE INDEX activity_events_embedding_hnsw_idx
  ON activity_events USING hnsw (embedding vector_cosine_ops);

CREATE INDEX activity_events_missing_embedding_idx
  ON activity_events (user_id) WHERE embedding IS NULL;

ALTER TABLE github_profiles ADD COLUMN languages jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE usage_counters (
  user_id  uuid    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  metric   text    NOT NULL CHECK (metric IN ('chat_message')),
  day      date    NOT NULL,
  count    integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (user_id, metric, day)
);
