CREATE TABLE exam_rank_estimates (
  exam_id TEXT NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
  year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  estimated_rank INTEGER NOT NULL CHECK (estimated_rank BETWEEN 1 AND 2147483647),
  PRIMARY KEY (exam_id, year)
) STRICT;
