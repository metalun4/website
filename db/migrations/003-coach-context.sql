CREATE TABLE exam_annotations (
  exam_id TEXT PRIMARY KEY REFERENCES exams (id) ON DELETE CASCADE,
  note TEXT CHECK (note IS NULL OR (length(trim(note)) BETWEEN 1 AND 2000 AND note = trim(note))),
  exclude_from_trend INTEGER NOT NULL DEFAULT 0 CHECK (exclude_from_trend IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) CHECK (instant_key(updated_at) IS NOT NULL),
  CHECK (note IS NOT NULL OR exclude_from_trend = 1)
) STRICT;

CREATE TABLE tyt_goals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  target_net REAL NOT NULL CHECK (target_net BETWEEN 0 AND 120 AND target_net = round(target_net, 2)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) CHECK (instant_key(updated_at) IS NOT NULL)
) STRICT;
