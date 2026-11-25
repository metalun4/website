import "server-only";
import { cache } from "react";
import { getDatabase } from "./db/connection";
import { readStudyAnalysis, readStudyCatalog } from "./db/topic-study";
import { requireSession } from "./session";
import { isUuid } from "./topic-stats";

export const loadStudyCatalog = cache(async () => {
  await requireSession("/yks27/tyt/study");
  return readStudyCatalog(getDatabase());
});

export const loadStudyAnalysis = cache(async (examId: string, includeQuestions: boolean) => {
  await requireSession();
  if (!isUuid(examId) || typeof includeQuestions !== "boolean") throw new Error("Deneme analizi isteği doğrulanamadı.");
  const analysis = readStudyAnalysis(getDatabase(), examId, includeQuestions);
  if (analysis.examId.toLowerCase() !== examId.toLowerCase()) throw new Error("Deneme analizi eşleşmedi.");
  return analysis;
});
