ALTER TABLE exam_questions ADD COLUMN reviewed_topic_id TEXT REFERENCES topics (id);

CREATE INDEX exam_questions_reviewed_topic_idx ON exam_questions (reviewed_topic_id)
  WHERE reviewed_topic_id IS NOT NULL;
CREATE INDEX exam_questions_effective_topic_idx ON exam_questions (coalesce(reviewed_topic_id, topic_id));

CREATE TRIGGER question_reviewed_topic_insert_check BEFORE INSERT ON exam_questions
WHEN new.reviewed_topic_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM topics t JOIN subjects s ON s.id = t.subject_id
  WHERE t.id = new.reviewed_topic_id AND (
    t.subject_id = new.subject_id OR (
      new.subject_id = 'ayt_geometry' AND t.subject_id = 'ayt_math' AND s.exam_type = 'AYT'
      AND (SELECT exam_type FROM exams WHERE id = new.exam_id) = 'AYT'
    )
  )
)
BEGIN
  SELECT RAISE(ABORT, 'REVIEWED_TOPIC_SUBJECT_MISMATCH');
END;

CREATE TRIGGER question_reviewed_topic_update_check
BEFORE UPDATE OF reviewed_topic_id, subject_id, exam_id ON exam_questions
WHEN new.reviewed_topic_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM topics t JOIN subjects s ON s.id = t.subject_id
  WHERE t.id = new.reviewed_topic_id AND (
    t.subject_id = new.subject_id OR (
      new.subject_id = 'ayt_geometry' AND t.subject_id = 'ayt_math' AND s.exam_type = 'AYT'
      AND (SELECT exam_type FROM exams WHERE id = new.exam_id) = 'AYT'
    )
  )
)
BEGIN
  SELECT RAISE(ABORT, 'REVIEWED_TOPIC_SUBJECT_MISMATCH');
END;

CREATE TRIGGER topic_reviewed_subject_update_check BEFORE UPDATE OF subject_id ON topics
WHEN EXISTS (
  SELECT 1 FROM exam_questions q JOIN exams e ON e.id = q.exam_id
  WHERE q.reviewed_topic_id = old.id AND q.subject_id <> new.subject_id
    AND NOT (
      q.subject_id = 'ayt_geometry' AND new.subject_id = 'ayt_math' AND e.exam_type = 'AYT'
      AND (SELECT exam_type FROM subjects WHERE id = new.subject_id) = 'AYT'
    )
)
BEGIN
  SELECT RAISE(ABORT, 'REVIEWED_TOPIC_SUBJECT_MISMATCH');
END;
