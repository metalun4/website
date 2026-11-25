import "server-only";
import { cache } from "react";
import { getDatabase } from "./db/connection";
import { readTopicAnalysis, readTopicBreakdown, readTopicCatalog } from "./db/topic-analysis";
import { requireAdmin, requireSession } from "./session";
import { examLimitForRange, type TopicRange } from "./topic-stats";

export const loadTopicAnalysis = cache(async (range: TopicRange) => {
  await requireSession();
  return readTopicAnalysis(getDatabase(), examLimitForRange(range));
});

export const loadTopicBreakdown = cache(async (topicId: string, range: TopicRange) => {
  await requireSession();
  return readTopicBreakdown(getDatabase(), topicId, examLimitForRange(range));
});

export async function loadTopicCatalog() {
  await requireAdmin();
  return readTopicCatalog(getDatabase());
}
