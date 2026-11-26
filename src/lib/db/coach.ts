import type { DatabaseSync } from "node:sqlite";
import { isUuid } from "../topic-stats";
import { assertAdminSession } from "./admin-session";
import { readTransaction, transaction } from "./connection";

export type ExamAnnotationInput = { note: string | null; exclude: boolean };

const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/**
 * Saves the coach note and trend exclusion for one TYT exam. An annotation with neither a note nor an
 * exclusion is removed rather than stored. Writes only inside a transaction after the admin check.
 */
export function saveExamAnnotation(db: DatabaseSync, sessionId: string, examId: string, { note, exclude }: ExamAnnotationInput) {
  transaction(db, () => {
    assertAdminSession(db, sessionId);
    const id = isUuid(examId) ? examId.toLowerCase() : null;
    const exam = id === null ? undefined : db.prepare("SELECT 1 FROM exams WHERE id = ? AND exam_type = 'TYT'").get(id);
    if (!exam || id === null) throw new Error("EXAM_NOT_FOUND");
    if (note === null && !exclude) {
      db.prepare("DELETE FROM exam_annotations WHERE exam_id = ?").run(id);
      return;
    }
    db.prepare(`
      INSERT INTO exam_annotations (exam_id, note, exclude_from_trend, updated_at) VALUES (?, ?, ?, ${now})
      ON CONFLICT (exam_id) DO UPDATE SET note = excluded.note,
        exclude_from_trend = excluded.exclude_from_trend, updated_at = excluded.updated_at
    `).run(id, note, exclude ? 1 : 0);
  });
}

/** Stores the single TYT target total net, or removes it when `value` is null. */
export function saveTargetNet(db: DatabaseSync, sessionId: string, value: number | null) {
  transaction(db, () => {
    assertAdminSession(db, sessionId);
    if (value === null) {
      db.prepare("DELETE FROM tyt_goals WHERE id = 1").run();
      return;
    }
    db.prepare(`
      INSERT INTO tyt_goals (id, target_net, updated_at) VALUES (1, ?, ${now})
      ON CONFLICT (id) DO UPDATE SET target_net = excluded.target_net, updated_at = excluded.updated_at
    `).run(value);
  });
}

export function readTargetNet(db: DatabaseSync): number | null {
  return readTransaction(db, () => {
    const row = db.prepare("SELECT target_net FROM tyt_goals WHERE id = 1").get() as { target_net: number } | undefined;
    return row?.target_net ?? null;
  });
}
