CREATE TABLE viewer_pins (
  id TEXT PRIMARY KEY DEFAULT (random_uuid()) CHECK (is_uuid(id)),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 100),
  pin_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL CHECK (instant_key(expires_at) IS NOT NULL),
  revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (instant_key(created_at) IS NOT NULL)
) STRICT;

CREATE TABLE viewer_sessions (
  token_hash TEXT PRIMARY KEY,
  pin_id TEXT NOT NULL REFERENCES viewer_pins (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL CHECK (instant_key(expires_at) IS NOT NULL)
) STRICT;
CREATE INDEX viewer_sessions_expiry_idx ON viewer_sessions (instant_key(expires_at));
CREATE INDEX viewer_sessions_pin_idx ON viewer_sessions (pin_id);

CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN -2147483648 AND 2147483647),
  window_start TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (instant_key(window_start) IS NOT NULL)
) STRICT;
CREATE INDEX login_attempts_window_idx ON login_attempts (instant_key(window_start));

CREATE TABLE exams (
  id TEXT PRIMARY KEY DEFAULT (random_uuid()) CHECK (is_uuid(id)),
  exam_type TEXT NOT NULL CHECK (exam_type IN ('TYT', 'AYT')),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 300),
  exam_date TEXT NOT NULL CHECK (exam_date >= '0001-01-01' AND date(exam_date, '+0 days') IS exam_date),
  institution_name TEXT,
  class_label TEXT,
  score REAL CHECK (abs(score) <= 9999.99 AND score = round(score, 2)),
  total_questions INTEGER NOT NULL CHECK (total_questions BETWEEN 1 AND 32767),
  total_correct INTEGER NOT NULL CHECK (total_correct >= 0),
  total_wrong INTEGER NOT NULL CHECK (total_wrong >= 0),
  total_blank INTEGER NOT NULL CHECK (total_blank >= 0),
  total_net REAL NOT NULL CHECK (abs(total_net) <= 9999.99),
  average_net REAL CHECK (abs(average_net) <= 9999.99 AND average_net = round(average_net, 2)),
  report_generated_at TEXT CHECK (report_generated_at IS NULL OR is_report_timestamp(report_generated_at)),
  source_pdf_path TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (instant_key(created_at) IS NOT NULL),
  CHECK (total_correct + total_wrong + total_blank = total_questions),
  CHECK (total_net = total_correct - total_wrong / 4.0),
  CHECK (average_net BETWEEN -total_questions / 4.0 AND total_questions)
) STRICT;
CREATE INDEX exams_date_idx ON exams (exam_type, exam_date, id);

CREATE TABLE subjects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('TYT', 'AYT')),
  parent_id TEXT REFERENCES subjects (id),
  expected_questions INTEGER CHECK (expected_questions BETWEEN 0 AND 32767),
  display_order INTEGER NOT NULL CHECK (display_order BETWEEN -32768 AND 32767),
  CHECK (id <> parent_id)
) STRICT;

CREATE TABLE topic_groups (
  id TEXT PRIMARY KEY DEFAULT (random_uuid()) CHECK (is_uuid(id)),
  subject_id TEXT NOT NULL REFERENCES subjects (id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 300),
  normalized_name TEXT NOT NULL CHECK (normalized_name = normalize_topic_label(name)),
  display_order INTEGER NOT NULL CHECK (display_order BETWEEN 1 AND 32767),
  UNIQUE (subject_id, normalized_name),
  UNIQUE (id, subject_id)
) STRICT;

CREATE TABLE topics (
  id TEXT PRIMARY KEY DEFAULT (random_uuid()) CHECK (is_uuid(id)),
  subject_id TEXT NOT NULL REFERENCES subjects (id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 300 AND no_control_chars(name)),
  normalized_name TEXT NOT NULL CHECK (normalized_name = normalize_topic_label(name)),
  needs_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (instant_key(created_at) IS NOT NULL),
  group_id TEXT,
  UNIQUE (subject_id, normalized_name),
  UNIQUE (id, subject_id),
  FOREIGN KEY (group_id, subject_id) REFERENCES topic_groups (id, subject_id)
) STRICT;
CREATE INDEX topics_group_idx ON topics (group_id);

CREATE TABLE topic_aliases (
  id TEXT PRIMARY KEY DEFAULT (random_uuid()) CHECK (is_uuid(id)),
  subject_id TEXT NOT NULL REFERENCES subjects (id),
  group_id TEXT NOT NULL,
  alias TEXT NOT NULL CHECK (length(trim(alias)) BETWEEN 1 AND 300 AND no_control_chars(alias)),
  normalized_name TEXT NOT NULL CHECK (normalized_name = normalize_topic_label(alias)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (instant_key(created_at) IS NOT NULL),
  UNIQUE (subject_id, normalized_name),
  FOREIGN KEY (group_id, subject_id) REFERENCES topic_groups (id, subject_id)
) STRICT;
CREATE INDEX topic_aliases_group_idx ON topic_aliases (group_id);

CREATE TABLE topic_label_corrections (
  subject_id TEXT NOT NULL REFERENCES subjects (id),
  source_label TEXT NOT NULL CHECK (length(trim(source_label)) BETWEEN 1 AND 300),
  normalized_source TEXT NOT NULL CHECK (normalized_source = normalize_topic_label(source_label)),
  canonical_topic_id TEXT NOT NULL,
  PRIMARY KEY (subject_id, normalized_source),
  FOREIGN KEY (canonical_topic_id, subject_id) REFERENCES topics (id, subject_id)
) STRICT;
CREATE INDEX topic_label_corrections_target_idx ON topic_label_corrections (canonical_topic_id, subject_id);

CREATE TABLE exam_questions (
  id TEXT PRIMARY KEY DEFAULT (random_uuid()) CHECK (is_uuid(id)),
  exam_id TEXT NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
  question_number INTEGER NOT NULL CHECK (question_number BETWEEN 1 AND 32767),
  subject_id TEXT NOT NULL REFERENCES subjects (id),
  topic_id TEXT NOT NULL REFERENCES topics (id),
  correct_answer TEXT NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D', 'E', 'İPTAL')),
  selected_answer TEXT CHECK (selected_answer IN ('A', 'B', 'C', 'D', 'E')),
  solution_url TEXT CHECK (solution_url IS NULL OR (length(solution_url) <= 2048 AND valid_solution_url(solution_url))),
  source_topic_label TEXT,
  UNIQUE (exam_id, subject_id, question_number),
  FOREIGN KEY (topic_id, subject_id) REFERENCES topics (id, subject_id)
) STRICT;
CREATE INDEX exam_questions_topic_idx ON exam_questions (topic_id);

CREATE TABLE exam_subject_results (
  exam_id TEXT NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
  subject_id TEXT NOT NULL REFERENCES subjects (id),
  result_scope TEXT NOT NULL CHECK (result_scope IN ('direct', 'aggregate')),
  question_count INTEGER NOT NULL CHECK (question_count BETWEEN 0 AND 32767),
  correct_count INTEGER NOT NULL CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL CHECK (wrong_count >= 0),
  blank_count INTEGER NOT NULL CHECK (blank_count >= 0),
  net REAL NOT NULL CHECK (abs(net) <= 9999.99),
  average_net REAL CHECK (abs(average_net) <= 9999.99 AND average_net = round(average_net, 2)),
  PRIMARY KEY (exam_id, subject_id, result_scope),
  CHECK (correct_count + wrong_count + blank_count = question_count),
  CHECK (net = correct_count - wrong_count / 4.0),
  CHECK (average_net BETWEEN -question_count / 4.0 AND question_count)
) STRICT;

CREATE TABLE exam_rankings (
  exam_id TEXT NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope IN ('general', 'institution', 'branch', 'class')),
  rank INTEGER NOT NULL CHECK (rank > 0),
  participant_count INTEGER NOT NULL CHECK (participant_count BETWEEN rank AND 2147483647),
  PRIMARY KEY (exam_id, scope)
) STRICT;

CREATE TABLE topic_group_study (
  group_id TEXT PRIMARY KEY REFERENCES topic_groups (id) ON DELETE RESTRICT,
  completed_on TEXT NOT NULL CHECK (completed_on >= '0001-01-01' AND date(completed_on, '+0 days') IS completed_on),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (instant_key(created_at) IS NOT NULL),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (instant_key(updated_at) IS NOT NULL)
) STRICT;

CREATE TRIGGER subject_parent_insert_check BEFORE INSERT ON subjects
WHEN new.parent_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM subjects WHERE id = new.parent_id AND exam_type = new.exam_type
)
BEGIN
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE');
END;

CREATE TRIGGER subject_parent_update_check BEFORE UPDATE ON subjects
BEGIN
  SELECT RAISE(ABORT, 'SUBJECT_DEFINITION_IN_USE')
    WHERE (old.exam_type, old.parent_id, old.expected_questions) IS NOT
          (new.exam_type, new.parent_id, new.expected_questions)
      AND (EXISTS (SELECT 1 FROM topics WHERE subject_id = old.id)
           OR EXISTS (SELECT 1 FROM exam_subject_results WHERE subject_id = old.id));
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE')
    WHERE new.parent_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM subjects WHERE id = new.parent_id AND exam_type = new.exam_type
    );
  SELECT RAISE(ABORT, 'SUBJECT_CYCLE') WHERE new.id = new.parent_id OR EXISTS (
    WITH RECURSIVE ancestors(id, parent_id) AS (
      SELECT id, parent_id FROM subjects WHERE id = new.parent_id
      UNION
      SELECT s.id, s.parent_id FROM subjects s JOIN ancestors a ON s.id = a.parent_id
    )
    SELECT 1 FROM ancestors WHERE id = new.id
  );
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE') WHERE EXISTS (
    SELECT 1 FROM subjects WHERE parent_id = new.id AND exam_type <> new.exam_type
  );
END;

CREATE TRIGGER exam_type_check BEFORE UPDATE OF exam_type ON exams
WHEN EXISTS (
  SELECT 1 FROM exam_questions q JOIN subjects s ON s.id = q.subject_id
  WHERE q.exam_id = new.id AND s.exam_type <> new.exam_type
) OR EXISTS (
  SELECT 1 FROM exam_subject_results r JOIN subjects s ON s.id = r.subject_id
  WHERE r.exam_id = new.id AND s.exam_type <> new.exam_type
)
BEGIN
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE');
END;

CREATE TRIGGER topic_group_insert_check BEFORE INSERT ON topic_groups
WHEN (SELECT expected_questions FROM subjects WHERE id = new.subject_id) = 0
BEGIN
  SELECT RAISE(ABORT, 'DIRECT_SUBJECT_REQUIRED');
END;

CREATE TRIGGER topic_group_update_check BEFORE UPDATE ON topic_groups
WHEN (SELECT expected_questions FROM subjects WHERE id = new.subject_id) = 0
BEGIN
  SELECT RAISE(ABORT, 'DIRECT_SUBJECT_REQUIRED');
END;

CREATE TRIGGER topic_insert_check BEFORE INSERT ON topics
WHEN (SELECT expected_questions FROM subjects WHERE id = new.subject_id) = 0
BEGIN
  SELECT RAISE(ABORT, 'DIRECT_SUBJECT_REQUIRED');
END;

CREATE TRIGGER topic_update_check BEFORE UPDATE ON topics
WHEN (SELECT expected_questions FROM subjects WHERE id = new.subject_id) = 0
BEGIN
  SELECT RAISE(ABORT, 'DIRECT_SUBJECT_REQUIRED');
END;

CREATE TRIGGER question_insert_check BEFORE INSERT ON exam_questions
BEGIN
  SELECT RAISE(ABORT, 'DIRECT_SUBJECT_REQUIRED')
    WHERE (SELECT expected_questions FROM subjects WHERE id = new.subject_id) = 0;
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE')
    WHERE (SELECT exam_type FROM subjects WHERE id = new.subject_id) <>
          (SELECT exam_type FROM exams WHERE id = new.exam_id);
END;

CREATE TRIGGER question_update_check BEFORE UPDATE ON exam_questions
BEGIN
  SELECT RAISE(ABORT, 'DIRECT_SUBJECT_REQUIRED')
    WHERE (SELECT expected_questions FROM subjects WHERE id = new.subject_id) = 0;
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE')
    WHERE (SELECT exam_type FROM subjects WHERE id = new.subject_id) <>
          (SELECT exam_type FROM exams WHERE id = new.exam_id);
END;

CREATE TRIGGER result_insert_check BEFORE INSERT ON exam_subject_results
WHEN (SELECT exam_type FROM subjects WHERE id = new.subject_id) <>
     (SELECT exam_type FROM exams WHERE id = new.exam_id)
BEGIN
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE');
END;

CREATE TRIGGER result_update_check BEFORE UPDATE ON exam_subject_results
WHEN (SELECT exam_type FROM subjects WHERE id = new.subject_id) <>
     (SELECT exam_type FROM exams WHERE id = new.exam_id)
BEGIN
  SELECT RAISE(ABORT, 'SUBJECT_EXAM_TYPE');
END;

CREATE TRIGGER topic_alias_insert_check BEFORE INSERT ON topic_aliases
WHEN EXISTS (
  SELECT 1 FROM topic_groups WHERE subject_id = new.subject_id AND normalized_name = new.normalized_name
)
BEGIN
  SELECT RAISE(ABORT, 'ALIAS_MATCHES_GROUP');
END;

CREATE TRIGGER topic_alias_update_check BEFORE UPDATE ON topic_aliases
WHEN EXISTS (
  SELECT 1 FROM topic_groups WHERE subject_id = new.subject_id AND normalized_name = new.normalized_name
)
BEGIN
  SELECT RAISE(ABORT, 'ALIAS_MATCHES_GROUP');
END;
