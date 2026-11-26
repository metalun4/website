import assert from "node:assert/strict";
import test from "node:test";
import { openDatabase, transaction } from "../src/lib/db/connection";
import { importAytExam, previewExamImport, writeExamReport } from "../src/lib/db/exam-import";
import { AYT_SUBJECTS, AYT_TRACK_SECTIONS, type AytTrack, type ParsedExam, type ParsedQuestion, type Ranking } from "../src/lib/exam-import/types";
import { listAytExams, readExamDetail, readTytExamDetail } from "../src/lib/db/exams";
import { readTopicAnalysis, readTopicBreakdown, readTopicCatalog } from "../src/lib/db/topic-analysis";
import { readStudyAnalysis, readStudyCatalog } from "../src/lib/db/topic-study";
import { normalizeTopic } from "../src/lib/exam-import/normalize";
import { answerCounts } from "../src/lib/exam-import/validate";

const ranks = (rank: number): Ranking[] => (["general", "institution", "branch", "class"] as const)
  .map(scope => ({ scope, rank, participant_count: 42 }));
const writeAyt = (db: ReturnType<typeof openDatabase>, report: ParsedExam) =>
  transaction(db, () => writeExamReport(db, report, "AYT"));

function report(tracks: AytTrack[], exam_date: string): ParsedExam {
  const questions: ParsedQuestion[] = [];
  const subjects: ParsedExam["subjects"] = [];
  for (const section of new Set(tracks.flatMap(track => [...AYT_TRACK_SECTIONS[track]]))) {
    const sectionQuestions: ParsedQuestion[] = [];
    for (const subject of AYT_SUBJECTS.filter(s => s.parent === section || (s.id === section && s.count !== 0))) {
      const topic_label = subject.id === "ayt_math" ? "Sayı Kümeleri" : subject.id === "ayt_history" ? "İlk ve Orta Çağlarda Türk …" : "Belirsiz konu…";
      const count = subject.count ?? (subject.id === "ayt_math" ? 26 : 14);
      const first = sectionQuestions.length + 1;
      const direct = Array.from({ length: count }, (_, offset): ParsedQuestion => ({
        question_number: first + offset, subject_id: subject.id, topic_label,
        correct_answer: "A", selected_answer: offset % 3 === 0 ? "A" : offset % 3 === 1 ? "B" : null,
        solution_url: null,
      }));
      subjects.push({ subject_id: subject.id, result_scope: "direct", ...answerCounts(direct) });
      sectionQuestions.push(...direct);
    }
    subjects.push({ subject_id: section, result_scope: "aggregate", ...answerCounts(sectionQuestions) });
    questions.push(...sectionQuestions);
  }
  const all = answerCounts(questions);
  return {
    exam: { exam_type: "AYT", name: "AYT fixture", exam_date, institution_name: null, class_label: null, score: null,
      total_questions: all.question_count, total_correct: all.correct_count, total_wrong: all.wrong_count,
      total_blank: all.blank_count, total_net: all.net, average_net: 26.58, report_generated_at: null, source_pdf_path: null },
    ayt_tracks: tracks.map(track => ({ track, score: track === "SAY" ? 204.25 : 296.42, rankings: ranks(track === "SAY" ? 6 : 13) })),
    rankings: [], questions, subjects, warnings: [],
  };
}

test("AYT persistence shares math across tracks and keeps scores, ranks and aliases scoped", t => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const combined = report(["SAY", "EA"], "2026-11-01");
  assert.throws(() => importAytExam(db, combined, "invalid-session"), /ADMIN_REQUIRED/);
  assert.throws(() => writeExamReport(db, combined, "AYT"), /EXAM_IMPORT_TRANSACTION_REQUIRED/);

  const preview = previewExamImport(db, combined);
  assert.equal(preview.status, "new");
  assert.ok(preview.review_labels.some(label => label.subject_id === "ayt_history"));
  assert.ok(!preview.unassigned_labels.some(label => label.subject_id === "ayt_math" || label.subject_id === "ayt_history"));

  const imported = writeAyt(db, combined);
  assert.equal(imported.status, "imported");
  const id = imported.exam_id!;
  const select = (sql: string) => db.prepare(sql).all(id).map(row => ({ ...row }));
  assert.deepEqual(select("SELECT exam_type, total_questions, score, average_net FROM exams WHERE id = ?"), [
    { exam_type: "AYT", total_questions: 120, score: null, average_net: 26.58 },
  ]);
  assert.deepEqual(select("SELECT track, score FROM ayt_exam_tracks WHERE exam_id = ? ORDER BY track"), [
    { track: "EA", score: 296.42 }, { track: "SAY", score: 204.25 },
  ]);
  assert.deepEqual(select("SELECT track, rank FROM ayt_exam_rankings WHERE exam_id = ? AND scope = 'general' ORDER BY track"), [
    { track: "EA", rank: 13 }, { track: "SAY", rank: 6 },
  ]);
  assert.deepEqual(select("SELECT scope FROM exam_rankings WHERE exam_id = ?"), []);
  assert.deepEqual(select("SELECT count(*) AS count FROM exam_questions WHERE exam_id = ? AND subject_id IN ('ayt_math', 'ayt_geometry')"), [{ count: 40 }]);
  assert.deepEqual(select(`
    SELECT DISTINCT g.name FROM exam_questions q JOIN topics t ON q.topic_id = t.id JOIN topic_groups g ON t.group_id = g.id
    WHERE q.exam_id = ? AND q.subject_id = 'ayt_math'
  `), [{ name: "Temel matematik bilgileri ve sayılar" }]);

  combined.ayt_tracks!.reverse();
  assert.equal(writeAyt(db, combined).status, "duplicate");
  combined.ayt_tracks![0].score = 333;
  assert.equal(writeAyt(db, combined).status, "collision");

  for (const [index, track] of (["SAY", "EA"] as const).entries()) {
    const single = writeAyt(db, report([track], `2026-11-0${index + 2}`));
    assert.equal(single.status, "imported");
    assert.equal(db.prepare("SELECT total_questions FROM exams WHERE id = ?").get(single.exam_id)?.total_questions, 80);
    assert.equal(db.prepare("SELECT track FROM ayt_exam_tracks WHERE exam_id = ?").get(single.exam_id)?.track, track);
  }
  db.prepare("DELETE FROM exams WHERE id = ?").run(id);
  assert.deepEqual(select("SELECT track FROM ayt_exam_rankings WHERE exam_id = ?"), []);
  assert.equal(db.prepare("PRAGMA foreign_key_check").get(), undefined);
});

test("AYT track failures roll back the exam, questions and newly resolved topics", t => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TEMP TRIGGER reject_ea_track BEFORE INSERT ON main.ayt_exam_tracks WHEN new.track = 'EA'
    BEGIN SELECT RAISE(ABORT, 'Rejected track'); END;`);
  assert.throws(() => writeAyt(db, report(["SAY", "EA"], "2026-11-04")), /Rejected track/);
  for (const table of ["exams", "exam_questions", "topics", "ayt_exam_tracks", "ayt_exam_rankings"]) {
    assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table}`).get()?.count, 0, table);
  }
});

test("dashboard, drilldown and study queries consistently select the track and share math completion", t => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const both = writeAyt(db, report(["SAY", "EA"], "2026-11-01")).exam_id!;
  const sayOnly = writeAyt(db, report(["SAY"], "2026-11-08")).exam_id!;
  assert.deepEqual(listAytExams(db, "ea").map(e => e.id), [both]);
  assert.deepEqual(listAytExams(db, "say").map(e => e.id), [both, sayOnly]);
  assert.equal(readTytExamDetail(db, both), null);
  assert.equal(readExamDetail(db, sayOnly, "ea"), null);
  const say = readExamDetail(db, both, "say")!, ea = readExamDetail(db, both, "ea")!;
  for (const detail of [ea, say]) {
    assert.equal(detail.total_questions, 80);
    assert.equal(detail.exam_questions.length, 80);
    assert.equal(detail.exam_rankings.length, 4);
    assert.equal(detail.average_net, null);
  }
  assert.equal(ea.score, 296.42);
  assert.equal(say.score, 204.25);
  const eaTopics = readTopicAnalysis(db, null, "ea");
  assert.equal(eaTopics.examTotal, 1);
  const history = eaTopics.topics.find(topic => topic.subjectId === "ayt_history")!;
  assert.equal(readTopicBreakdown(db, history.id, null, "say").topic, null);
  assert.equal(readTopicBreakdown(db, history.id, null, "ea").exams.length, 1);
  const math = eaTopics.topics.find(topic => topic.subjectId === "ayt_math")!.groupId!;
  db.prepare("INSERT INTO topic_group_study (group_id, completed_on) VALUES (?, '2026-10-01')").run(math);
  for (const scope of ["say", "ea"] as const) {
    const catalog = readStudyCatalog(db, scope);
    assert.equal(catalog.groups.length, scope === "say" ? 115 : 116);
    assert.equal(catalog.groups.find(group => group.id === math)?.completedOn, "2026-10-01");
    const result = readStudyAnalysis(db, both, true, scope);
    assert.equal(result.status, "available");
    if (result.status === "available") {
      assert.equal(result.questions?.length, 80);
      assert.equal(result.counts.post_study, 26);
    }
  }
  assert.ok(readStudyCatalog(db).groups.every(group => group.completedOn === null));
});

test("reviewed AYT questions use their individual curriculum topics across both tracks", t => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const printedMath = "Ortak örnek etiketi…";
  const printedGeometry = "Geometri örneği…";
  const source = report(["SAY", "EA"], "2026-11-11");
  const unrelated = report(["SAY", "EA"], "2026-11-12");
  for (const fixture of [source, unrelated]) {
    const geometry = fixture.questions.find(q => q.subject_id === "ayt_geometry" && q.question_number === 28)!;
    geometry.topic_label = printedGeometry;
    geometry.solution_url = "https://example.com/fixture/28";
  }
  for (const q of source.questions.filter(q => q.subject_id === "ayt_math" && [3, 8].includes(q.question_number))) q.topic_label = printedMath;
  const examId = writeAyt(db, source).exam_id!;
  const unrelatedId = writeAyt(db, unrelated).exam_id!;
  assert.ok(previewExamImport(db, source).unassigned_labels.some(q => q.topic_label === printedMath));
  const before = { say: readExamDetail(db, examId, "say")!, ea: readExamDetail(db, examId, "ea")! };
  const unrelatedBefore = readExamDetail(db, unrelatedId, "say");
  const sourceQuestion = db.prepare(`
    SELECT id, exam_id, subject_id, question_number, topic_id, source_topic_label, correct_answer, selected_answer, solution_url
    FROM exam_questions WHERE exam_id = ? AND subject_id = ? AND question_number = ?
  `);
  const originals = [sourceQuestion.get(examId, "ayt_math", 3)!, sourceQuestion.get(examId, "ayt_math", 8)!, sourceQuestion.get(examId, "ayt_geometry", 28)!];
  assert.equal(originals[0].topic_id, originals[1].topic_id, "Both printed math labels start at the same imported topic");
  const catalogBefore = readTopicCatalog(db, "say");

  function createTopic(subject: string, name: string) {
    const group = db.prepare("SELECT id FROM topic_groups WHERE subject_id = ? AND normalized_name = ?").get(subject, normalizeTopic(name));
    assert.ok(group);
    const topic = db.prepare(`
      INSERT INTO topics (subject_id, name, normalized_name, group_id) VALUES (?, ?, ?, ?) RETURNING id
    `).get(subject, name, normalizeTopic(name), group.id);
    return { name, id: topic!.id as string, groupId: group.id as string };
  }
  const destinations = [createTopic("ayt_math", "Fonksiyonlar"), createTopic("ayt_math", "Polinomlar"), createTopic("ayt_math", "Trigonometri")];
  const forbidden = createTopic("ayt_physics", "Vektörler");
  const review = db.prepare("UPDATE exam_questions SET reviewed_topic_id = ? WHERE id = ?");
  assert.throws(() => review.run(forbidden.id, originals[2].id), /REVIEWED_TOPIC_SUBJECT_MISMATCH/);
  review.run(destinations[0].id, originals[0].id);
  assert.ok(previewExamImport(db, source).unassigned_labels.some(q => q.topic_label === printedMath), "The remaining occurrence still needs a group");
  review.run(destinations[1].id, originals[1].id);
  review.run(destinations[2].id, originals[2].id);
  assert.equal(db.prepare("PRAGMA foreign_key_check").get(), undefined);

  const catalog = readTopicCatalog(db, "say");
  assert.deepEqual(catalog.groups, catalogBefore.groups);
  assert.deepEqual(catalog.aliases, catalogBefore.aliases);
  assert.equal(catalog.topics.some(topic => topic.id === originals[0].topic_id), false, "Fully reviewed raw label leaves the admin catalog");
  assert.equal(readTopicBreakdown(db, originals[0].topic_id as string, null, "say").topic, null);
  assert.equal(catalog.topics.find(topic => topic.id === originals[2].topic_id)?.counts.valid, 1, "Unrelated use still appears in the admin catalog");

  db.prepare("INSERT INTO topic_group_study (group_id, completed_on) VALUES (?, '2026-10-01')").run(destinations[2].groupId);
  for (const scope of ["say", "ea"] as const) {
    const detail = readExamDetail(db, examId, scope)!;
    assert.deepEqual({ ...detail, exam_questions: [] }, { ...before[scope], exam_questions: [] }, "Review preserves scores, counts, and rankings");
    assert.equal(detail.exam_questions.length, 80);
    const analysis = readTopicAnalysis(db, null, scope);
    for (const [index, q] of originals.entries()) {
      const { id, name, groupId } = destinations[index];
      const shown = detail.exam_questions.find(question => question.id === q.id)!;
      const original = before[scope].exam_questions.find(question => question.id === q.id)!;
      const reviewedSubject = q.subject_id === "ayt_geometry" ? { subject_id: "ayt_math" } : {};
      assert.deepEqual(shown, { ...original, topic: { name, needs_review: false, ...reviewedSubject } });
      assert.deepEqual(sourceQuestion.get(examId, q.subject_id, q.question_number), q);
      assert.equal(analysis.topics.find(topic => topic.id === id)?.counts.valid, 1);
      const breakdown = readTopicBreakdown(db, id, null, scope);
      assert.equal(breakdown.topic?.groupId, groupId);
      assert.deepEqual(breakdown.exams[0]?.questions.map(question => [question.subjectId, question.questionNumber, question.solutionUrl]), [[q.subject_id, q.question_number, q.solution_url]]);
    }
    const study = readStudyAnalysis(db, examId, true, scope);
    assert.equal(study.status, "available");
    assert.equal(study.questions?.length, 80);
    assert.deepEqual(study.questions?.find(q => q.id === originals[2].id), {
      id: originals[2].id, bucket: "post_study", groupId: destinations[2].groupId, groupName: destinations[2].name, completedOn: "2026-10-01",
    });
  }
  assert.deepEqual(readExamDetail(db, unrelatedId, "say"), unrelatedBefore);
  assert.ok(previewExamImport(db, unrelated).unassigned_labels.some(q => q.topic_label === printedGeometry));
  const duplicate = previewExamImport(db, source);
  assert.equal(duplicate.status, "duplicate");
  assert.ok(![...duplicate.review_labels, ...duplicate.unassigned_labels].some(q => [printedMath, printedGeometry].includes(q.topic_label)));
  const replay = writeAyt(db, source);
  assert.equal(replay.status, "duplicate");
  assert.equal(replay.exam_id, examId);
  assert.ok(![...replay.review_topics, ...replay.unassigned_topics!].some(topic => [printedMath, printedGeometry].includes(topic.name)));
  assert.equal(db.prepare("SELECT count(*) AS count FROM exams").get()?.count, 2);
});
