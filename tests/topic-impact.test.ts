import assert from "node:assert/strict";
import { test } from "node:test";
import { compareTopics, lostNetOf, topicMetrics, topicQuery, topicSort, type CountedTopic } from "../src/lib/topic-stats";
import { buildTopicView, type TopicAnalysis } from "../src/lib/topic-view";

const counts = (valid: number, correct: number, wrong: number, blank: number, exams: number) =>
  topicMetrics({ valid, correct, wrong, blank, cancelled: 0, exams });
const row = (name: string, metrics: ReturnType<typeof counts>) => ({ name, metrics });

test("topicSort accepts impact and topicQuery keeps it in the URL", () => {
  assert.equal(topicSort("impact"), "impact");
  assert.equal(topicSort("bogus"), "performance");
  assert.equal(topicQuery({ sort: "impact" }), "?sort=impact");
  assert.ok(topicQuery({ sort: "impact", topic: "abc", questions: "missed" }).includes("sort=impact"));
});

test("lostNetOf is valid minus net, and null without net", () => {
  // 5 correct and 5 wrong out of 10: blank 0 + 1.25 x 5 = 6.25 lost.
  assert.equal(lostNetOf(counts(10, 5, 5, 0, 2)), 6.25);
  assert.equal(lostNetOf(counts(0, 0, 0, 0, 0)), null);
});

test("impact sort puts eligible topics first, then lost net, then valid questions, then name", () => {
  const sparse = row("Çok kayıp", counts(10, 0, 10, 0, 1));
  const lossy = row("Ondalık", counts(10, 5, 5, 0, 2));
  const milder = row("Kesir", counts(10, 8, 2, 0, 2));
  assert.deepEqual([milder, sparse, lossy].sort((a, b) => compareTopics("impact", a, b)).map(item => item.name), ["Ondalık", "Kesir", "Çok kayıp"]);

  const bigger = row("Üçgen", counts(12, 8, 0, 4, 2));
  const smaller = row("Kesir", counts(8, 4, 0, 4, 2));
  const sameLossSameValid = row("Asal", counts(8, 4, 0, 4, 2));
  assert.deepEqual([smaller, bigger].sort((a, b) => compareTopics("impact", a, b)).map(item => item.name), ["Üçgen", "Kesir"]);
  assert.deepEqual([smaller, sameLossSameValid].sort((a, b) => compareTopics("impact", a, b)).map(item => item.name), ["Asal", "Kesir"]);
});

function topic(id: string, name: string, examIds: string[], values: { valid: number; correct: number; wrong: number; blank: number }): CountedTopic {
  return { id, name, subjectId: "tyt_math", groupId: null, needsReview: false, examIds, counts: { ...values, cancelled: 0 } };
}

test("buildTopicView priority and impactTop follow lost net and skip topics with no loss", () => {
  const analysis: TopicAnalysis = {
    examTotal: 2,
    exams: [],
    subjects: [{ id: "tyt_math", name: "Matematik", parentId: null, displayOrder: 1 }],
    groups: [],
    topics: [
      topic("lossy", "Ondalık", ["e1", "e2"], { valid: 10, correct: 5, wrong: 5, blank: 0 }),
      topic("mild", "Kesir", ["e1", "e2"], { valid: 10, correct: 8, wrong: 2, blank: 0 }),
      topic("single", "Tek deneme", ["e1"], { valid: 6, correct: 0, wrong: 6, blank: 0 }),
      topic("clean", "Temiz", ["e1", "e2"], { valid: 6, correct: 6, wrong: 0, blank: 0 }),
      topic("blanks", "Boşluk", ["e1", "e2"], { valid: 4, correct: 0, wrong: 2, blank: 2 }),
    ],
  };
  const view = buildTopicView(analysis, { subjectId: "", query: "", sort: "impact" });
  assert.equal(view.hasEnoughObservations, true);
  assert.equal(view.priority?.id, "lossy");
  assert.deepEqual(view.impactTop.map(item => item.id), ["lossy", "blanks", "mild"]);
  assert.equal(view.impactTop.length, 3);
});
