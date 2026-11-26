import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { aytBreakdowns } from "@/app/yks27/ayt/data";
import { AdvancedAnalytics } from "@/app/yks27/tyt/analytics";
import { answerDistribution, heatmapRows, lostNet } from "@/app/yks27/tyt/coach-model";
import { calculateExam } from "@/app/yks27/tyt/data";
import { readTargetNet, saveExamAnnotation, saveTargetNet } from "@/lib/db/coach";
import { scopeHref } from "@/lib/yks-scope";
import { setupTopicDatabase } from "./topic-db-fixtures";

test("AYT coaching uses 80 track questions and the actual size of the mathematics part", () => {
  const breakdown = aytBreakdowns.say;
  const exam = calculateExam({
    name: "Deneme", date: "2026-11-24", rank: 20, participants: 100, average_net: null,
    subjects: [{ correct: 32, incorrect: 4, average: 20 }, { correct: 24, incorrect: 8, average: 14 }],
    parts: [{ id: "ayt_math", questions: 32, correct: 28, incorrect: 4, average: null }],
  }, breakdown);
  assert.equal(exam.net, 53);
  assert.equal(exam.empty, 12);
  assert.equal(exam.parts[0]?.questions, 32);
  const chartExam = { id: "example", ...exam };
  assert.equal(heatmapRows([chartExam], [chartExam], breakdown.parts)[0]?.cells[0]?.ratio, 27 / 32);
  assert.equal(lostNet([chartExam], undefined, breakdown.parts).find(row => row.id === "ayt_math")?.lost, 5);
  assert.equal(answerDistribution([chartExam], "overall", breakdown)[0]?.questions, 80);
  assert.equal(answerDistribution([chartExam], "section-ayt_math", breakdown)[0]?.questions, 40);
  assert.equal(answerDistribution([chartExam], "ayt_math", breakdown)[0]?.questions, 32);
  assert.equal(answerDistribution([chartExam], "ayt_math", breakdown)[0]?.attempt, 1);
  assert.ok(!breakdown.parts.some(part => part.id === "ayt_literature"));
  assert.ok(!aytBreakdowns.ea.parts.some(part => part.id === "ayt_physics"));
});

test("AYT analytics retains exam track URLs and omits the unavailable total-cohort index", () => {
  const id = "00e1d22a-b347-4a05-8873-e4ca11b85ee3";
  const point = { relative: 2, index: 112, accuracy: 80, dps: 70 };
  const html = renderToStaticMarkup(createElement(AdvancedAnalytics, {
    exams: [{
      id, name: "Örnek AYT", date: "2026-11-24", href: scopeHref("ea", id), net: 53,
      trend: null, outperformed: 80, index: null, accuracy: 80, dps: 70, subjects: [point, point],
    }],
    showOverallIndex: false,
    subjects: aytBreakdowns.ea.subjects,
  }));
  assert.ok(html.includes(`/yks27/ayt/${id}?track=ea`));
  assert.doesNotMatch(html, /\/yks27\/tyt\//);
  const overall = html.slice(html.indexOf("Genel performans"), html.indexOf("Ders performansı"));
  assert.doesNotMatch(overall, /Performans endeksi/);
  assert.match(html, /Edebiyat-Sosyal Bilimler-1/);
});

test("coach targets are independent and annotations must match the exam type", t => {
  const { db, adminSessionId } = setupTopicDatabase(t);
  const exam = db.prepare(`
    INSERT INTO exams(exam_type, name, exam_date, total_questions, total_correct, total_wrong, total_blank, total_net)
    VALUES (?, 'Example', '2026-11-24', 1, 1, 0, 0, 1) RETURNING id
  `);
  const tyt = exam.get("TYT")!.id as string;
  const ayt = exam.get("AYT")!.id as string;
  const annotation = { note: "Süre yetmedi", exclude: true };
  assert.throws(() => saveExamAnnotation(db, adminSessionId, ayt, annotation), /EXAM_NOT_FOUND/);
  assert.throws(() => saveExamAnnotation(db, adminSessionId, tyt, annotation, "AYT"), /EXAM_NOT_FOUND/);
  assert.throws(() => saveExamAnnotation(db, "viewer", ayt, annotation, "AYT"), /ADMIN_REQUIRED/);
  saveExamAnnotation(db, adminSessionId, ayt, annotation, "AYT");
  assert.equal(db.prepare("SELECT note FROM exam_annotations WHERE exam_id = ?").get(ayt)?.note, annotation.note);

  assert.throws(() => saveTargetNet(db, "viewer", 75, "EA"), /ADMIN_REQUIRED/);
  saveTargetNet(db, adminSessionId, 100);
  saveTargetNet(db, adminSessionId, 75, "SAY");
  saveTargetNet(db, adminSessionId, 63.25, "EA");
  assert.throws(() => saveTargetNet(db, adminSessionId, 80.25, "EA"), /CHECK constraint failed/);
  assert.equal(readTargetNet(db, "EA"), 63.25);
  saveTargetNet(db, adminSessionId, null, "EA");
  assert.equal(readTargetNet(db, "EA"), null);
  assert.equal(readTargetNet(db, "SAY"), 75);
  assert.equal(readTargetNet(db), 100);
});
