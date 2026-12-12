import "server-only";
import { getDatabase } from "./db/connection";
import { readTargetNet } from "./db/coach";
import type { AytScope } from "./yks-scope";
import { listAytExams, readExamDetail, listTytExams, readTytExamDetail } from "./db/exams";
import { requireAdmin, requireSession } from "./session";
import { isExamId } from "./exam-detail";

export type { StoredExam } from "./db/exams";

export async function getTytExamDetail(examId: string) {
  await requireSession();
  return isExamId(examId) ? readTytExamDetail(getDatabase(), examId) : null;
}

export async function getExams() {
  await requireSession();
  return listTytExams(getDatabase());
}

export async function getTargetNet(track?: "SAY" | "EA") {
  await requireSession();
  return readTargetNet(getDatabase(), track);
}

export async function getAytExams(scope: AytScope) {
  await requireSession();
  return listAytExams(getDatabase(), scope);
}

export async function getAytExamDetail(examId: string, scope: AytScope) {
  await requireSession();
  return readExamDetail(getDatabase(), examId, scope);
}

export async function getExamRecords() {
  await requireAdmin();
  return getDatabase().prepare("SELECT id, name, exam_date AS date, exam_type FROM exams ORDER BY exam_date DESC, id DESC").all() as {
    id: string; name: string; date: string; exam_type: "TYT" | "AYT";
  }[];
}
