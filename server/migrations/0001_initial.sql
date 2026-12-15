CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email CITEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 40),
  password_hash TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  token_version INTEGER NOT NULL DEFAULT 0,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id UUID NOT NULL,
  token_hash BYTEA NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by UUID REFERENCES refresh_tokens(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_agent_hash BYTEA,
  CHECK (octet_length(token_hash) = 32)
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens(user_id, family_id);
CREATE INDEX refresh_tokens_expiry_idx ON refresh_tokens(expires_at);

CREATE TABLE categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  position SMALLINT NOT NULL DEFAULT 0
);

CREATE TABLE quizzes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 4 AND 90),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 280),
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  difficulty TEXT NOT NULL CHECK (difficulty IN ('easy','medium','hard','expert')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','unlisted','public')),
  is_official BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  is_moderated BOOLEAN NOT NULL DEFAULT FALSE,
  like_count BIGINT NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  play_count BIGINT NOT NULL DEFAULT 0 CHECK (play_count >= 0),
  search_document TSVECTOR NOT NULL DEFAULT ''::tsvector,
  background TEXT NOT NULL DEFAULT 'orbit',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX quizzes_public_created_idx ON quizzes(visibility, created_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX quizzes_public_popular_idx ON quizzes(like_count DESC, play_count DESC, id DESC) WHERE visibility = 'public' AND deleted_at IS NULL;
CREATE INDEX quizzes_owner_idx ON quizzes(owner_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX quizzes_search_idx ON quizzes USING GIN(search_document);
CREATE INDEX quizzes_title_trgm_idx ON quizzes USING GIN(title gin_trgm_ops);

CREATE TABLE questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL CHECK (position BETWEEN 0 AND 49),
  type TEXT NOT NULL CHECK (type IN ('multiple_choice','multi_select','true_false','type_answer','number_guess','image')),
  prompt TEXT NOT NULL CHECK (char_length(prompt) BETWEEN 4 AND 240),
  options JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(options) = 'array'),
  answer JSONB NOT NULL,
  accepted_answers JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(accepted_answers) = 'array'),
  tolerance DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (tolerance >= 0 AND tolerance <= 1000000000),
  timer_seconds SMALLINT NOT NULL DEFAULT 20 CHECK (timer_seconds BETWEEN 5 AND 120),
  points TEXT NOT NULL DEFAULT 'standard' CHECK (points IN ('standard','double','none')),
  explanation TEXT NOT NULL DEFAULT '' CHECK (char_length(explanation) <= 500),
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (quiz_id, position)
);
CREATE INDEX questions_quiz_order_idx ON questions(quiz_id, position);

CREATE TABLE quiz_likes (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quiz_id UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quiz_id)
);
CREATE INDEX quiz_likes_user_idx ON quiz_likes(user_id, created_at DESC);

CREATE TABLE image_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_hash BYTEA NOT NULL,
  url TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width BETWEEN 1 AND 4096),
  height INTEGER NOT NULL CHECK (height BETWEEN 1 AND 4096),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 3145728),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, content_hash)
);
CREATE INDEX image_assets_user_day_idx ON image_assets(user_id, created_at DESC);

CREATE TABLE game_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  quiz_id UUID REFERENCES quizzes(id) ON DELETE SET NULL,
  quiz_title TEXT NOT NULL,
  player_count SMALLINT NOT NULL CHECK (player_count BETWEEN 1 AND 200),
  top_scores JSONB NOT NULL DEFAULT '[]'::jsonb,
  finished_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '90 days'
);
CREATE INDEX game_history_user_idx ON game_history(host_user_id, finished_at DESC);
CREATE INDEX game_history_expiry_idx ON game_history(expires_at);

CREATE TABLE reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  reporter_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam','unsafe','copyright','other')),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewing','closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX reports_status_idx ON reports(status, created_at DESC);

CREATE FUNCTION quizblast_touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;
CREATE TRIGGER users_touch_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION quizblast_touch_updated_at();
CREATE TRIGGER quizzes_touch_updated_at BEFORE UPDATE ON quizzes FOR EACH ROW EXECUTE FUNCTION quizblast_touch_updated_at();

CREATE FUNCTION quizblast_refresh_search_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_document = setweight(to_tsvector('english', coalesce(NEW.title,'')), 'A') ||
                        setweight(to_tsvector('english', coalesce(NEW.description,'')), 'B');
  RETURN NEW;
END;
$$;
CREATE TRIGGER quizzes_search_document BEFORE INSERT OR UPDATE OF title, description ON quizzes FOR EACH ROW EXECUTE FUNCTION quizblast_refresh_search_document();
