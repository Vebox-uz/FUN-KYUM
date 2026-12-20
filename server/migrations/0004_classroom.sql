-- Classroom mode: teachers manage students, homework, tracked activity and devices.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'teacher'
    CHECK (role IN ('teacher', 'student', 'admin')),
  ADD COLUMN IF NOT EXISTS notify_new_device BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS students (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 60),
  username TEXT,
  avatar_url TEXT,
  grade TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS students_teacher_username_idx
  ON students(teacher_id, lower(username)) WHERE username IS NOT NULL AND archived_at IS NULL;
CREATE INDEX IF NOT EXISTS students_teacher_idx ON students(teacher_id, created_at DESC) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS students_user_idx ON students(user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS student_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('created', 'updated', 'login', 'join', 'answer', 'homework_assigned', 'homework_started', 'homework_completed', 'message', 'achievement')),
  summary TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 240),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_events_teacher_idx ON student_events(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS student_events_student_idx ON student_events(student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS student_events_expiry_idx ON student_events(created_at);

CREATE TABLE IF NOT EXISTS homework_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quiz_id UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 90),
  instructions TEXT NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 500),
  due_at TIMESTAMPTZ,
  shuffle BOOLEAN NOT NULL DEFAULT FALSE,
  question_count SMALLINT,
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS homework_teacher_idx ON homework_assignments(teacher_id, created_at DESC) WHERE archived_at IS NULL;

CREATE TABLE IF NOT EXISTS homework_targets (
  assignment_id UUID NOT NULL REFERENCES homework_assignments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (assignment_id, student_id)
);
CREATE INDEX IF NOT EXISTS homework_targets_student_idx ON homework_targets(student_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS homework_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES homework_assignments(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'in_progress', 'completed')),
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  total_count INTEGER NOT NULL DEFAULT 0 CHECK (total_count >= 0),
  score DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (score >= 0),
  answers JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(answers) = 'array'),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, student_id)
);
CREATE INDEX IF NOT EXISTS homework_submissions_student_idx ON homework_submissions(student_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS user_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_key_hash BYTEA NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  browser TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  ip_address TEXT NOT NULL DEFAULT '',
  approximate_location TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  location_source TEXT NOT NULL DEFAULT '',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CHECK (octet_length(device_key_hash) = 32),
  UNIQUE (user_id, device_key_hash)
);
CREATE INDEX IF NOT EXISTS user_devices_user_idx ON user_devices(user_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS account_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('new_device', 'login', 'password', 'homework', 'student')),
  title TEXT NOT NULL DEFAULT '' CHECK (char_length(title) <= 120),
  body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 500),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_notifications_user_idx ON account_notifications(user_id, created_at DESC);

CREATE TRIGGER students_touch_updated_at BEFORE UPDATE ON students
  FOR EACH ROW EXECUTE FUNCTION quizblast_touch_updated_at();
CREATE TRIGGER homework_assignments_touch_updated_at BEFORE UPDATE ON homework_assignments
  FOR EACH ROW EXECUTE FUNCTION quizblast_touch_updated_at();

ALTER TABLE refresh_tokens
  ADD COLUMN IF NOT EXISTS device_id UUID REFERENCES user_devices(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS refresh_tokens_device_idx ON refresh_tokens(device_id) WHERE device_id IS NOT NULL;

-- Students are invited through a shareable homework token; the token is the
-- capability for answering an assignment without an account.
ALTER TABLE homework_assignments
  ADD COLUMN IF NOT EXISTS share_token TEXT NOT NULL DEFAULT encode(gen_random_bytes(12), 'hex');
CREATE UNIQUE INDEX IF NOT EXISTS homework_share_token_idx ON homework_assignments(share_token) WHERE archived_at IS NULL;
