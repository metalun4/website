import { scopeHref, type YksScope } from "./yks-scope";
// Learning statistics exclude cancelled questions. Official exam totals still
// credit those cancellations; that credit is not recomputed here.
export const MIN_VALID_QUESTIONS = 3;
export const MIN_EXAMS = 2;
export const STRONG_RATE = 0.8;
export const MISS_RATE = 0.35;

export type OutcomeCounts = {
  valid: number;
  correct: number;
  wrong: number;
  blank: number;
  cancelled: number;
  exams: number;
};

export type TopicMetrics = OutcomeCounts & {
  attempted: number;
  // Correct answers divided by valid questions. Blanks count against it.
  success: number | null;
  // Attempted answers divided by valid questions.
  attempt: number | null;
  // Correct answers divided by attempted questions. Blank-only topics stay null.
  accuracy: number | null;
  // correct - wrong / 4. Null when there is no valid question.
  net: number | null;
};

export type PerformanceReading = "empty" | "insufficient" | "strong" | "wrong" | "blank" | "mixed";

export const readingLabels: Record<PerformanceReading, string> = {
  empty: "Soru yok",
  insufficient: "Yeterli gözlem yok",
  strong: "Güçlü performans",
  wrong: "Yanlışlar öne çıkıyor",
  blank: "Boşlar öne çıkıyor",
  mixed: "Karışık sonuç",
};

const emptyCounts: OutcomeCounts = { valid: 0, correct: 0, wrong: 0, blank: 0, cancelled: 0, exams: 0 };

function rate(part: number, whole: number) {
  return whole === 0 ? null : part / whole;
}

export function topicMetrics(counts: OutcomeCounts): TopicMetrics {
  const attempted = counts.correct + counts.wrong;
  const valid = counts.valid;
  return {
    ...counts,
    attempted,
    success: rate(counts.correct, valid),
    attempt: rate(attempted, valid),
    accuracy: rate(counts.correct, attempted),
    net: valid === 0 ? null : counts.correct - counts.wrong / 4,
  };
}

function hasEnoughObservations(metrics: Pick<TopicMetrics, "valid" | "exams">) {
  return metrics.valid >= MIN_VALID_QUESTIONS && metrics.exams >= MIN_EXAMS;
}

export function readPerformance(metrics: Pick<TopicMetrics, "valid" | "correct" | "wrong" | "blank" | "exams" | "success" | "accuracy">): PerformanceReading {
  if (metrics.valid === 0) return "empty";
  if (!hasEnoughObservations(metrics)) return "insufficient";
  if ((metrics.success ?? 0) >= STRONG_RATE && (metrics.accuracy ?? 0) >= STRONG_RATE) return "strong";
  const wrongShare = metrics.wrong / metrics.valid;
  const blankShare = metrics.blank / metrics.valid;
  if (wrongShare >= MISS_RATE && metrics.wrong >= metrics.blank) return "wrong";
  if (blankShare >= MISS_RATE && metrics.blank > metrics.wrong) return "blank";
  return "mixed";
}

export type CountedTopic = {
  id: string;
  name: string;
  subjectId: string;
  groupId: string | null;
  needsReview: boolean;
  examIds: string[];
  counts: Omit<OutcomeCounts, "exams">;
};

export function metricsOf(topic: CountedTopic): TopicMetrics {
  return topicMetrics({ ...topic.counts, exams: topic.examIds.length });
}

export function combineTopics(topics: readonly CountedTopic[]): TopicMetrics {
  const exams = new Set<string>();
  const counts = { ...emptyCounts };
  for (const topic of topics) {
    counts.valid += topic.counts.valid;
    counts.correct += topic.counts.correct;
    counts.wrong += topic.counts.wrong;
    counts.blank += topic.counts.blank;
    counts.cancelled += topic.counts.cancelled;
    for (const id of topic.examIds) exams.add(id);
  }
  counts.exams = exams.size;
  return topicMetrics(counts);
}

export type TopicSort = "performance" | "questions" | "name" | "impact";
export type TopicRange = "5" | "10" | "all";

export function topicRange(value: string): TopicRange {
  return value === "5" || value === "10" ? value : "all";
}

export function examLimitForRange(range: TopicRange): number | null {
  return range === "all" ? null : Number(range);
}

export function topicSort(value: string): TopicSort {
  return value === "questions" || value === "name" || value === "impact" ? value : "performance";
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

const collator = new Intl.Collator("tr");

function observationOrder(metrics: TopicMetrics) {
  if (hasEnoughObservations(metrics)) return 0;
  return metrics.valid > 0 ? 1 : 2;
}

/** Net points lost to blanks and wrong answers: valid - net, which is blank + 1.25 x wrong. Null when net is null. */
export function lostNetOf(metrics: TopicMetrics): number | null {
  return metrics.net === null ? null : metrics.valid - metrics.net;
}

export function compareTopics(sort: TopicSort, left: { name: string; metrics: TopicMetrics }, right: { name: string; metrics: TopicMetrics }) {
  if (sort === "name") return collator.compare(left.name, right.name) || left.name.localeCompare(right.name);
  if (sort === "questions") {
    return right.metrics.valid - left.metrics.valid || right.metrics.cancelled - left.metrics.cancelled || collator.compare(left.name, right.name);
  }
  if (sort === "impact") {
    return observationOrder(left.metrics) - observationOrder(right.metrics)
      || (lostNetOf(right.metrics) ?? -1) - (lostNetOf(left.metrics) ?? -1)
      || right.metrics.valid - left.metrics.valid
      || collator.compare(left.name, right.name);
  }
  return observationOrder(left.metrics) - observationOrder(right.metrics)
    || (left.metrics.success ?? 0) - (right.metrics.success ?? 0)
    || right.metrics.valid - left.metrics.valid
    || collator.compare(left.name, right.name);
}

// Accept legacy single IDs, comma-separated IDs, and repeated URL parameters.
export function topicGroupIds(value: string | string[] | undefined) {
  return [...new Set((Array.isArray(value) ? value : [value ?? ""]).flatMap(item => item.split(",")).filter(isUuid))];
}

export type TopicQueryParams = { scope?: YksScope; range?: string; subject?: string; q?: string; sort?: string; topic?: string; group?: string; view?: string; questions?: "missed" };

export function topicQuery(params: TopicQueryParams) {
  const search = new URLSearchParams();
  if (params.scope && params.scope !== "tyt") search.set("track", params.scope);
  if (params.range && params.range !== "all") search.set("range", params.range);
  if (params.subject) search.set("subject", params.subject);
  if (params.q) search.set("q", params.q);
  if (params.sort && params.sort !== "performance") search.set("sort", params.sort);
  if (params.topic) search.set("topic", params.topic);
  if (params.group) search.set("group", params.group);
  if (params.view === "detail") search.set("view", "detail");
  if (params.topic && params.questions === "missed") search.set("questions", "missed");
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function questionHref(examId: string, subjectId: string, questionNumber: number, scope: YksScope = "tyt") {
  return `${scopeHref(scope, examId, new URLSearchParams({subject: subjectId}))}#soru-${subjectId}-${questionNumber}`;
}

export function topicsHref(params: TopicQueryParams) {
  return `/yks27/${!params.scope || params.scope === "tyt" ? "tyt" : "ayt"}/topics${topicQuery(params)}`;
}
