import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { Worker } from "node:worker_threads";
import { openDatabase, openReadOnlyDatabase } from "../src/lib/db/connection";
import { importTytExam, previewTytImport } from "../src/lib/db/exam-import";
import { listTytExams, readTytExamDetail } from "../src/lib/db/exams";
import { readTargetNet, saveExamAnnotation, saveTargetNet } from "../src/lib/db/coach";
import { normalizeTopic } from "../src/lib/exam-import/normalize";
import { createAdminFixture, fixtureAdminId } from "./auth-fixtures";
import { fixtureReport, goldens } from "./fixtures";

function designateAdmin(t: TestContext) {
  const previous = process.env.ADMIN_USER_ID;
  process.env.ADMIN_USER_ID = fixtureAdminId;
  t.after(() => {
    if (previous === undefined) delete process.env.ADMIN_USER_ID;
    else process.env.ADMIN_USER_ID = previous;
  });
}

function rowCount(db: DatabaseSync, table: string) {
  return db.prepare(`SELECT count(*) AS count FROM ${table}`).get()!.count;
}

function reportFromGolden() {
  const { exam, questions, subjects, rankings, estimates } = goldens[0];
  return structuredClone({ exam, questions, subjects, rankings, estimates, warnings: [] });
}

const questionOrder = (a: { subject_id: string; question_number: number }, b: { subject_id: string; question_number: number }) =>
  a.subject_id.localeCompare(b.subject_id) || a.question_number - b.question_number;

test("six PDF imports preserve exam, question, subject and ranking values and reject invalid writes atomically", async t => {
  designateAdmin(t);
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const admin = createAdminFixture(db);
  const first = await fixtureReport();
  const expired = createAdminFixture(db, { expiresAt: "2024-01-01T00:00:00.000Z" });
  const otherIdentity = createAdminFixture(db, { userId: "22222222-2222-4222-8222-222222222222" });
  for (const invalidSession of ["not-admin", expired, otherIdentity]) {
    assert.throws(() => importTytExam(db, first, invalidSession), /ADMIN_REQUIRED/);
  }

  for (const g of goldens) {
    const parsed = await fixtureReport(g.file);
    const result = importTytExam(db, parsed, admin);
    assert.equal(result.status, "imported");
    assert.ok(result.review_topics.length > 0);
    const id = result.exam_id!;
    assert.deepEqual({ ...db.prepare(`
      SELECT exam_type, name, exam_date, institution_name, class_label, score, total_questions, total_correct,
             total_wrong, total_blank, total_net, average_net, report_generated_at, source_pdf_path FROM exams WHERE id = ?
    `).get(id) }, g.exam);
    assert.deepEqual(db.prepare(`
      SELECT subject_id, result_scope, question_count, correct_count, wrong_count, blank_count, net, average_net
      FROM exam_subject_results WHERE exam_id = ? ORDER BY subject_id, result_scope
    `).all(id).map(r => ({ ...r })), [...g.subjects].sort((a, b) => a.subject_id.localeCompare(b.subject_id) || a.result_scope.localeCompare(b.result_scope)));
    assert.deepEqual(db.prepare(`
      SELECT scope, rank, participant_count FROM exam_rankings WHERE exam_id = ? ORDER BY scope
    `).all(id).map(r => ({ ...r })), [...g.rankings].sort((a, b) => a.scope.localeCompare(b.scope)));
    assert.deepEqual(db.prepare(`
      SELECT subject_id, question_number, correct_answer, selected_answer, solution_url, source_topic_label AS topic_label
      FROM exam_questions WHERE exam_id = ? ORDER BY subject_id, question_number
    `).all(id).map(q => ({ ...q })), [...g.questions].sort(questionOrder));
  }
  assert.equal(rowCount(db, "exams"), 6);
  assert.equal(rowCount(db, "exam_questions"), 720);
  assert.equal(rowCount(db, "exam_subject_results"), 78);
  assert.equal(rowCount(db, "exam_rankings"), 24);
  assert.equal(rowCount(db, "exam_rank_estimates"), 18);

  const cancelled = await fixtureReport("5ade3e51cd986a20854fff3770ec091034061db5.pdf");
  const cancelledId = importTytExam(db, cancelled, admin).exam_id!;
  const detail = readTytExamDetail(db, cancelledId.toUpperCase())!;
  assert.equal(detail.exam_questions.length, 120);
  assert.equal(detail.exam_subject_results.length, 13);
  assert.equal(detail.exam_rankings.length, 4);
  const cancelledRows = detail.exam_questions.filter(q => q.correct_answer === "İPTAL");
  assert.deepEqual(cancelledRows.map(q => [q.question_number, q.selected_answer]), [[17, null], [25, null]]);
  assert.equal(importTytExam(db, cancelled, admin).status, "duplicate");
  db.prepare("DELETE FROM exams WHERE id = ?").run(cancelledId);
  assert.equal(rowCount(db, "exam_questions"), 720);
  assert.equal(rowCount(db, "exam_subject_results"), 78);
  assert.equal(rowCount(db, "exam_rankings"), 24);
  assert.equal(rowCount(db, "exam_rank_estimates"), 18, "Deleting the cancelled exam cascades its estimates only");

  const topicsBefore = rowCount(db, "topics");
  assert.equal(importTytExam(db, first, admin).status, "duplicate");
  assert.equal(rowCount(db, "topics"), topicsBefore);
  const collision = structuredClone(first);
  collision.exam.score!++;
  assert.equal(importTytExam(db, collision, admin).status, "collision");
  const separate = structuredClone(first);
  separate.exam.name = "Different same-day exam";
  separate.questions[0].topic_label = "Distinct printed topic";
  db.exec(`CREATE TEMP TRIGGER reject_topic_rewrite BEFORE UPDATE ON main.topics
    BEGIN SELECT RAISE(ABORT, 'UNEXPECTED_TOPIC_UPDATE'); END;`);
  assert.equal(importTytExam(db, separate, admin).status, "imported");
  const chronological = listTytExams(db).map(exam => [exam.date, exam.id].join(":"));
  assert.deepEqual(chronological, [...chronological].sort());
  const summary = listTytExams(db).find(exam => exam.name === separate.exam.name)!;
  const general = separate.rankings.find(ranking => ranking.scope === "general")!;
  assert.equal(summary.rank, general.rank);
  assert.equal(summary.participants, general.participant_count);
  const math = separate.subjects.find(r => r.subject_id === "tyt_math" && r.result_scope === "aggregate")!;
  assert.deepEqual(summary.subjects[2], { correct: math.correct_count, incorrect: math.wrong_count, average: math.average_net });

  const bad = structuredClone(first);
  bad.exam.exam_date = "2026-11-01";
  bad.questions[119].topic_label = "Rollback sentinel topic";
  bad.rankings[3].participant_count = 0;
  const beforeFailure = rowCount(db, "topics");
  assert.throws(() => importTytExam(db, bad, admin), /CHECK constraint failed/);
  assert.equal(rowCount(db, "topics"), beforeFailure);
  assert.equal(db.prepare("SELECT id FROM exams WHERE exam_date = ?").get(bad.exam.exam_date), undefined);
  const mismatch = structuredClone(first);
  mismatch.exam.exam_date = "2026-11-02";
  mismatch.subjects[0].correct_count--;
  mismatch.subjects[0].blank_count++;
  mismatch.subjects[0].net--;
  assert.throws(() => importTytExam(db, mismatch, admin), /SUBJECT_RESULT_MISMATCH/);
  assert.equal(db.prepare("SELECT id FROM exams WHERE exam_date = ?").get(mismatch.exam.exam_date), undefined);
  const incomplete = structuredClone(first);
  incomplete.questions.pop();
  assert.throws(() => importTytExam(db, incomplete, admin), /INCOMPLETE_REPORT/);
  const yearZero = structuredClone(first);
  yearZero.exam.exam_date = "0000-09-04";
  assert.throws(() => importTytExam(db, yearZero, admin), /CHECK/);

  const cross = db.prepare("SELECT id, exam_id, topic_id FROM exam_questions WHERE subject_id = 'tyt_turkish' LIMIT 1").get()!;
  assert.throws(() => db.prepare(`INSERT INTO exam_questions (exam_id, question_number, subject_id, topic_id, correct_answer)
    VALUES (?, 99, 'tyt_math', ?, 'A')`).run(cross.exam_id, cross.topic_id), /FOREIGN KEY/);
  const updateLink = db.prepare("UPDATE exam_questions SET solution_url = ? WHERE id = ?");
  assert.throws(() => updateLink.run("https://example.test/" + "x".repeat(2048), cross.id), /CHECK/);
  assert.throws(() => updateLink.run("https://user@example.test/", cross.id), /CHECK/);
  assert.throws(() => updateLink.run("https://example.test/\nsolution", cross.id), /CHECK/);
  assert.throws(() => db.exec("UPDATE subjects SET exam_type = 'AYT' WHERE id = 'tyt_turkish'"), /SUBJECT_DEFINITION_IN_USE/);
  assert.throws(() => db.prepare("UPDATE exams SET exam_type = 'AYT' WHERE id = ?").run(cross.exam_id), /SUBJECT_EXAM_TYPE/);
  db.exec("INSERT INTO subjects VALUES ('ayt_math', 'Matematik', 'AYT', NULL, NULL, 20)");
  db.exec("INSERT INTO topics (subject_id, name, normalized_name) VALUES ('ayt_math', 'Fonksiyonlar', 'fonksiyonlar')");
  assert.throws(() => db.exec("INSERT INTO subjects VALUES ('ayt_geometry', 'Geometri', 'AYT', 'tyt_math', NULL, 21)"), /SUBJECT_EXAM_TYPE/);
  db.prepare("DELETE FROM auth_session WHERE id = ?").run(admin);
  assert.throws(() => importTytExam(db, first, admin), /ADMIN_REQUIRED/);
});

test("ÖSYM estimates are stored once, restored by a repeated upload, corrected in place and never deleted by one", async t => {
  designateAdmin(t);
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const admin = createAdminFixture(db);
  const report = structuredClone(await fixtureReport(goldens[0].file));
  const stored = (id: string) => db.prepare("SELECT year, estimated_rank AS rank FROM exam_rank_estimates WHERE exam_id = ? ORDER BY year")
    .all(id).map(row => ({ ...row }));
  const snapshot = () => ["exams", "exam_questions", "exam_subject_results", "exam_rankings", "topics", "subjects", "auth_session"]
    .map(table => rowCount(db, table));

  const imported = importTytExam(db, report, admin);
  assert.equal(imported.status, "imported");
  assert.equal(imported.estimates_updated, undefined);
  const id = imported.exam_id!;
  assert.deepEqual(stored(id), goldens[0].estimates);
  assert.deepEqual(listTytExams(db).find(exam => exam.id === id)!.estimates, goldens[0].estimates);
  assert.deepEqual(readTytExamDetail(db, id)!.exam_rank_estimates, goldens[0].estimates);

  // An exam imported before estimates existed has no rows. The same PDF fills them.
  db.prepare("DELETE FROM exam_rank_estimates WHERE exam_id = ?").run(id);
  assert.deepEqual(listTytExams(db).find(exam => exam.id === id)!.estimates, []);
  const before = snapshot();
  const filled = importTytExam(db, report, admin);
  assert.equal(filled.status, "duplicate");
  assert.equal(filled.exam_id, id);
  assert.equal(filled.estimates_updated, 3);
  assert.deepEqual(stored(id), goldens[0].estimates);
  assert.deepEqual(snapshot(), before, "A repeated upload changes no other table");

  assert.equal(importTytExam(db, report, admin).estimates_updated, 0, "An unchanged estimate is not counted again");
  const withoutEstimates = structuredClone(report);
  withoutEstimates.estimates = [];
  assert.equal(importTytExam(db, withoutEstimates, admin).estimates_updated, 0);
  assert.deepEqual(stored(id), goldens[0].estimates, "A report without estimates never deletes stored ones");

  const corrected = structuredClone(report);
  corrected.estimates = [{ year: 2024, rank: 689327 }, { year: 2026, rank: 1 }];
  const result = importTytExam(db, corrected, admin);
  assert.equal(result.status, "duplicate");
  assert.equal(result.estimates_updated, 2);
  assert.deepEqual(stored(id), [{ year: 2023, rank: 709281 }, { year: 2024, rank: 689327 }, { year: 2025, rank: 670010 }, { year: 2026, rank: 1 }]);
  assert.deepEqual(snapshot(), before, "Estimate corrections leave the exam record untouched");
});

test("preview uses printed labels and import follows same-subject corrections while retaining the source for duplicates", t => {
  designateAdmin(t);
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const admin = createAdminFixture(db);
  const report = reportFromGolden();
  const [first, second] = report.questions;
  const group = db.prepare("SELECT id FROM topic_groups WHERE subject_id = ? ORDER BY display_order LIMIT 1").get(first.subject_id)!.id;
  const printed = "Tarihî Işık   Etiketi";
  const truncated = "Yazımı Düzeltilen…";
  const canonical = "Düzeltilen konu";
  first.topic_label = printed;
  second.topic_label = truncated;
  assert.equal(first.subject_id, second.subject_id);
  const addTopic = db.prepare(`INSERT INTO topics (subject_id, name, normalized_name, needs_review, group_id)
    VALUES (?, ?, ?, ?, ?) RETURNING id`);
  const canonicalId = addTopic.get(first.subject_id, canonical, normalizeTopic(canonical), 0, group)!.id;
  const stale = addTopic.get(second.subject_id, truncated, normalizeTopic(truncated), 1, null)!.id;
  const correct = db.prepare(`INSERT INTO topic_label_corrections (subject_id, source_label, normalized_source, canonical_topic_id)
    VALUES (?, ?, ?, ?)`);
  correct.run(first.subject_id, printed, normalizeTopic(printed), canonicalId);
  correct.run(second.subject_id, truncated, normalizeTopic(truncated), canonicalId);
  assert.throws(() => correct.run("tyt_math", printed, normalizeTopic(printed), canonicalId), /FOREIGN KEY/);
  assert.throws(() => correct.run(first.subject_id, "Etiket", "wrong", canonicalId), /CHECK/);
  assert.throws(() => correct.run(first.subject_id, "   ", "", canonicalId), /CHECK/);

  const preview = previewTytImport(db, report);
  assert.equal(preview.status, "new");
  assert.ok(preview.unassigned_labels.some(label => label.topic_label === printed));
  assert.ok(preview.review_labels.some(label => label.topic_label === truncated));
  assert.ok(preview.topics.some(topic => topic.id === stale));
  assert.ok(!preview.topics.some(topic => topic.id === canonicalId));
  assert.equal(rowCount(db, "exams"), 0);

  const imported = importTytExam(db, report, admin);
  assert.equal(imported.status, "imported");
  assert.deepEqual(db.prepare(`SELECT topic_id, source_topic_label FROM exam_questions
    WHERE exam_id = ? AND subject_id = ? AND question_number IN (?, ?) ORDER BY question_number`)
    .all(imported.exam_id, first.subject_id, first.question_number, second.question_number).map(q => ({ ...q })), [
    { topic_id: canonicalId, source_topic_label: printed },
    { topic_id: canonicalId, source_topic_label: truncated },
  ]);
  assert.equal(db.prepare("SELECT id FROM topics WHERE subject_id = ? AND normalized_name = ?")
    .get(first.subject_id, normalizeTopic(printed)), undefined);
  assert.ok(!imported.review_topics.some(topic => topic.id === stale));
  assert.ok(!imported.unassigned_topics?.some(topic => topic.id === canonicalId));

  const reordered = structuredClone(report);
  reordered.exam.report_generated_at = "2033-03-15T12:34:56";
  reordered.questions[0].solution_url = null;
  reordered.questions.reverse();
  reordered.rankings.reverse();
  reordered.subjects.reverse();
  assert.equal(previewTytImport(db, reordered).status, "duplicate");
  assert.equal(importTytExam(db, reordered, admin).status, "duplicate");
  const correctedPrint = structuredClone(report);
  correctedPrint.questions[0].topic_label = canonical;
  assert.equal(previewTytImport(db, correctedPrint).status, "collision");
  db.prepare("UPDATE exam_questions SET source_topic_label = NULL WHERE exam_id = ? AND subject_id = ? AND question_number = ?")
    .run(imported.exam_id, first.subject_id, first.question_number);
  assert.equal(importTytExam(db, correctedPrint, admin).status, "duplicate");
});

test("fresh curriculum, strict data and migration initialization are durable across handles", async t => {
  const directory = await mkdtemp(join(tmpdir(), "yks-read-test-"));
  const freshPath = join(directory, "fresh.sqlite");
  const fresh = openDatabase(freshPath);
  t.after(async () => {
    fresh.close();
    await rm(directory, { recursive: true, force: true });
  });
  assert.equal(rowCount(fresh, "subjects"), 12);
  assert.equal(rowCount(fresh, "topic_groups"), 154);
  assert.equal(rowCount(fresh, "topic_aliases"), 260);
  if (process.platform === "linux") assert.equal((await stat(freshPath)).mode & 0o777, 0o600);
  assert.equal(fresh.prepare("SELECT normalize_topic_label(?) AS value").get("  ＩŞIK\u00a0İLİŞKİSİ  ")!.value, "ışık ilişkisi");
  assert.equal(fresh.prepare("SELECT instant_key(?) > instant_key(?) AS later")
    .get("2026-01-01T00:00:00.123456Z", "2026-01-01T00:00:00.123Z")!.later, 1);
  assert.equal(fresh.prepare("SELECT instant_key(?) AS instant").get("0000-01-01T00:00:00.123456Z")!.instant, null);
  assert.equal(fresh.prepare("PRAGMA journal_mode").get()!.journal_mode, "wal");
  assert.equal(fresh.prepare("PRAGMA foreign_keys").get()!.foreign_keys, 1);
  assert.ok(Number(fresh.prepare("PRAGMA busy_timeout").get()!.timeout) > 0);
  const base = fresh.prepare(`INSERT INTO exams (exam_type, name, exam_date, score, total_questions, total_correct,
    total_wrong, total_blank, total_net) VALUES (?, 'Sparse fixture', ?, ?, 1, 1, 0, 0, 1) RETURNING id`);
  assert.throws(() => base.get("TYT", "2026-02-29", 10), /CHECK/);
  assert.throws(() => base.get("TYT", "2028-02-29", 10.125), /CHECK/);
  assert.throws(() => base.get("TYT", "2028-02-29", 10000), /CHECK/);
  const ayt = base.get("AYT", "2028-02-29", 10)!.id as string;
  const tyt = base.get("TYT", "2028-02-29", null)!.id as string;
  const setReportDate = fresh.prepare("UPDATE exams SET report_generated_at = ? WHERE id = ?");
  assert.throws(() => setReportDate.run("0000-09-04T12:30:00", tyt), /CHECK/);
  assert.throws(() => fresh.exec(`INSERT INTO topic_group_study (group_id, completed_on)
    SELECT id, '0000-09-04' FROM topic_groups LIMIT 1`), /CHECK/);
  assert.equal(readTytExamDetail(fresh, ayt), null);
  assert.equal(readTytExamDetail(fresh, "invalid-id"), null);
  assert.equal(listTytExams(fresh)[0].id, tyt);
  assert.equal(listTytExams(fresh)[0].rank, null);
  assert.deepEqual(listTytExams(fresh)[0].subjects, Array(4).fill({ correct: null, incorrect: null, average: null }));
  assert.throws(() => fresh.exec("INSERT INTO topic_groups (subject_id, name, normalized_name, display_order) VALUES ('tyt_social', 'Invalid', 'invalid', 1)"), /DIRECT_SUBJECT_REQUIRED/);
  fresh.exec(`INSERT INTO subjects VALUES ('cycle_parent', 'Parent', 'AYT', NULL, NULL, 30);
    INSERT INTO subjects VALUES ('cycle_child', 'Child', 'AYT', 'cycle_parent', NULL, 31);`);
  assert.throws(() => fresh.exec("UPDATE subjects SET parent_id = 'cycle_child' WHERE id = 'cycle_parent'"), /SUBJECT_CYCLE/);

  const emptyPath = join(directory, "migration.sqlite");
  const empty = openDatabase(emptyPath, { seed: false });
  try {
    assert.equal(rowCount(empty, "subjects"), 0);
    empty.prepare("INSERT INTO viewer_pins (label, pin_hash, expires_at) VALUES ('Fixture PIN', 'fixture-hash', ?)")
      .run("2033-01-01T01:02:03.123456Z");
  } finally { empty.close(); }
  const reopened = openDatabase(emptyPath);
  try {
    assert.equal(rowCount(reopened, "subjects"), 0);
    assert.equal(reopened.prepare("SELECT expires_at FROM viewer_pins").get()!.expires_at, "2033-01-01T01:02:03.123456Z");
    assert.equal(reopened.prepare("PRAGMA integrity_check").get()!.integrity_check, "ok");
    assert.deepEqual(reopened.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { reopened.close(); }
  const readOnly = openReadOnlyDatabase(emptyPath);
  try {
    assert.equal(readOnly.prepare("PRAGMA integrity_check").get()!.integrity_check, "ok");
    assert.throws(() => readOnly.exec("DELETE FROM viewer_pins"), /readonly/);
  } finally { readOnly.close(); }
});

test("unrelated SQLite files are rejected without changing the database bytes or journal mode", async t => {
  const directory = await mkdtemp(join(tmpdir(), "yks-unrelated-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const version of [0, 1, 2]) {
    const path = join(directory, `unrelated-${version}.sqlite`);
    const other = new DatabaseSync(path);
    other.exec(`CREATE TABLE records (name TEXT NOT NULL) STRICT; INSERT INTO records VALUES ('fixture'); PRAGMA user_version = ${version}`);
    other.close();

    const prior = await readFile(path);
    assert.throws(() => openDatabase(path), /File is not a website SQLite database/);
    assert.throws(() => openReadOnlyDatabase(path), /File is not a website SQLite database/);
    assert.deepEqual(await readFile(path), prior);
    const after = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(after.prepare("PRAGMA journal_mode").get()!.journal_mode, "delete");
      assert.equal(after.prepare("SELECT name FROM records").get()!.name, "fixture");
    } finally { after.close(); }
  }
});

test("two SQLite writers serialize the final duplicate check", { timeout: 30_000 }, async t => {
  designateAdmin(t);
  const directory = await mkdtemp(join(tmpdir(), "yks-import-test-"));
  const path = join(directory, "writers.sqlite");
  const db = openDatabase(path);
  const workers: Worker[] = [];
  t.after(async () => {
    await Promise.all(workers.map(worker => worker.terminate()));
    db.close();
    await rm(directory, { recursive: true, force: true });
  });
  const report = reportFromGolden();
  const sessionId = createAdminFixture(db);
  const source = `
    require("tsx/cjs");
    const { parentPort, workerData } = require("node:worker_threads");
    const { openDatabase } = require("./src/lib/db/connection.ts");
    const { importTytExam } = require("./src/lib/db/exam-import.ts");
    const db = openDatabase(workerData.path);
    parentPort.once("message", () => {
      try { parentPort.postMessage(importTytExam(db, workerData.report, workerData.sessionId).status); }
      finally { db.close(); }
    });
    parentPort.postMessage("ready");
  `;
  for (let i = 0; i < 2; i++) {
    workers.push(new Worker(source, { eval: true, workerData: { path, report, sessionId }, execArgv: [] }));
  }
  await Promise.all(workers.map(worker => once(worker, "message")));
  const pending = workers.map(worker => once(worker, "message"));
  for (const worker of workers) worker.postMessage("start");
  assert.deepEqual((await Promise.all(pending)).flat().sort(), ["duplicate", "imported"]);
  assert.equal(rowCount(db, "exams"), 1);
  assert.equal(rowCount(db, "exam_questions"), 120);
});

test("coach notes and the target need an admin session, validate at the SQL level and follow their exam", async t => {
  designateAdmin(t);
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const admin = createAdminFixture(db);
  const expired = createAdminFixture(db, { expiresAt: "2024-01-01T00:00:00.000Z" });
  const otherIdentity = createAdminFixture(db, { userId: "22222222-2222-4222-8222-222222222222" });
  const examId = importTytExam(db, await fixtureReport(goldens[0].file), admin).exam_id!;
  const annotation = () => db.prepare("SELECT note, exclude_from_trend AS excluded FROM exam_annotations WHERE exam_id = ?").get(examId);

  for (const invalidSession of ["not-admin", expired, otherIdentity]) {
    assert.throws(() => saveExamAnnotation(db, invalidSession, examId, { note: "Yazılamaz", exclude: true }), /ADMIN_REQUIRED/);
    assert.throws(() => saveTargetNet(db, invalidSession, 80), /ADMIN_REQUIRED/);
  }
  assert.equal(rowCount(db, "exam_annotations"), 0, "Rejected annotation writes change nothing");
  assert.equal(rowCount(db, "tyt_goals"), 0, "Rejected target writes change nothing");
  assert.throws(() => saveExamAnnotation(db, admin, "44444444-4444-4444-8444-444444444444", { note: "Yok", exclude: false }), /EXAM_NOT_FOUND/);

  saveExamAnnotation(db, admin, examId, { note: "Hasta girdim", exclude: true });
  assert.deepEqual({ ...annotation() }, { note: "Hasta girdim", excluded: 1 });
  const listed = listTytExams(db).find(exam => exam.id === examId)!;
  assert.equal(listed.note, "Hasta girdim");
  assert.equal(listed.excluded, true);
  const detail = readTytExamDetail(db, examId)!;
  assert.equal(detail.note, "Hasta girdim");
  assert.equal(detail.excluded, true);

  saveExamAnnotation(db, admin, examId, { note: "Süre yetmedi", exclude: false });
  assert.deepEqual({ ...annotation() }, { note: "Süre yetmedi", excluded: 0 }, "A second save updates the same row");
  assert.equal(rowCount(db, "exam_annotations"), 1);
  saveExamAnnotation(db, admin, examId, { note: null, exclude: true });
  assert.deepEqual({ ...annotation() }, { note: null, excluded: 1 }, "An exclusion without a note is stored");
  saveExamAnnotation(db, admin, examId, { note: null, exclude: false });
  assert.equal(annotation(), undefined, "An empty annotation is deleted rather than stored");

  const longest = "a".repeat(2000);
  saveExamAnnotation(db, admin, examId, { note: longest, exclude: false });
  assert.equal(annotation()?.note, longest);
  assert.throws(() => saveExamAnnotation(db, admin, examId, { note: `${longest}a`, exclude: false }), /CHECK constraint failed/);
  assert.equal(annotation()?.note, longest, "A rejected note leaves the stored note unchanged");
  assert.throws(() => db.prepare("UPDATE exam_annotations SET note = ? WHERE exam_id = ?").run(" padded ", examId), /CHECK constraint failed/);

  assert.equal(readTargetNet(db), null);
  saveTargetNet(db, admin, 75.5);
  assert.equal(readTargetNet(db), 75.5);
  saveTargetNet(db, admin, 80);
  assert.equal(readTargetNet(db), 80, "A second save replaces the single target");
  assert.equal(rowCount(db, "tyt_goals"), 1);
  assert.throws(() => db.prepare("INSERT INTO tyt_goals (id, target_net) VALUES (2, 10)").run(), /CHECK constraint failed/);
  assert.throws(() => db.prepare("UPDATE tyt_goals SET target_net = 120.5").run(), /CHECK constraint failed/);
  saveTargetNet(db, admin, null);
  assert.equal(readTargetNet(db), null);
  assert.equal(rowCount(db, "tyt_goals"), 0);

  saveExamAnnotation(db, admin, examId, { note: "Silinecek", exclude: true });
  db.prepare("DELETE FROM exams WHERE id = ?").run(examId);
  assert.equal(rowCount(db, "exam_annotations"), 0, "Deleting the exam removes its annotation");
});
