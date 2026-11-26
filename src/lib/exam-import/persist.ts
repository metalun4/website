import "server-only";
import { assertAdminSession } from "../db/admin-session";
import { getDatabase, readTransaction } from "../db/connection";
import { importTytExam, previewTytImport } from "../db/exam-import";
import type { ParsedExam } from "./types";

export const reportPayload = (r: ParsedExam) => ({ exam: r.exam, subjects: r.subjects, rankings: r.rankings, questions: r.questions, estimates: r.estimates ?? [] });
export function previewImport(r: ParsedExam, sessionId: string) {
  const db = getDatabase();
  return readTransaction(db, () => {
    assertAdminSession(db, sessionId);
    return previewTytImport(db, r);
  });
}
export function persistImport(r: ParsedExam, sessionId: string) {
  return importTytExam(getDatabase(), r, sessionId);
}
