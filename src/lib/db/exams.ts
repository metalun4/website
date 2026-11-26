import type { DatabaseSync } from "node:sqlite";
import { subjectParts, type Exam } from "../../app/yks27/tyt/data";
import { isExamId, type DetailQuestion, type ExamDetail } from "../exam-detail";
import type { Ranking, SubjectResult } from "../exam-import/types";
import { scopeSubjects, trackKey, type AytScope } from "../yks-scope";
import { AYT_TRACK_SECTIONS } from "../exam-import/types";
import { readTransaction } from "./connection";

export type StoredExam = Exam & { id: string };

const sections = ["tyt_turkish", "tyt_social", "tyt_math", "tyt_science"];
const partIds = subjectParts.map(part => part.id);

export function listTytExams(db: DatabaseSync): StoredExam[] {
  return readTransaction(db, () => {
    const exams = db.prepare(`
      SELECT e.id, e.name, e.exam_date AS date, e.score, e.average_net, g.rank, g.participant_count AS participants,
             a.note, a.exclude_from_trend AS excluded_flag
      FROM exams e LEFT JOIN exam_rankings g ON g.exam_id = e.id AND g.scope = 'general'
      LEFT JOIN exam_annotations a ON a.exam_id = e.id
      WHERE e.exam_type = 'TYT'
      ORDER BY e.exam_date, e.id
    `).all() as (Omit<StoredExam, "subjects" | "parts" | "note" | "excluded"> & { note: string | null; excluded_flag: number | null })[];
    const results = db.prepare(`
      SELECT r.exam_id, r.subject_id, r.correct_count AS correct, r.wrong_count AS incorrect, r.average_net AS average
      FROM exam_subject_results r JOIN exams e ON e.id = r.exam_id
      WHERE e.exam_type = 'TYT' AND (
        (r.subject_id = 'tyt_turkish' AND r.result_scope = 'direct') OR
        (r.subject_id IN ('tyt_social', 'tyt_math', 'tyt_science') AND r.result_scope = 'aggregate')
      )
    `).all() as (StoredExam["subjects"][number] & { exam_id: string; subject_id: string })[];
    const bySubject = new Map(results.map(result => [`${result.exam_id}:${result.subject_id}`, result]));
    const parts = db.prepare(`
      SELECT r.exam_id, r.subject_id, r.correct_count AS correct, r.wrong_count AS incorrect, r.average_net AS average
      FROM exam_subject_results r JOIN exams e ON e.id = r.exam_id
      WHERE e.exam_type = 'TYT' AND r.result_scope = 'direct' AND r.subject_id IN (${partIds.map(() => "?").join(", ")})
    `).all(...partIds) as ({ exam_id: string; subject_id: string } & StoredExam["subjects"][number])[];
    const byPart = new Map(parts.map(part => [`${part.exam_id}:${part.subject_id}`, part]));
    return exams.map(({ excluded_flag, ...exam }) => ({
      ...exam,
      note: exam.note ?? null,
      excluded: excluded_flag === 1,
      subjects: sections.map(subjectId => {
        const result = bySubject.get(`${exam.id}:${subjectId}`);
        return { correct: result?.correct ?? null, incorrect: result?.incorrect ?? null, average: result?.average ?? null };
      }),
      parts: partIds.map(partId => {
        const part = byPart.get(`${exam.id}:${partId}`);
        return { id: partId, correct: part?.correct ?? null, incorrect: part?.incorrect ?? null, average: part?.average ?? null };
      }),
    }));
  });
}

export function listAytExams(db: DatabaseSync, scope: AytScope): StoredExam[] {
  const track = trackKey(scope);
  const sections = AYT_TRACK_SECTIONS[track];
  const partIds = scopeSubjects(scope).filter(subject => subject.count !== 0).map(subject => subject.id);
  return readTransaction(db, () => {
    const rows = db.prepare(`
      SELECT e.id, e.name, e.exam_date AS date, tr.score, g.rank, g.participant_count AS participants,
             a.note, coalesce(a.exclude_from_trend, 0) AS excluded
      FROM ayt_exam_tracks tr JOIN exams e ON e.id = tr.exam_id
      LEFT JOIN ayt_exam_rankings g ON g.exam_id = e.id AND g.track = tr.track AND g.scope = 'general'
      LEFT JOIN exam_annotations a ON a.exam_id = e.id
      WHERE tr.track = ? ORDER BY e.exam_date, e.id
    `).all(track) as { id: string; name: string; date: string; score: number | null; rank: number | null;
      participants: number | null; note: string | null; excluded: number }[];
    const results = db.prepare(`
      SELECT r.exam_id, r.subject_id AS id, r.result_scope, r.correct_count AS correct,
             r.wrong_count AS incorrect, r.average_net AS average, r.question_count AS questions
      FROM exam_subject_results r JOIN ayt_exam_tracks tr ON tr.exam_id = r.exam_id WHERE tr.track = ?
    `).all(track) as { exam_id: string; id: string; result_scope: string; correct: number; incorrect: number;
      average: number | null; questions: number }[];
    const byExam = Map.groupBy(results, row => row.exam_id);
    return rows.map(row => {
      const examResults = byExam.get(row.id) ?? [];
      const subjects = sections.map(id => {
        const result = examResults.find(r => r.id === id && r.result_scope === "aggregate");
        if (!result) throw new Error("AYT test sonucu eksik.");
        return { correct: result.correct, incorrect: result.incorrect, average: result.average };
      });
      const parts = examResults.filter(r => r.result_scope === "direct" && partIds.some(id => id === r.id))
        .map(({ id, correct, incorrect, average, questions }) => ({ id, correct, incorrect, average, questions }));
      return { ...row, excluded: Boolean(row.excluded), subjects, parts, average_net: null };
    });
  });
}

export function readTytExamDetail(db: DatabaseSync, examId: string) {
  return readExamDetail(db, examId);
}

export function readExamDetail(db: DatabaseSync, examId: string, scope?: AytScope): ExamDetail | null {
  if (!isExamId(examId)) return null;
  const id = examId.toLowerCase();
  return readTransaction(db, () => {
    const row = db.prepare(`
      SELECT e.id, e.name, e.exam_date, e.institution_name, e.class_label, e.score,
             e.total_questions, e.total_correct, e.total_wrong, e.total_blank, e.total_net, e.average_net,
             a.note, a.exclude_from_trend AS excluded_flag
      FROM exams e LEFT JOIN exam_annotations a ON a.exam_id = e.id
      WHERE e.id = ? AND e.exam_type = ?
    `).get(id, scope ? "AYT" : "TYT") as (Omit<ExamDetail, "exam_subject_results" | "exam_rankings" | "exam_questions" | "note" | "excluded"> & { note: string | null; excluded_flag: number | null }) | undefined;
    if (!row) return null;
    const { excluded_flag, ...exam } = row;
    const track = scope && trackKey(scope);
    const trackRow = track && db.prepare("SELECT score FROM ayt_exam_tracks WHERE exam_id = ? AND track = ?").get(id, track);
    if (track && !trackRow) return null;
    const subjectIds = scope && new Set<string>(scopeSubjects(scope).map(subject => subject.id));

    const results = db.prepare(`
      SELECT r.subject_id, r.result_scope, r.question_count, r.correct_count, r.wrong_count, r.blank_count,
             r.net, r.average_net, s.name AS subject_name, s.parent_id, s.display_order
      FROM exam_subject_results r JOIN subjects s ON s.id = r.subject_id
      WHERE r.exam_id = ? ORDER BY s.display_order, r.subject_id, r.result_scope
    `).all(id) as (SubjectResult & { subject_name: string; parent_id: string | null; display_order: number })[];
    const rankings = (track
      ? db.prepare("SELECT scope, rank, participant_count FROM ayt_exam_rankings WHERE exam_id = ? AND track = ? ORDER BY scope").all(id, track)
      : db.prepare("SELECT scope, rank, participant_count FROM exam_rankings WHERE exam_id = ? ORDER BY scope").all(id)) as Ranking[];
    const questions = db.prepare(`
      SELECT q.id, q.subject_id, q.question_number, q.correct_answer, q.selected_answer, q.solution_url,
             t.name AS topic_name, t.subject_id AS topic_subject_id, t.needs_review
      FROM exam_questions q JOIN topics t ON t.id = coalesce(q.reviewed_topic_id, q.topic_id)
      JOIN subjects s ON s.id = q.subject_id
      WHERE q.exam_id = ? ORDER BY s.display_order, q.subject_id, q.question_number
    `).all(id) as (Omit<DetailQuestion, "topic"> & { topic_name: string; topic_subject_id: string; needs_review: number })[];

    const visible = results.filter(r => !subjectIds || subjectIds.has(r.subject_id));
    if (trackRow) {
      const totals = visible.filter(r => r.result_scope === "aggregate");
      exam.total_questions = totals.reduce((sum, r) => sum + r.question_count, 0);
      exam.total_correct = totals.reduce((sum, r) => sum + r.correct_count, 0);
      exam.total_wrong = totals.reduce((sum, r) => sum + r.wrong_count, 0);
      exam.total_blank = totals.reduce((sum, r) => sum + r.blank_count, 0);
      exam.total_net = exam.total_correct - exam.total_wrong / 4;
      exam.score = trackRow.score as number | null;
      exam.average_net = null;
    }
    return {
      ...exam,
      note: exam.note ?? null,
      excluded: excluded_flag === 1,
      exam_subject_results: visible.map(({ subject_name, parent_id, display_order, ...result }) => ({
        ...result, subject: { id: result.subject_id, name: subject_name, parent_id, display_order },
      })),
      exam_rankings: rankings.map(ranking => ({ ...ranking })),
      exam_questions: questions.filter(q => !subjectIds || subjectIds.has(q.subject_id)).map(({ topic_name, topic_subject_id, needs_review, ...question }) => ({
        ...question,
        topic: {
          name: topic_name,
          needs_review: needs_review === 1,
          ...(topic_subject_id !== question.subject_id ? { subject_id: topic_subject_id } : {}),
        },
      })),
    };
  });
}
