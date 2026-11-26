import "server-only";
import { assertAdminSession } from "../db/admin-session";
import { getDatabase, readTransaction } from "../db/connection";
import { importAytExam, importTytExam, previewExamImport } from "../db/exam-import";
import type { ParsedExam } from "./types";

export const reportPayload = (r: ParsedExam) => ({
  exam: r.exam, subjects: r.subjects, rankings: r.rankings, questions: r.questions,
  ...(r.exam.exam_type === "AYT" ? { ayt_tracks: r.ayt_tracks } : {}),
});
export function previewImport(r: ParsedExam, sessionId: string) {
  const db = getDatabase();
  return readTransaction(db, () => {
    assertAdminSession(db, sessionId);
    return previewExamImport(db, r);
  });
}
export function persistImport(r: ParsedExam, sessionId: string) {
  const db = getDatabase();
  return r.exam.exam_type === "AYT" ? importAytExam(db, r, sessionId) : importTytExam(db, r, sessionId);
}
