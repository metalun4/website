import type { DatabaseSync } from "node:sqlite";
import { normalizeTopic } from "../exam-import/normalize";
import { isUuid } from "../topic-stats";
import { parseTopicAnalysis, parseTopicBreakdown, parseTopicCatalog } from "../topic-view";
import { assertAdminSession } from "./admin-session";
import { readTransaction, transaction } from "./connection";

import { scopeSql } from "./exam-scope";
import type { YksScope } from "../yks-scope";

const answerCounts = `
  count(*) FILTER (WHERE q.correct_answer <> 'İPTAL') AS valid,
  count(*) FILTER (WHERE q.correct_answer <> 'İPTAL' AND q.selected_answer = q.correct_answer) AS correct,
  count(*) FILTER (WHERE q.correct_answer <> 'İPTAL' AND q.selected_answer <> q.correct_answer) AS wrong,
  count(*) FILTER (WHERE q.correct_answer <> 'İPTAL' AND q.selected_answer IS NULL) AS blank,
  count(*) FILTER (WHERE q.correct_answer = 'İPTAL') AS cancelled
`;

// Keep unused catalog entries. Hide an ungrouped source label only if every
// question behind it was reviewed to a different topic across the full history.
const visibleTopic = `(
  t.group_id IS NOT NULL
  OR NOT EXISTS (SELECT 1 FROM exam_questions q WHERE q.topic_id = t.id)
  OR EXISTS (SELECT 1 FROM exam_questions q WHERE coalesce(q.reviewed_topic_id, q.topic_id) = t.id)
)`;

function sqliteLimit(examLimit: number | null) {
  if (examLimit !== null && examLimit !== 5 && examLimit !== 10) throw new Error("INVALID_RANGE");
  return examLimit ?? -1;
}

function analysisRows(db: DatabaseSync, examLimit: number | null, scope: YksScope) {
  const { exams: scopedExams, subjectIds } = scopeSql(scope);
  const selectedExams = scopedExams + " ORDER BY exam_date DESC, id DESC LIMIT ?";
  const limit = sqliteLimit(examLimit);
  const exams = db.prepare(`SELECT * FROM (${selectedExams}) ORDER BY exam_date, id`).all(limit);
  const examTotal = db.prepare(`SELECT count(*) AS total FROM (${scopedExams})`).get()!.total;
  const subjects = db.prepare(`
    SELECT id, name, parent_id, display_order FROM subjects
    WHERE id IN (${subjectIds}) ORDER BY display_order, id
  `).all();
  const groups = db.prepare(`
    SELECT g.id, g.subject_id, g.name, g.display_order
    FROM topic_groups g JOIN subjects s ON s.id = g.subject_id
    WHERE s.id IN (${subjectIds}) ORDER BY s.display_order, g.display_order, g.id
  `).all();
  const topics = db.prepare(`
    WITH counts AS (
      SELECT coalesce(q.reviewed_topic_id, q.topic_id) AS effective_topic_id, ${answerCounts},
        json_group_array(DISTINCT q.exam_id ORDER BY q.exam_id)
          FILTER (WHERE q.correct_answer <> 'İPTAL') AS exam_ids
      FROM exam_questions q JOIN (${selectedExams}) e ON e.id = q.exam_id
      GROUP BY effective_topic_id
    )
    SELECT t.id, t.name, t.subject_id, t.group_id, t.needs_review,
      coalesce(c.valid, 0) AS valid, coalesce(c.correct, 0) AS correct,
      coalesce(c.wrong, 0) AS wrong, coalesce(c.blank, 0) AS blank,
      coalesce(c.cancelled, 0) AS cancelled, coalesce(c.exam_ids, '[]') AS exam_ids
    FROM topics t JOIN subjects s ON s.id = t.subject_id
    LEFT JOIN counts c ON c.effective_topic_id = t.id
    WHERE s.id IN (${subjectIds}) AND ${visibleTopic} ORDER BY t.subject_id, t.name
  `).all(limit).map(row => ({ ...row, needs_review: row.needs_review === 1, exam_ids: JSON.parse(row.exam_ids as string) as unknown }));
  return { exam_total: examTotal, exams, subjects, groups, topics };
}

export function readTopicAnalysis(db: DatabaseSync, examLimit: number | null, scope: YksScope = "tyt") {
  return readTransaction(db, () => parseTopicAnalysis(analysisRows(db, examLimit, scope)));
}

export function readTopicBreakdown(db: DatabaseSync, topicId: string | null, examLimit: number | null, scope: YksScope = "tyt") {
  const { exams: scopedExams, subjectIds } = scopeSql(scope);
  const selectedExams = scopedExams + " ORDER BY exam_date DESC, id DESC LIMIT ?";
  if (typeof topicId !== "string" || !isUuid(topicId)) throw new Error("TOPIC_NOT_FOUND");
  const limit = sqliteLimit(examLimit);
  const id = topicId.toLowerCase();
  return readTransaction(db, () => {
    const topic = db.prepare(`
      SELECT t.id, t.name, t.subject_id, t.group_id, t.needs_review, g.name AS group_name
      FROM topics t LEFT JOIN topic_groups g ON g.id = t.group_id
      WHERE t.id = ? AND t.subject_id IN (${subjectIds}) AND ${visibleTopic}
    `).get(id);
    if (!topic) return parseTopicBreakdown({ topic: null, exams: [] });
    const exams = db.prepare(`
      SELECT e.id, e.name, e.exam_date, ${answerCounts},
        json_group_array(json_object(
          'question_number', q.question_number, 'subject_id', q.subject_id,
          'correct_answer', q.correct_answer, 'selected_answer', nullif(trim(q.selected_answer), ''),
          'solution_url', q.solution_url
        ) ORDER BY q.question_number, q.subject_id) AS questions
      FROM (${selectedExams}) e JOIN exam_questions q ON q.exam_id = e.id
      WHERE coalesce(q.reviewed_topic_id, q.topic_id) = ?
      GROUP BY e.id ORDER BY e.exam_date, e.id
    `).all(limit, id).map(row => ({ ...row, questions: JSON.parse(row.questions as string) as unknown }));
    return parseTopicBreakdown({ topic: topic ? { ...topic, needs_review: topic.needs_review === 1 } : null, exams });
  });
}

export function readTopicCatalog(db: DatabaseSync, scope: YksScope = "tyt") {
  const { subjectIds } = scopeSql(scope);
  return readTransaction(db, () => parseTopicCatalog({
    ...analysisRows(db, null, scope),
    aliases: db.prepare(`SELECT id, subject_id, group_id, alias FROM topic_aliases WHERE subject_id IN (${subjectIds}) ORDER BY subject_id, alias`).all(),
  }));
}

function matchesGroupName(db: DatabaseSync, subjectId: string, normalized: string) {
  return db.prepare("SELECT 1 FROM topic_groups WHERE subject_id = ? AND normalized_name = ?").get(subjectId, normalized) !== undefined;
}

function upsertAlias(db: DatabaseSync, subjectId: string, groupId: string, alias: string, normalized: string) {
  return db.prepare(`
    INSERT INTO topic_aliases (subject_id, group_id, alias, normalized_name) VALUES (?, ?, ?, ?)
    ON CONFLICT (subject_id, normalized_name) DO UPDATE SET group_id = excluded.group_id, alias = excluded.alias
    RETURNING id
  `).get(subjectId, groupId, alias, normalized)!.id as string;
}

export function assignTopicGroup(db: DatabaseSync, sessionId: string | null, topicId: string | null, groupId: string | null) {
  return transaction(db, () => {
    assertAdminSession(db, sessionId);
    if (topicId === null) throw new Error("TOPIC_NOT_FOUND");
    const id = topicId.toLowerCase();
    const topic = db.prepare("SELECT subject_id, name, normalized_name FROM topics WHERE id = ?").get(id) as
      { subject_id: string; name: string; normalized_name: string } | undefined;
    if (!topic) throw new Error("TOPIC_NOT_FOUND");
    const deleteAlias = () => db.prepare("DELETE FROM topic_aliases WHERE subject_id = ? AND normalized_name = ?")
      .run(topic.subject_id, topic.normalized_name);
    if (groupId === null) {
      db.prepare("UPDATE topics SET group_id = NULL WHERE id = ?").run(id);
      deleteAlias();
      return { status: "unassigned" as const, topicId: id };
    }
    const destinationId = groupId.toLowerCase();
    const destination = db.prepare("SELECT subject_id FROM topic_groups WHERE id = ?").get(destinationId);
    if (!destination) throw new Error("GROUP_NOT_FOUND");
    if (destination.subject_id !== topic.subject_id) throw new Error("SUBJECT_MISMATCH");
    db.prepare("UPDATE topics SET group_id = ? WHERE id = ?").run(destinationId, id);
    if (matchesGroupName(db, topic.subject_id, topic.normalized_name)) deleteAlias();
    else upsertAlias(db, topic.subject_id, destinationId, topic.name, topic.normalized_name);
    return { status: "assigned" as const, topicId: id, groupId: destinationId };
  });
}

export function persistTopicAlias(db: DatabaseSync, sessionId: string | null, input: {
  aliasId: string | null;
  subjectId: string | null;
  groupId: string | null;
  aliasText: string | null;
}) {
  return transaction(db, () => {
    assertAdminSession(db, sessionId);
    const { aliasId, subjectId, aliasText } = input;
    const alias = aliasText?.replace(/^ +| +$/g, "") ?? "";
    if (!alias || [...alias].length > 300 || /\p{Cc}/u.test(alias)) throw new Error("INVALID_ALIAS");
    if (input.groupId === null) throw new Error("GROUP_NOT_FOUND");
    const groupId = input.groupId.toLowerCase();
    const destination = db.prepare("SELECT subject_id FROM topic_groups WHERE id = ?").get(groupId);
    if (!destination) throw new Error("GROUP_NOT_FOUND");
    if (subjectId === null || destination.subject_id !== subjectId) throw new Error("SUBJECT_MISMATCH");

    const normalized = normalizeTopic(alias);
    if (!normalized) throw new Error("INVALID_ALIAS");
    if (matchesGroupName(db, subjectId, normalized)) throw new Error("ALIAS_MATCHES_GROUP");
    const topic = db.prepare("SELECT id, group_id FROM topics WHERE subject_id = ? AND normalized_name = ?").get(subjectId, normalized);
    if (topic && topic.group_id !== null && topic.group_id !== groupId) throw new Error("ALIAS_TOPIC_CONFLICT");

    const saved = aliasId === null
      ? upsertAlias(db, subjectId, groupId, alias, normalized)
      : db.prepare(`
          UPDATE topic_aliases SET subject_id = ?, group_id = ?, alias = ?, normalized_name = ?
          WHERE id = ? RETURNING id
        `).get(subjectId, groupId, alias, normalized, aliasId.toLowerCase())?.id as string | undefined;
    if (!saved) throw new Error("ALIAS_NOT_FOUND");
    if (topic && topic.group_id === null) db.prepare("UPDATE topics SET group_id = ? WHERE id = ?").run(groupId, topic.id);
    return { status: "saved" as const, aliasId: saved };
  });
}

export function removeTopicAlias(db: DatabaseSync, sessionId: string | null, aliasId: string | null) {
  return transaction(db, () => {
    assertAdminSession(db, sessionId);
    if (aliasId === null) throw new Error("ALIAS_NOT_FOUND");
    const id = aliasId.toLowerCase();
    const deleted = db.prepare("DELETE FROM topic_aliases WHERE id = ?").run(id);
    if (Number(deleted.changes) === 0) throw new Error("ALIAS_NOT_FOUND");
    return { status: "deleted" as const, aliasId: id };
  });
}
