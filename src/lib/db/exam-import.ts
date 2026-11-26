import type { DatabaseSync } from "node:sqlite";
import { normalizeTopic, truncated } from "../exam-import/normalize";
import type { Counts, ExamInfo, ImportResult, ParsedExam, ParsedQuestion, Ranking, SubjectResult, Topic } from "../exam-import/types";
import { validateExam } from "../exam-import/validate";
import { assertAdminSession } from "./admin-session";
import { readTransaction, transaction } from "./connection";
import { resolveTopicGroup } from "./topic-groups";

type ImportMatch = { status: "new"; exam_id: null } | { status: "duplicate" | "collision"; exam_id: string };
type TopicRecord = Omit<Topic, "needs_review"> & { needs_review: number; group_id: string | null };
type PrintedLabel = Pick<ParsedQuestion, "subject_id" | "topic_label">;

const examFields = [
  "exam_type", "name", "exam_date", "institution_name", "class_label", "score", "total_questions",
  "total_correct", "total_wrong", "total_blank", "total_net", "average_net", "source_pdf_path",
] as const satisfies readonly (keyof ExamInfo)[];
const resultFields = [
  "subject_id", "result_scope", "question_count", "correct_count", "wrong_count", "blank_count", "net", "average_net",
] as const satisfies readonly (keyof SubjectResult)[];
const rankingFields = ["scope", "rank", "participant_count"] as const satisfies readonly (keyof Ranking)[];
const questionFields = ["subject_id", "question_number", "correct_answer", "selected_answer", "normalized_label"] as const;
type ComparedQuestion = Omit<ParsedQuestion, "topic_label" | "solution_url"> & { normalized_label: string };
type AytTrackResult = NonNullable<ParsedExam["ayt_tracks"]>[number];

function sameOrderedRows<T>(a: T[], b: T[], fields: readonly (keyof T)[]) {
  return a.length === b.length && a.every((row, i) => fields.every(field => row[field] === b[i][field]));
}

function sameAytTracks(db: DatabaseSync, examId: string, incoming: readonly AytTrackResult[]) {
  const tracks = db.prepare("SELECT track, score FROM ayt_exam_tracks WHERE exam_id = ? ORDER BY track")
    .all(examId) as Omit<AytTrackResult, "rankings">[];
  const rankings = db.prepare(`
    SELECT ${rankingFields.join(", ")} FROM ayt_exam_rankings WHERE exam_id = ? AND track = ? ORDER BY scope
  `);
  return tracks.length === incoming.length && incoming.every(track =>
    tracks.some(row => row.track === track.track && row.score === track.score) &&
    sameOrderedRows([...track.rankings].sort((a, b) => a.scope.localeCompare(b.scope)),
      rankings.all(examId, track.track) as Ranking[], rankingFields));
}

function findDuplicate(db: DatabaseSync, report: ParsedExam): ImportMatch {
  const candidates = db.prepare(`
    SELECT id, ${examFields.join(", ")} FROM exams WHERE exam_type = ? AND exam_date = ? ORDER BY id
  `).all(report.exam.exam_type, report.exam.exam_date) as (Omit<ExamInfo, "report_generated_at" | "source_pdf_path"> & { id: string; source_pdf_path: string | null })[];
  if (!candidates.length) return { status: "new", exam_id: null };

  const incomingQuestions: ComparedQuestion[] = report.questions.map(q => ({ ...q, normalized_label: normalizeTopic(q.topic_label) }))
    .sort((a, b) => a.subject_id.localeCompare(b.subject_id) || a.question_number - b.question_number);
  const incomingResults = [...report.subjects].sort((a, b) => a.subject_id.localeCompare(b.subject_id) || a.result_scope.localeCompare(b.result_scope));
  const incomingRankings = [...report.rankings].sort((a, b) => a.scope.localeCompare(b.scope));
  const incomingName = normalizeTopic(report.exam.name);
  const questions = db.prepare(`
    SELECT q.subject_id, q.question_number, q.correct_answer, q.selected_answer,
           normalize_topic_label(coalesce(q.source_topic_label, t.name)) AS normalized_label
    FROM exam_questions q JOIN topics t ON t.id = q.topic_id
    WHERE q.exam_id = ? ORDER BY q.subject_id, q.question_number
  `);
  const results = db.prepare(`
    SELECT ${resultFields.join(", ")} FROM exam_subject_results WHERE exam_id = ? ORDER BY subject_id, result_scope
  `);
  const rankings = db.prepare(`
    SELECT ${rankingFields.join(", ")} FROM exam_rankings WHERE exam_id = ? ORDER BY scope
  `);
  let collisionId: string | null = null;
  for (const candidate of candidates) {
    const sameQuestions = sameOrderedRows(incomingQuestions, questions.all(candidate.id) as ComparedQuestion[], questionFields);
    if (sameQuestions && examFields.every(field => candidate[field] === report.exam[field]) &&
      sameOrderedRows(incomingResults, results.all(candidate.id) as SubjectResult[], resultFields) &&
      sameOrderedRows(incomingRankings, rankings.all(candidate.id) as Ranking[], rankingFields) &&
      (report.exam.exam_type === "TYT" || sameAytTracks(db, candidate.id, report.ayt_tracks ?? []))) {
      return { status: "duplicate", exam_id: candidate.id };
    }
    if (sameQuestions || normalizeTopic(candidate.name) === incomingName) collisionId = candidate.id;
  }
  return collisionId ? { status: "collision", exam_id: collisionId } : { status: "new", exam_id: null };
}

function toTopic({ id, subject_id, name, normalized_name, needs_review }: TopicRecord): Topic {
  return { id, subject_id, name, normalized_name, needs_review: needs_review === 1 };
}

function labelKey(label: PrintedLabel) {
  return `${label.subject_id}\u0000${normalizeTopic(label.topic_label)}`;
}

function resolveLabels(db: DatabaseSync, questions: ParsedQuestion[], source: "printed" | "corrected") {
  const findExisting = db.prepare(`
    SELECT id, subject_id, name, normalized_name, needs_review, group_id FROM topics
    WHERE id = coalesce(
      (SELECT canonical_topic_id FROM topic_label_corrections WHERE ? AND subject_id = ? AND normalized_source = ?),
      (SELECT id FROM topics WHERE subject_id = ? AND normalized_name = ?)
    )
  `);
  const labels = new Map<string, PrintedLabel & { normalized: string; topic: TopicRecord | undefined; group: string | null; review: boolean }>();
  for (const { subject_id, topic_label } of questions) {
    const normalized = normalizeTopic(topic_label);
    const key = `${subject_id}\u0000${normalized}`;
    if (labels.has(key)) continue;
    const topic = findExisting.get(Number(source === "corrected"), subject_id, normalized, subject_id, normalized) as TopicRecord | undefined;
    labels.set(key, {
      subject_id, topic_label, normalized, topic,
      group: topic ? topic.group_id : resolveTopicGroup(db, subject_id, topic_label),
      review: topic ? topic.needs_review === 1 : truncated(topic_label),
    });
  }
  return labels;
}

export function previewExamImport(db: DatabaseSync, report: ParsedExam) {
  return readTransaction(db, () => {
    const match = findDuplicate(db, report);
    const labels = resolveLabels(db, report.questions, "printed");
    const reviewed = match.status === "duplicate" ? db.prepare(`
      SELECT q.subject_id AS printed_subject, q.question_number, t.*
      FROM exam_questions q JOIN topics t ON t.id = q.reviewed_topic_id WHERE q.exam_id = ?
    `).all(match.exam_id) as (TopicRecord & { printed_subject: string; question_number: number })[] : [];
    const reviews = new Map(reviewed.map(t => [`${t.printed_subject}:${t.question_number}`, t]));
    const topics = new Map<string, Topic>();
    const reviewLabels = new Map<string, PrintedLabel>();
    const unassignedLabels = new Map<string, PrintedLabel>();
    for (const { subject_id, topic_label, question_number } of report.questions) {
      const printed = { subject_id, topic_label };
      const resolved = labels.get(labelKey(printed))!;
      const review = reviews.get(`${subject_id}:${question_number}`);
      const topic = review ?? resolved.topic;
      const printedKey = `${subject_id}\u0000${topic_label}`;
      if (topic) topics.set(topic.id, toTopic(topic));
      if (review ? review.needs_review : resolved.review) reviewLabels.set(printedKey, printed);
      if (!(review ? review.group_id : resolved.group)) unassignedLabels.set(printedKey, printed);
    }
    return { ...match, topics: [...topics.values()], review_labels: [...reviewLabels.values()], unassigned_labels: [...unassignedLabels.values()] };
  });
}

export function previewTytImport(db: DatabaseSync, report: ParsedExam) {
  if (report.exam.exam_type !== "TYT") throw new Error("INVALID_REPORT");
  return previewExamImport(db, report);
}

function importResult(db: DatabaseSync, status: ImportResult["status"], examId: string): ImportResult {
  const topics = db.prepare(`
    SELECT DISTINCT t.id, t.subject_id, t.name, t.normalized_name, t.needs_review, t.group_id
    FROM topics t JOIN exam_questions q ON coalesce(q.reviewed_topic_id, q.topic_id) = t.id
    WHERE q.exam_id = ? ORDER BY t.subject_id, t.normalized_name
  `).all(examId) as TopicRecord[];
  return {
    status, exam_id: examId,
    review_topics: topics.filter(topic => topic.needs_review === 1).map(toTopic),
    unassigned_topics: topics.filter(topic => topic.group_id === null).map(toTopic),
  };
}

const answerTotals = `
  count(*) AS question_count,
  count(*) FILTER (WHERE q.correct_answer = 'İPTAL' OR q.selected_answer = q.correct_answer) AS correct_count,
  count(*) FILTER (WHERE q.correct_answer <> 'İPTAL' AND q.selected_answer <> q.correct_answer) AS wrong_count,
  count(*) FILTER (WHERE q.correct_answer <> 'İPTAL' AND q.selected_answer IS NULL) AS blank_count
`;
const aggregateSubjects = new Set(["tyt_social", "tyt_math", "tyt_science"]);
const firstQuestionBySubject: Partial<Record<string, number>> = {
  tyt_geometry: 31, tyt_geography: 6, tyt_philosophy: 11, tyt_religion: 16, tyt_chemistry: 8, tyt_biology: 15,
};

function verifyStoredTytReport(db: DatabaseSync, id: string, exam: ExamInfo) {
  const actual = db.prepare(`SELECT ${answerTotals} FROM exam_questions q WHERE q.exam_id = ?`).get(id) as Counts;
  if (actual.question_count !== exam.total_questions || actual.correct_count !== exam.total_correct ||
    actual.wrong_count !== exam.total_wrong || actual.blank_count !== exam.total_blank) throw new Error("ANSWER_TOTAL_MISMATCH");

  const ranges = db.prepare(`
    SELECT s.id, s.expected_questions, count(q.id) AS count, min(q.question_number) AS first, max(q.question_number) AS last
    FROM subjects s LEFT JOIN exam_questions q ON q.subject_id = s.id AND q.exam_id = ?
    WHERE s.exam_type = 'TYT' AND s.expected_questions > 0 GROUP BY s.id, s.expected_questions
  `).all(id) as { id: string; expected_questions: number; count: number; first: number | null; last: number | null }[];
  if (ranges.some(range => {
    const first = firstQuestionBySubject[range.id] ?? 1;
    return range.count !== range.expected_questions || range.first !== first || range.last !== first + range.expected_questions - 1;
  })) throw new Error("SUBJECT_QUESTION_MISMATCH");

  const results = db.prepare(`
    SELECT r.subject_id, r.result_scope, r.question_count, r.correct_count, r.wrong_count, r.blank_count,
           coalesce(s.expected_questions, 0) AS expected_questions
    FROM exam_subject_results r JOIN subjects s ON s.id = r.subject_id WHERE r.exam_id = ?
  `).all(id) as (SubjectResult & { expected_questions: number })[];
  const subjectTotals = db.prepare(`
    WITH RECURSIVE included(id) AS (
      SELECT ?
      UNION
      SELECT s.id FROM subjects s JOIN included i ON s.parent_id = i.id WHERE ? = 'aggregate'
    )
    SELECT ${answerTotals} FROM exam_questions q JOIN included i ON q.subject_id = i.id WHERE q.exam_id = ?
  `);
  for (const result of results) {
    if (result.result_scope === "direct" ? result.expected_questions === 0 : !aggregateSubjects.has(result.subject_id)) {
      throw new Error("RESULT_SCOPE_MISMATCH");
    }
    const counts = subjectTotals.get(result.subject_id, result.result_scope, id) as Counts;
    if (counts.question_count !== result.question_count || counts.correct_count !== result.correct_count ||
      counts.wrong_count !== result.wrong_count || counts.blank_count !== result.blank_count) throw new Error("SUBJECT_RESULT_MISMATCH");
  }
  const ranks = db.prepare("SELECT count(*) AS count FROM exam_rankings WHERE exam_id = ?").get(id) as { count: number };
  if (results.length !== 13 || ranks.count !== 4) throw new Error("INCOMPLETE_REPORT");
}

function insertAytTracks(db: DatabaseSync, examId: string, tracks: readonly AytTrackResult[]) {
  const insertTrack = db.prepare("INSERT INTO ayt_exam_tracks (exam_id, track, score) VALUES (?, ?, ?)");
  const insertRanking = db.prepare(`
    INSERT INTO ayt_exam_rankings (exam_id, track, ${rankingFields.join(", ")}) VALUES (?, ?, ?, ?, ?)
  `);
  for (const track of tracks) {
    insertTrack.run(examId, track.track, track.score);
    for (const ranking of track.rankings) {
      insertRanking.run(examId, track.track, ...rankingFields.map(field => ranking[field]));
    }
  }
}

// The caller holds the write transaction for validation, deduplication, and persistence.
export function writeExamReport(db: DatabaseSync, report: ParsedExam, examType: ExamInfo["exam_type"]): ImportResult {
  if (!db.isTransaction) throw new Error("EXAM_IMPORT_TRANSACTION_REQUIRED");
  const { exam, questions, subjects, rankings } = report;
  if (exam?.exam_type !== examType || !Array.isArray(questions) || !Array.isArray(subjects) || !Array.isArray(rankings) ||
    exam.source_pdf_path !== null) throw new Error("INVALID_REPORT");
  if (examType === "TYT") {
    if (exam.total_questions !== 120 || report.ayt_tracks !== undefined) throw new Error("INVALID_REPORT");
    if (questions.length !== 120 || subjects.length !== 13 || rankings.length !== 4) throw new Error("INCOMPLETE_REPORT");
  } else {
    validateExam(report);
  }

  const match = findDuplicate(db, report);
  if (match.status !== "new") return importResult(db, match.status, match.exam_id);

  const { id } = db.prepare(`
    INSERT INTO exams (${examFields.join(", ")}, report_generated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
  `).get(...examFields.map(field => exam[field]), exam.report_generated_at) as { id: string };

  const labels = resolveLabels(db, questions, "corrected");
  const insertTopic = db.prepare(`
    INSERT INTO topics (subject_id, name, normalized_name, needs_review, group_id) VALUES (?, ?, ?, ?, ?) RETURNING id
  `);
  const topicIds = new Map<string, string>();
  for (const [key, label] of labels) {
    const topic = label.topic ?? insertTopic.get(label.subject_id, label.topic_label, label.normalized, Number(label.review), label.group) as { id: string };
    topicIds.set(key, topic.id);
  }

  const insertQuestion = db.prepare(`
    INSERT INTO exam_questions
      (exam_id, question_number, subject_id, topic_id, correct_answer, selected_answer, solution_url, source_topic_label)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const question of questions) {
    insertQuestion.run(id, question.question_number, question.subject_id, topicIds.get(labelKey(question))!, question.correct_answer,
      question.selected_answer, question.solution_url, question.topic_label);
  }

  const insertResult = db.prepare(`INSERT INTO exam_subject_results (exam_id, ${resultFields.join(", ")}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const result of subjects) insertResult.run(id, ...resultFields.map(field => result[field]));
  const insertRanking = db.prepare(`INSERT INTO exam_rankings (exam_id, ${rankingFields.join(", ")}) VALUES (?, ?, ?, ?)`);
  for (const ranking of rankings) insertRanking.run(id, ...rankingFields.map(field => ranking[field]));

  if (examType === "AYT") insertAytTracks(db, id, report.ayt_tracks!);
  else verifyStoredTytReport(db, id, exam);
  return importResult(db, "imported", id);
}

export function importTytExam(db: DatabaseSync, report: ParsedExam, sessionId: string): ImportResult {
  return importExamWithSession(db, report, "TYT", sessionId);
}

export function importAytExam(db: DatabaseSync, report: ParsedExam, sessionId: string): ImportResult {
  return importExamWithSession(db, report, "AYT", sessionId);
}

function importExamWithSession(db: DatabaseSync, report: ParsedExam, examType: ExamInfo["exam_type"], sessionId: string): ImportResult {
  return transaction(db, () => {
    assertAdminSession(db, sessionId);
    return writeExamReport(db, report, examType);
  });
}
