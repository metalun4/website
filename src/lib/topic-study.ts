import "server-only";
import type { YksScope } from "./yks-scope";
import { cache } from "react";
import { getDatabase } from "./db/connection";
import { readStudyAnalysis, readStudyCatalog } from "./db/topic-study";
import { requireSession } from "./session";
import { isUuid } from "./topic-stats";

export const loadStudyCatalog = cache(async (scope: YksScope = "tyt") => {
  await requireSession();
  return readStudyCatalog(getDatabase(), scope);
});

export const loadStudyAnalysis = cache(async (examId: string, includeQuestions: boolean, scope: YksScope = "tyt") => {
  await requireSession();
  if (!isUuid(examId) || typeof includeQuestions !== "boolean") throw new Error("Deneme analizi isteği doğrulanamadı.");
  const analysis = readStudyAnalysis(getDatabase(), examId, includeQuestions, scope);
  if (analysis.examId.toLowerCase() !== examId.toLowerCase()) throw new Error("Deneme analizi eşleşmedi.");
  return analysis;
});
