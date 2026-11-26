import "server-only";
import type { YksScope } from "./yks-scope";
import { cache } from "react";
import { getDatabase } from "./db/connection";
import { readTopicAnalysis, readTopicBreakdown, readTopicCatalog } from "./db/topic-analysis";
import { requireAdmin, requireSession } from "./session";
import { examLimitForRange, type TopicRange } from "./topic-stats";

export const loadTopicAnalysis = cache(async (range: TopicRange, scope: YksScope = "tyt") => {
  await requireSession();
  return readTopicAnalysis(getDatabase(), examLimitForRange(range), scope);
});

export const loadTopicBreakdown = cache(async (topicId: string, range: TopicRange, scope: YksScope = "tyt") => {
  await requireSession();
  return readTopicBreakdown(getDatabase(), topicId, examLimitForRange(range), scope);
});

export async function loadTopicCatalog(scope: YksScope = "tyt") {
  await requireAdmin();
  return readTopicCatalog(getDatabase(), scope);
}
