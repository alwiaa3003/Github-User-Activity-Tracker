CREATE EXTENSION IF NOT EXISTS vector;

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  github_id   bigint NOT NULL UNIQUE,
  login       text   NOT NULL,
  name        text,
  email       text,
  avatar_url  text,
  plan        text   NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER users_set_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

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

CREATE UNIQUE INDEX github_profiles_user_login_idx
  ON github_profiles (user_id, lower(login));

CREATE TRIGGER github_profiles_set_updated_at
  BEFORE UPDATE ON github_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE activity_events (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  profile_id       uuid NOT NULL REFERENCES github_profiles(id) ON DELETE CASCADE,
  github_event_id  text NOT NULL,
  type             text NOT NULL,
  repo_name        text NOT NULL,
  title            text NOT NULL,
  body             text,
  url              text,
  occurred_at      timestamptz NOT NULL,
  details          jsonb NOT NULL DEFAULT '{}'::jsonb,
  embedding        vector(1024),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, github_event_id)
);

CREATE INDEX activity_events_profile_time_idx
  ON activity_events (profile_id, occurred_at DESC);
CREATE INDEX activity_events_user_time_idx
  ON activity_events (user_id, occurred_at DESC);

CREATE INDEX activity_events_embedding_hnsw_idx
  ON activity_events USING hnsw (embedding vector_cosine_ops);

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
  citations        jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX messages_conversation_idx ON messages (conversation_id, created_at);
