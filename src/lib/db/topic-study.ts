import type { DatabaseSync } from "node:sqlite";
import { isUuid } from "../topic-stats";
import {
  isStudyDate, istanbulToday, parseStudyAnalysis, parseStudyCatalog, parseStudyClearResult,
  parseStudySaveResult, studyBuckets, type StudyAnalysis,
} from "../topic-study-view";
import { assertAdminSession } from "./admin-session";
import { readTransaction, transaction } from "./connection";

const findStudyGroup = `
  SELECT g.subject_id, s.exam_type FROM topic_groups g JOIN subjects s ON s.id = g.subject_id
  WHERE g.id = ?
`;

export function readStudyCatalog(db: DatabaseSync) {
  return readTransaction(db, () => parseStudyCatalog({
    subjects: db.prepare(`
      SELECT id, name, parent_id, display_order FROM subjects
      WHERE exam_type = 'TYT' ORDER BY display_order, id
    `).all(),
    groups: db.prepare(`
      SELECT g.id, g.subject_id, g.name, g.display_order, study.completed_on
      FROM topic_groups g JOIN subjects s ON s.id = g.subject_id
      LEFT JOIN topic_group_study study ON study.group_id = g.id
      WHERE s.exam_type = 'TYT' ORDER BY s.display_order, g.display_order, g.id
    `).all(),
    exams: db.prepare("SELECT id, name, exam_date FROM exams WHERE exam_type = 'TYT' ORDER BY exam_date, id").all(),
  }));
}

type MissingStudyExam = {
  status: "unavailable";
  reason: "exam_not_found";
  examId: null;
  examDate: null;
  hasStudyRecords: boolean;
  counts: null;
  postStudy: null;
};

export function readStudyAnalysis(db: DatabaseSync, examId: string, includeQuestions: boolean | null): StudyAnalysis;
export function readStudyAnalysis(db: DatabaseSync, examId: null, includeQuestions: boolean | null): MissingStudyExam;
export function readStudyAnalysis(db: DatabaseSync, examId: string | null, includeQuestions: boolean | null): StudyAnalysis | MissingStudyExam;
export function readStudyAnalysis(db: DatabaseSync, examId: string | null, includeQuestions: boolean | null): StudyAnalysis | MissingStudyExam {
  if (examId !== null && !isUuid(examId)) throw new Error("Deneme analizi isteği doğrulanamadı.");
  const id = examId?.toLowerCase() ?? null;
  const detailed = includeQuestions === true;
  const row = db.prepare(`
    WITH exam AS (
      SELECT id, exam_date, total_questions FROM exams WHERE id = ? AND exam_type = 'TYT'
    ), classified AS (
      SELECT q.id, q.subject_id, q.question_number, q.correct_answer, q.selected_answer,
        g.id AS group_id, g.name AS group_name, study.completed_on,
        CASE
          WHEN q.correct_answer = 'İPTAL' THEN 'cancelled'
          WHEN g.id IS NULL THEN 'unmapped'
          WHEN study.group_id IS NULL THEN 'missing_completion'
          WHEN e.exam_date = study.completed_on THEN 'same_day'
          WHEN e.exam_date < study.completed_on THEN 'pre_study'
          ELSE 'post_study'
        END AS bucket
      FROM exam e JOIN exam_questions q ON q.exam_id = e.id
      JOIN topics t ON t.id = q.topic_id
      LEFT JOIN topic_groups g ON g.id = t.group_id
      LEFT JOIN topic_group_study study ON study.group_id = g.id
    ), question_intervals(subject_id, first_number, last_number) AS (
      VALUES ('tyt_geometry', 31, 40), ('tyt_geography', 6, 10), ('tyt_philosophy', 11, 15),
        ('tyt_religion', 16, 20), ('tyt_chemistry', 8, 14), ('tyt_biology', 15, 20)
    ), availability AS (
      SELECT EXISTS(SELECT 1 FROM topic_group_study) AS has_study_records,
        EXISTS (
          SELECT 1 FROM exam e WHERE (SELECT count(*) FROM classified) = e.total_questions
          AND NOT EXISTS (
            SELECT 1 FROM subjects s
            LEFT JOIN question_intervals i ON i.subject_id = s.id
            LEFT JOIN classified q ON q.subject_id = s.id
            WHERE s.exam_type = 'TYT' AND s.expected_questions > 0
            GROUP BY s.id, s.expected_questions, i.first_number, i.last_number
            HAVING count(q.id) <> s.expected_questions
              OR min(q.question_number) <> coalesce(i.first_number, 1)
              OR max(q.question_number) <> coalesce(i.last_number, s.expected_questions)
          )
        ) AS usable
    ), totals AS (
      SELECT count(*) FILTER (WHERE bucket = 'cancelled') AS cancelled,
        count(*) FILTER (WHERE bucket = 'unmapped') AS unmapped,
        count(*) FILTER (WHERE bucket = 'missing_completion') AS missing_completion,
        count(*) FILTER (WHERE bucket = 'same_day') AS same_day,
        count(*) FILTER (WHERE bucket = 'pre_study') AS pre_study,
        count(*) FILTER (WHERE bucket = 'post_study') AS post_study,
        count(*) FILTER (WHERE bucket = 'post_study' AND selected_answer = correct_answer) AS post_correct,
        count(*) FILTER (WHERE bucket = 'post_study' AND selected_answer <> correct_answer) AS post_wrong,
        count(*) FILTER (WHERE bucket = 'post_study' AND selected_answer IS NULL) AS post_blank
      FROM classified
    )
    SELECT e.exam_date, a.has_study_records, a.usable, totals.*,
      CASE WHEN ? AND a.usable THEN (
        SELECT json_group_array(json_object(
          'id', q.id, 'bucket', q.bucket, 'group_id', q.group_id,
          'group_name', q.group_name, 'completed_on', q.completed_on
        ) ORDER BY s.display_order, q.question_number, q.id)
        FROM classified q JOIN subjects s ON s.id = q.subject_id
      ) END AS questions
    FROM availability a CROSS JOIN totals LEFT JOIN exam e ON true
  `).get(id, Number(detailed))!;

  const hasStudyRecords = row.has_study_records === 1;
  if (id === null) {
    return { status: "unavailable", reason: "exam_not_found", examId: null, examDate: null, hasStudyRecords, counts: null, postStudy: null };
  }
  const base = { exam_id: id, exam_date: row.exam_date, has_study_records: hasStudyRecords };
  if (row.usable !== 1) {
    return parseStudyAnalysis({
      ...base, status: "unavailable", reason: row.exam_date === null ? "exam_not_found" : "incomplete_questions",
      counts: null, post_study: null,
    }, detailed);
  }
  return parseStudyAnalysis({
    ...base, status: "available",
    counts: Object.fromEntries(studyBuckets.map(bucket => [bucket, row[bucket]])),
    post_study: { correct: row.post_correct, wrong: row.post_wrong, blank: row.post_blank },
    ...(detailed ? { questions: JSON.parse(row.questions as string) as unknown } : {}),
  }, detailed);
}

export function setStudyGroups(db: DatabaseSync, sessionId: string | null, input: {
  groupIds: readonly (string | null)[] | null;
  completedOn: string | null;
  overwrite: boolean | null;
  subjectId?: string;
  examType?: "TYT" | "AYT";
}) {
  return transaction(db, () => {
    assertAdminSession(db, sessionId);
    const { groupIds, completedOn, overwrite, subjectId, examType } = input;
    const now = new Date();
    if (!isStudyDate(completedOn) || completedOn > istanbulToday(now)) throw new Error("INVALID_COMPLETION_DATE");
    if (!groupIds?.length) throw new Error("EMPTY_GROUPS");
    if (typeof overwrite !== "boolean") throw new Error("INVALID_OVERWRITE");
    const ids = new Set(groupIds.map(id => id?.toLowerCase() ?? null));
    const findGroup = db.prepare(findStudyGroup);
    for (const id of ids) {
      const group = findGroup.get(id);
      if (!group || (examType !== undefined && group.exam_type !== examType)) throw new Error("GROUP_NOT_FOUND");
      if (subjectId !== undefined && group.subject_id !== subjectId) throw new Error("SUBJECT_MISMATCH");
    }

    const save = db.prepare(`
      INSERT INTO topic_group_study (group_id, completed_on, created_at, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (group_id) DO UPDATE SET completed_on = excluded.completed_on, updated_at = excluded.updated_at WHERE ?
    `);
    const timestamp = now.toISOString();
    let saved = 0;
    for (const id of ids) saved += Number(save.run(id, completedOn, timestamp, timestamp, Number(overwrite)).changes);
    return parseStudySaveResult({ status: "saved", saved, skipped: ids.size - saved });
  });
}

export function clearStudyGroup(db: DatabaseSync, sessionId: string | null, groupId: string | null, examType?: "TYT" | "AYT") {
  return transaction(db, () => {
    assertAdminSession(db, sessionId);
    const id = groupId?.toLowerCase() ?? null;
    const group = db.prepare(findStudyGroup).get(id);
    if (!group || (examType !== undefined && group.exam_type !== examType)) throw new Error("GROUP_NOT_FOUND");
    const result = db.prepare("DELETE FROM topic_group_study WHERE group_id = ?").run(id);
    return parseStudyClearResult({ status: "cleared", group_id: id, cleared: Number(result.changes) > 0 });
  });
}
