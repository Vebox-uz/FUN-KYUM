ALTER TABLE quizzes
  ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en';

ALTER TABLE quizzes
  DROP CONSTRAINT IF EXISTS quizzes_language_check;

ALTER TABLE quizzes
  ADD CONSTRAINT quizzes_language_check CHECK (language IN ('en','uz','ru','es','fr','de','pt','tr','ar','hi'));
