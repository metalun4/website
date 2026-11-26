import type { DatabaseSync } from "node:sqlite";
import { subjectParts, type Exam } from "../../app/yks27/tyt/data";
import { isExamId, type DetailQuestion, type ExamDetail } from "../exam-detail";
import type { RankEstimate, Ranking, SubjectResult } from "../exam-import/types";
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
    `).all() as (Omit<StoredExam, "subjects" | "parts" | "estimates" | "note" | "excluded"> & { note: string | null; excluded_flag: number | null })[];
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
    const estimates = db.prepare(`
      SELECT x.exam_id, x.year, x.estimated_rank AS rank
      FROM exam_rank_estimates x JOIN exams e ON e.id = x.exam_id
      WHERE e.exam_type = 'TYT' ORDER BY x.exam_id, x.year
    `).all() as (RankEstimate & { exam_id: string })[];
    const estimatesByExam = new Map<string, RankEstimate[]>();
    for (const { exam_id, year, rank } of estimates) {
      const list = estimatesByExam.get(exam_id) ?? [];
      list.push({ year, rank });
      estimatesByExam.set(exam_id, list);
    }
    return exams.map(({ excluded_flag, ...exam }) => ({
      ...exam,
      note: exam.note ?? null,
      excluded: excluded_flag === 1,
      estimates: estimatesByExam.get(exam.id) ?? [],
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

export function readTytExamDetail(db: DatabaseSync, examId: string): ExamDetail | null {
  if (!isExamId(examId)) return null;
  const id = examId.toLowerCase();
  return readTransaction(db, () => {
    const row = db.prepare(`
      SELECT e.id, e.name, e.exam_date, e.institution_name, e.class_label, e.score,
             e.total_questions, e.total_correct, e.total_wrong, e.total_blank, e.total_net, e.average_net,
             a.note, a.exclude_from_trend AS excluded_flag
      FROM exams e LEFT JOIN exam_annotations a ON a.exam_id = e.id
      WHERE e.id = ? AND e.exam_type = 'TYT'
    `).get(id) as (Omit<ExamDetail, "exam_subject_results" | "exam_rankings" | "exam_rank_estimates" | "exam_questions" | "note" | "excluded"> & { note: string | null; excluded_flag: number | null }) | undefined;
    if (!row) return null;
    const { excluded_flag, ...exam } = row;

    const results = db.prepare(`
      SELECT r.subject_id, r.result_scope, r.question_count, r.correct_count, r.wrong_count, r.blank_count,
             r.net, r.average_net, s.name AS subject_name, s.parent_id, s.display_order
      FROM exam_subject_results r JOIN subjects s ON s.id = r.subject_id
      WHERE r.exam_id = ? ORDER BY s.display_order, r.subject_id, r.result_scope
    `).all(id) as (SubjectResult & { subject_name: string; parent_id: string | null; display_order: number })[];
    const rankings = db.prepare(`
      SELECT scope, rank, participant_count FROM exam_rankings WHERE exam_id = ? ORDER BY scope
    `).all(id) as Ranking[];
    const estimates = db.prepare(`
      SELECT year, estimated_rank AS rank FROM exam_rank_estimates WHERE exam_id = ? ORDER BY year
    `).all(id) as RankEstimate[];
    const questions = db.prepare(`
      SELECT q.id, q.subject_id, q.question_number, q.correct_answer, q.selected_answer, q.solution_url,
             t.name AS topic_name, t.needs_review
      FROM exam_questions q JOIN topics t ON t.id = q.topic_id JOIN subjects s ON s.id = q.subject_id
      WHERE q.exam_id = ? ORDER BY s.display_order, q.subject_id, q.question_number
    `).all(id) as (Omit<DetailQuestion, "topic"> & { topic_name: string; needs_review: number })[];

    return {
      ...exam,
      note: exam.note ?? null,
      excluded: excluded_flag === 1,
      exam_subject_results: results.map(({ subject_name, parent_id, display_order, ...result }) => ({
        ...result, subject: { id: result.subject_id, name: subject_name, parent_id, display_order },
      })),
      exam_rankings: rankings.map(ranking => ({ ...ranking })),
      exam_rank_estimates: estimates.map(estimate => ({ ...estimate })),
      exam_questions: questions.map(({ topic_name, needs_review, ...question }) => ({
        ...question, topic: { name: topic_name, needs_review: needs_review === 1 },
      })),
    };
  });
}
