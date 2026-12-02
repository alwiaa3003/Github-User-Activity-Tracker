-- 001_init.sql — initial schema.
-- Applied by `npm run migrate` inside a single transaction.

CREATE EXTENSION IF NOT EXISTS vector;

-- Shared trigger function that keeps updated_at current on UPDATE.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- users: people who sign in to this app (via GitHub OAuth).
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_id   bigint NOT NULL UNIQUE,          -- stable GitHub account id
  login       text   NOT NULL,                 -- GitHub username (can change)
  name        text,
  email       text,
  avatar_url  text,
  plan        text   NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- github_profiles: GitHub accounts a user is tracking. Each app user has their
-- own copy, so data (and RAG search) is always scoped by user_id.
-- ---------------------------------------------------------------------------
CREATE TABLE github_profiles (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  github_id        bigint NOT NULL,
  login            text   NOT NULL,
  name             text,
  avatar_url       text,
  html_url         text,
  bio              text,
  public_repos     integer,
  followers        integer,
  last_fetched_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, github_id)
);

-- Case-insensitive lookup by username within one user's profiles.
CREATE UNIQUE INDEX github_profiles_user_login_idx
  ON github_profiles (user_id, lower(login));

CREATE TRIGGER github_profiles_set_updated_at
  BEFORE UPDATE ON github_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- activity_events: normalized GitHub events, one row per event per profile.
-- user_id is copied from the profile so every query can filter on it directly.
-- ---------------------------------------------------------------------------
CREATE TABLE activity_events (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_id       uuid NOT NULL REFERENCES github_profiles(id) ON DELETE CASCADE,
  github_event_id  text NOT NULL,              -- id from the GitHub events API
  type             text NOT NULL,              -- e.g. push, pull_request, issue, comment
  repo_name        text NOT NULL,              -- "owner/repo"
  title            text NOT NULL,              -- one-line description
  body             text,                       -- commit messages / PR body (untrusted text)
  url              text,                       -- link to the commit, PR, issue or comment
  occurred_at      timestamptz NOT NULL,
  details          jsonb NOT NULL DEFAULT '{}'::jsonb,  -- type-specific extras
  embedding        vector(1024),               -- Voyage voyage-3.5 embedding (Phase 7)
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, github_event_id)
);

CREATE INDEX activity_events_profile_time_idx
  ON activity_events (profile_id, occurred_at DESC);
CREATE INDEX activity_events_user_time_idx
  ON activity_events (user_id, occurred_at DESC);

-- Approximate nearest-neighbour index for cosine-similarity search.
CREATE INDEX activity_events_embedding_hnsw_idx
  ON activity_events USING hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- conversations / messages: chat history with the AI agent (Phase 8).
-- ---------------------------------------------------------------------------
CREATE TABLE conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL DEFAULT 'New conversation',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conversations_user_idx ON conversations (user_id, updated_at DESC);

CREATE TRIGGER conversations_set_updated_at
  BEFORE UPDATE ON conversations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id  uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('user', 'assistant')),
  content          text NOT NULL,
  -- Sources cited in an assistant answer: [{ "n": 1, "eventId": "...", "url": "..." }]
  citations        jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX messages_conversation_idx ON messages (conversation_id, created_at);
