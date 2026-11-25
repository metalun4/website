import "server-only";
import { getDatabase } from "./db/connection";
import { listTytExams, readTytExamDetail } from "./db/exams";
import { requireSession } from "./session";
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
