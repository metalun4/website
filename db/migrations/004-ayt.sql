CREATE TABLE ayt_exam_tracks (
  exam_id TEXT NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
  track TEXT NOT NULL CHECK (track IN ('SAY', 'EA')),
  score REAL CHECK (score BETWEEN 0 AND 9999.99 AND score = round(score, 2)),
  PRIMARY KEY (exam_id, track)
) STRICT;

CREATE TABLE ayt_exam_rankings (
  exam_id TEXT NOT NULL,
  track TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('general', 'institution', 'branch', 'class')),
  rank INTEGER NOT NULL CHECK (rank > 0),
  participant_count INTEGER NOT NULL CHECK (participant_count BETWEEN rank AND 2147483647),
  PRIMARY KEY (exam_id, track, scope),
  FOREIGN KEY (exam_id, track) REFERENCES ayt_exam_tracks (exam_id, track) ON DELETE CASCADE
) STRICT;

CREATE TABLE ayt_goals (
  track TEXT PRIMARY KEY CHECK (track IN ('SAY', 'EA')),
  target_net REAL NOT NULL CHECK (target_net BETWEEN 0 AND 80 AND target_net = round(target_net, 2)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) CHECK (instant_key(updated_at) IS NOT NULL)
) STRICT;

CREATE TRIGGER ayt_track_exam_insert_check BEFORE INSERT ON ayt_exam_tracks
WHEN NOT EXISTS (SELECT 1 FROM exams WHERE id = new.exam_id AND exam_type = 'AYT')
BEGIN
  SELECT RAISE(ABORT, 'AYT_TRACK_EXAM_TYPE');
END;

CREATE TRIGGER ayt_track_exam_update_check BEFORE UPDATE OF exam_id ON ayt_exam_tracks
WHEN NOT EXISTS (SELECT 1 FROM exams WHERE id = new.exam_id AND exam_type = 'AYT')
BEGIN
  SELECT RAISE(ABORT, 'AYT_TRACK_EXAM_TYPE');
END;

CREATE TRIGGER ayt_exam_track_update_check BEFORE UPDATE OF exam_type ON exams
WHEN new.exam_type <> 'AYT' AND EXISTS (SELECT 1 FROM ayt_exam_tracks WHERE exam_id = old.id)
BEGIN
  SELECT RAISE(ABORT, 'AYT_TRACK_EXAM_TYPE');
END;
