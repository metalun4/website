import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { openDatabase } from "../src/lib/db/connection";
import { importTytExam } from "../src/lib/db/exam-import";
import { assignTopicGroup } from "../src/lib/db/topic-analysis";
import { clearStudyGroup, readStudyAnalysis, readStudyCatalog, setStudyGroups } from "../src/lib/db/topic-study";
import { answerCounts } from "../src/lib/exam-import/validate";
import { parseCurriculum } from "../src/lib/topic-curriculum";
import { istanbulToday, type StudyAnalysis, type StudyGroup, type StudyQuestion } from "../src/lib/topic-study-view";
import { createAdminFixture } from "./auth-fixtures";
import { setupTopicDatabase, topicFixtureReport } from "./topic-db-fixtures";

function setup(t: TestContext, path?: string) {
  const { db, adminSessionId } = setupTopicDatabase(t, path);
  return {
    db,
    adminSessionId,
    catalog: () => readStudyCatalog(db),
    analysis: (id: string | null, questions: boolean | null = true) => readStudyAnalysis(db, id, questions),
    save: (groupIds: (string | null)[] | null, completedOn: string | null, overwrite: boolean | null = false, sessionId: string | null = adminSessionId) =>
      setStudyGroups(db, sessionId, { groupIds, completedOn, overwrite }),
    clear: (id: string | null, sessionId: string | null = adminSessionId) => clearStudyGroup(db, sessionId, id),
    importExam: (date?: string) => importExam(db, adminSessionId, date),
  };
}

// Use checked-in parsed data, so these database tests need no PDF or network.
function importExam(db: DatabaseSync, sessionId: string, date = "2020-11-12") {
  const report = topicFixtureReport();
  report.exam.name = `Study ${date}`;
  report.exam.exam_date = date;
  report.exam.report_generated_at = "2020-11-20T12:00:00";
  for (const q of report.questions) q.topic_label = `Study unknown ${q.subject_id} ${q.question_number}`;
  const change = (subject: string, number: number, label: string, selected: "A" | "B" | null, correct: "A" | "İPTAL" = "A") => {
    const q = report.questions.find(q => q.subject_id === subject && q.question_number === number);
    assert.ok(q);
    q.topic_label = label;
    q.correct_answer = correct;
    q.selected_answer = selected;
  };
  change("tyt_math", 1, "Kümeler", "B");
  change("tyt_math", 2, "Kümeler", null);
  change("tyt_math", 3, "Kümeler", "A");
  change("tyt_math", 4, "Mantık", "B");
  change("tyt_math", 5, "Temel kavramlar", "B");
  change("tyt_math", 6, "Sayı kümeleri", "B");
  change("tyt_math", 8, "Kümeler", null, "İPTAL");
  change("tyt_math", 9, "Study cancelled unmapped", null, "İPTAL");
  change("tyt_math", 10, "Mantık", null, "İPTAL");
  change("tyt_biology", 15, "Mitoz Bölünme", "B");
  change("tyt_biology", 16, "Eşeysiz Üreme", null);
  change("tyt_biology", 17, "Mayoz Bölünme", "B");
  const overall = answerCounts(report.questions);
  Object.assign(report.exam, {
    total_correct: overall.correct_count, total_wrong: overall.wrong_count,
    total_blank: overall.blank_count, total_net: overall.net,
  });
  const aggregate: Record<string, string[]> = {
    tyt_social: ["tyt_history", "tyt_geography", "tyt_philosophy", "tyt_religion"],
    tyt_math: ["tyt_math", "tyt_geometry"],
    tyt_science: ["tyt_physics", "tyt_chemistry", "tyt_biology"],
  };
  for (const subject of report.subjects) {
    const ids = subject.result_scope === "aggregate" ? aggregate[subject.subject_id] : [subject.subject_id];
    const { correct_count, wrong_count, blank_count, net } = answerCounts(report.questions.filter(q => ids.includes(q.subject_id)));
    Object.assign(subject, { correct_count, wrong_count, blank_count, net });
  }
  const imported = importTytExam(db, report, sessionId);
  assert.equal(imported.status, "imported");
  assert.ok(imported.exam_id);
  // A deliberately later import timestamp verifies classification uses exam_date.
  db.prepare("UPDATE exams SET created_at = '2020-11-20T12:00:00Z' WHERE id = ?").run(imported.exam_id);
  return imported.exam_id;
}

function group(groups: StudyGroup[], name: string, subject = "tyt_math") {
  const found = groups.find(g => g.subjectId === subject && g.name === name);
  assert.ok(found, name);
  return found.id;
}

function snapshot(db: DatabaseSync) {
  return JSON.stringify([
    db.prepare("SELECT * FROM exams ORDER BY id").all(),
    db.prepare("SELECT * FROM exam_questions ORDER BY id").all(),
    db.prepare("SELECT * FROM exam_subject_results ORDER BY exam_id, subject_id, result_scope").all(),
    db.prepare("SELECT * FROM exam_rankings ORDER BY exam_id, scope").all(),
  ]);
}

type DetailedAnalysis = Extract<StudyAnalysis, { status: "available" }> & { questions: StudyQuestion[] };

function assertPartition(result: ReturnType<typeof readStudyAnalysis>): asserts result is DetailedAnalysis {
  assert.equal(result.status, "available");
  assert.ok(result.counts && result.postStudy && result.questions);
  assert.equal(Object.values(result.counts).reduce((a, b) => a + b, 0), 120);
  assert.equal(result.questions.length, 120);
  assert.equal(new Set(result.questions.map(q => q.id)).size, 120);
  for (const [bucket, count] of Object.entries(result.counts)) assert.equal(result.questions.filter(q => q.bucket === bucket).length, count);
  assert.equal(result.counts.post_study, result.postStudy.correct + result.postStudy.wrong + result.postStudy.blank);
  for (const q of result.questions) assert.deepEqual(Object.keys(q).sort(), ["id", "bucket", "groupId", "groupName", "completedOn"].sort());
}

test("study analysis partitions every question by exam date, with shared group dates and immediate corrections", t => {
  const { db, adminSessionId, importExam, catalog, analysis, save, clear } = setup(t);
  const beforeExam = importExam("2020-11-08");
  const sameExam = importExam("2020-11-10");
  const afterExam = importExam();
  const original = snapshot(db);
  const groups = catalog().groups;
  const sets = group(groups, "Kümeler");
  const mitosis = group(groups, "Mitoz bölünme ve eşeysiz üreme", "tyt_biology");
  assert.equal(analysis(afterExam).hasStudyRecords, false);
  save([sets, mitosis], "2020-11-10");
  save([group(groups, "Temel kavramlar")], "2020-11-14");
  save([group(groups, "Sayı kümeleri")], "2020-11-12");
  const result = analysis(afterExam);
  assertPartition(result);
  assert.equal(result.examId, afterExam);
  assert.equal(result.examDate, "2020-11-12");
  assert.equal(result.hasStudyRecords, true);
  assert.deepEqual(result.counts, { cancelled: 3, unmapped: 108, missing_completion: 2, same_day: 1, pre_study: 1, post_study: 5 });
  assert.deepEqual(result.postStudy, { correct: 1, wrong: 2, blank: 2 });
  const ordered = db.prepare(`
    SELECT q.id FROM exam_questions q JOIN subjects s ON s.id = q.subject_id
    WHERE q.exam_id = ? ORDER BY s.display_order, q.question_number, q.id
  `).all(afterExam);
  assert.deepEqual(result.questions.map(q => q.id), ordered.map(q => q.id));
  const setQuestions = result.questions.filter(q => q.groupId === sets);
  assert.equal(setQuestions.length, 4);
  assert.equal(setQuestions.filter(q => q.bucket === "cancelled").length, 1, "Cancellation wins even with a known post-study date");
  const biology = result.questions.filter(q => q.groupId === mitosis);
  assert.equal(biology.length, 2);
  assert.ok(biology.every(q => q.completedOn === "2020-11-10" && q.bucket === "post_study"));
  const meiosis = result.questions.find(q => q.groupId === group(groups, "Mayoz bölünme ve eşeyli üreme", "tyt_biology"));
  assert.equal(meiosis?.completedOn, null);
  assert.equal(meiosis?.bucket, "missing_completion");
  const early = analysis(beforeExam);
  const same = analysis(sameExam);
  assertPartition(early);
  assertPartition(same);
  assert.equal(early.counts.pre_study, 7, "Later import time cannot turn earlier exams into post-study questions");
  assert.equal(early.counts.post_study, 0);
  assert.equal(same.counts.same_day, 5);
  assert.equal(same.counts.post_study, 0);
  const { questions: details, ...expectedSummary } = result;
  assert.ok(details.length);
  assert.deepEqual(analysis(afterExam, false), expectedSummary);
  assert.deepEqual(analysis(afterExam.toUpperCase(), null), expectedSummary);
  save([sets], "2020-11-13", true);
  assert.equal(analysis(afterExam).counts?.pre_study, 4, "Correction affects the next read");
  assert.deepEqual(clear(sets), { status: "cleared", groupId: sets, cleared: true });
  assert.equal(analysis(afterExam).counts?.missing_completion, 5);
  assert.equal(clear(sets).cleared, false, "Clearing an already unmarked group is idempotent");
  save([sets], "2020-11-10");
  const topicId = db.prepare("SELECT id FROM topics WHERE subject_id = 'tyt_math' AND name = 'Kümeler'").get()?.id as string;
  assignTopicGroup(db, adminSessionId, topicId, group(groups, "Mantık"));
  assert.equal(analysis(afterExam).counts?.missing_completion, 5, "Remapping uses the destination group's current completion information");
  assert.equal(snapshot(db), original, "Study writes and remapping leave exam records, answers, totals and links byte-identical");
});

test("catalog preserves all seeded groups and exam order and includes a single post-study miss", t => {
  const { db, catalog, analysis, save, clear, importExam } = setup(t);
  const first = importExam("2020-11-08");
  const last = importExam("2020-11-15");
  const middle = importExam("2020-11-10");
  const c = catalog();
  const curriculum = parseCurriculum(readFileSync("data/tyt-curriculum.md", "utf8"));
  const subjectOrder = new Map(c.subjects.map(s => [s.id, s.displayOrder]));
  curriculum.sort((a, b) => subjectOrder.get(a.subjectId)! - subjectOrder.get(b.subjectId)! || a.displayOrder - b.displayOrder);
  assert.equal(c.groups.length, 154);
  assert.deepEqual(c.groups.map(g => ({ subjectId: g.subjectId, name: g.name, displayOrder: g.displayOrder })), curriculum);
  assert.ok(c.groups.every(g => g.completedOn === null));
  assert.deepEqual(c.exams, [
    { id: first, name: "Study 2020-11-08", examDate: "2020-11-08" },
    { id: middle, name: "Study 2020-11-10", examDate: "2020-11-10" },
    { id: last, name: "Study 2020-11-15", examDate: "2020-11-15" },
  ]);
  const unused = group(c.groups, "Permütasyon ve kombinasyon");
  assert.equal(db.prepare("SELECT 1 FROM topics WHERE group_id = ?").get(unused), undefined);
  save([unused], "2020-11-01");
  assert.equal(catalog().groups.find(g => g.id === unused)?.completedOn, "2020-11-01");
  const basic = group(c.groups, "Temel kavramlar");
  save([basic], "2020-11-10");
  const result = analysis(last);
  assertPartition(result);
  assert.deepEqual(result.postStudy, { correct: 0, wrong: 1, blank: 0 });
  assert.equal(result.questions.filter(q => q.bucket === "post_study").length, 1);
  clear(basic);
  const noEligible = analysis(last);
  assertPartition(noEligible);
  assert.equal(noEligible.counts.post_study, 0);
  assert.deepEqual(noEligible.postStudy, { correct: 0, wrong: 0, blank: 0 });
  clear(unused);
  assert.equal(analysis(last).hasStudyRecords, false);
});

test("bulk saves deduplicate IDs, preserve existing dates, maintain timestamps and reject invalid batches atomically", t => {
  const { db, adminSessionId, catalog, save } = setup(t);
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2020-11-20T12:00:00Z") });
  const groups = catalog().groups;
  const ids = groups.filter(g => g.subjectId === "tyt_math").slice(0, 20).map(g => g.id);
  assert.equal(ids.length, 20);
  assert.deepEqual(save(ids, "2020-11-01"), { status: "saved", saved: 20, skipped: 0 });
  const rows = () => db.prepare("SELECT group_id, completed_on, created_at, updated_at FROM topic_group_study ORDER BY group_id").all();
  const initial = rows();
  assert.ok(initial.every(r => r.completed_on === "2020-11-01" && r.created_at === r.updated_at));
  t.mock.timers.tick(1000);
  const extra = groups.find(g => g.subjectId === "tyt_math" && !ids.includes(g.id))!.id;
  assert.deepEqual(save([...ids, extra, extra.toUpperCase()], "2020-11-02"), { status: "saved", saved: 1, skipped: 20 });
  assert.deepEqual(rows().filter(r => ids.includes(r.group_id as string)), initial, "Skipped rows retain dates and timestamps");
  assert.deepEqual(save([ids[0]], "2020-11-03", true), { status: "saved", saved: 1, skipped: 0 });
  const edited = rows().find(r => r.group_id === ids[0])!;
  assert.equal(edited.completed_on, "2020-11-03");
  assert.equal(edited.created_at, initial.find(r => r.group_id === ids[0])!.created_at);
  assert.equal(db.prepare("SELECT updated_at > created_at AS edited FROM topic_group_study WHERE group_id = ?").get(ids[0])?.edited, 1);

  const beforeInvalid = rows();
  const unused = (db.prepare(`
    SELECT g.id FROM topic_groups g
    WHERE NOT EXISTS (SELECT 1 FROM topic_group_study study WHERE study.group_id = g.id)
      AND NOT EXISTS (SELECT 1 FROM topic_aliases a WHERE a.group_id = g.id)
    ORDER BY g.id LIMIT 1
  `).get() as { id: string }).id;
  const unknown = "00000000-0000-0000-0000-000000000000";
  const anotherSubject = groups.find(g => g.subjectId !== "tyt_math")!.id;
  for (const invalid of [
    () => save([unused, unknown], "2020-11-01"),
    () => save([ids[0], unused, unknown], "2020-11-04", true),
    () => save([unused, null], "2020-11-01"),
    () => save([ids[0], unused], "2020-11-21", true),
    () => save([unused], "2020-02-30"),
    () => save([unused], null),
    () => save([], "2020-11-01"),
    () => save(null, "2020-11-01"),
    () => save([unused], "2020-11-01", null),
    () => setStudyGroups(db, adminSessionId, { groupIds: [ids[0], anotherSubject], completedOn: "2020-11-01", overwrite: true, subjectId: "tyt_math" }),
  ]) {
    assert.throws(invalid);
    assert.deepEqual(rows(), beforeInvalid, "Invalid calls cannot partially insert or edit records");
  }
  assert.equal(save([unused], istanbulToday()).saved, 1);
  const catalogBeforeDelete = catalog();
  assert.throws(() => db.prepare("DELETE FROM topic_groups WHERE id = ?").run(unused), /FOREIGN KEY constraint failed/);
  assert.deepEqual(catalog(), catalogBeforeDelete);
});

test("a completion date advances at midnight in Istanbul", t => {
  const { catalog, save } = setup(t);
  const id = catalog().groups[0].id;
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2020-11-10T20:59:59Z") });
  assert.throws(() => save([id], "2020-11-11"), /INVALID_COMPLETION_DATE/);
  t.mock.timers.tick(1000);
  assert.equal(new Date().toISOString().slice(0, 10), "2020-11-10");
  assert.equal(save([id], "2020-11-11").saved, 1);
  assert.throws(() => save([id], "2020-11-12", true), /INVALID_COMPLETION_DATE/);
  assert.equal(catalog().groups.find(g => g.id === id)?.completedOn, "2020-11-11");
});

test("study mutations recheck live designated administrator sessions", t => {
  const { db, adminSessionId, catalog, save, clear } = setup(t);
  const id = catalog().groups[0].id;
  const expired = createAdminFixture(db, { expiresAt: "2020-01-01T00:00:00.000Z" });
  const otherUser = createAdminFixture(db, { userId: "00000000-0000-0000-0000-000000000099", email: "other@example.com" });
  const viewerPin = db.prepare(`
    INSERT INTO viewer_pins (label, pin_hash, expires_at) VALUES ('Study viewer', 'study-pin', '2099-01-01T00:00:00Z') RETURNING id
  `).get() as { id: string };
  db.prepare("INSERT INTO viewer_sessions (token_hash, pin_id, expires_at) VALUES (?, ?, ?)").run("study-viewer", viewerPin.id, "2099-01-01T00:00:00Z");
  for (const session of [null, "", "invalid", "study-viewer", expired, otherUser]) {
    assert.throws(() => save([id], "2020-11-01", false, session), /ADMIN_REQUIRED/);
    assert.throws(() => clear(id, session), /ADMIN_REQUIRED/);
  }
  assert.throws(() => clear("00000000-0000-0000-0000-000000000000"), /GROUP_NOT_FOUND/);
  assert.throws(() => clear(null), /GROUP_NOT_FOUND/);

  assert.equal(save([id], "2020-11-01").saved, 1);
  db.prepare("DELETE FROM auth_session WHERE id = ?").run(adminSessionId);
  assert.throws(() => save([id], "2020-11-02", true), /ADMIN_REQUIRED/);
  assert.throws(() => clear(id), /ADMIN_REQUIRED/);
  assert.equal(catalog().groups[0].completedOn, "2020-11-01");
  assert.ok(catalog().groups.slice(1).every(g => g.completedOn === null));
});

test("reopening preserves exams and missing or incomplete reports remain unavailable", t => {
  const directory = mkdtempSync(join(tmpdir(), "yks-study-"));
  const path = join(directory, "study.sqlite");
  const { db, catalog, analysis, save, importExam } = setup(t, path);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const exam = importExam();
  const before = snapshot(db);
  const catalogBefore = catalog();
  const reopened = openDatabase(path);
  try {
    assert.equal(snapshot(reopened), before);
    assert.deepEqual(readStudyCatalog(reopened), catalogBefore);
    assertPartition(readStudyAnalysis(reopened, exam, true));
  } finally {
    reopened.close();
  }
  for (const id of [null, "00000000-0000-0000-0000-000000000000"]) {
    assert.deepEqual(analysis(id), {
      status: "unavailable", reason: "exam_not_found", examId: id, examDate: null, hasStudyRecords: false, counts: null, postStudy: null,
    });
  }
  save([catalogBefore.groups[0].id], "2020-11-01");
  assert.equal(analysis(null).hasStudyRecords, true);
  const unavailable = {
    status: "unavailable", reason: "incomplete_questions", examId: exam, examDate: "2020-11-12", hasStudyRecords: true, counts: null, postStudy: null,
  };
  db.prepare("DELETE FROM exam_questions WHERE id = (SELECT id FROM exam_questions WHERE exam_id = ? LIMIT 1)").run(exam);
  assert.deepEqual(analysis(exam), unavailable);
  db.prepare("DELETE FROM exam_questions WHERE exam_id = ?").run(exam);
  assert.deepEqual(analysis(exam, false), unavailable);
  const badInterval = importExam("2020-11-13");
  db.prepare("UPDATE exam_questions SET question_number = 100 WHERE exam_id = ? AND subject_id = 'tyt_math' AND question_number = 1").run(badInterval);
  const badAnalysis = analysis(badInterval);
  assert.equal(badAnalysis.status, "unavailable");
  assert.equal(badAnalysis.reason, "incomplete_questions", "Matching total row count alone cannot make malformed numbering usable");
});

test("study writes roll back a failed row and TYT mutations reject AYT groups", t => {
  const { db, adminSessionId, catalog, save, clear, analysis, importExam } = setup(t);
  const groups = catalog().groups;
  const ids = groups.slice(0, 20).map(g => g.id);
  assert.deepEqual(save(ids, "2020-11-10"), { status: "saved", saved: 20, skipped: 0 });
  assert.deepEqual(save(ids, "2020-11-11"), { status: "saved", saved: 0, skipped: 20 });
  assert.deepEqual(save(ids, "2020-11-11", true), { status: "saved", saved: 20, skipped: 0 });
  assert.equal(catalog().groups[0].completedOn, "2020-11-11");
  const exam = importExam();
  for (const include of [false, true]) assert.equal(Object.hasOwn(analysis(exam, include), "questions"), include);
  assert.deepEqual(clear(ids[0]), { status: "cleared", groupId: ids[0], cleared: true });

  db.exec(`
    CREATE TEMP TABLE blocked_study_group (id TEXT);
    CREATE TEMP TRIGGER fail_study_insert BEFORE INSERT ON main.topic_group_study
      WHEN EXISTS (SELECT 1 FROM blocked_study_group WHERE id = NEW.group_id)
      BEGIN SELECT RAISE(ABORT, 'Blocked study insert'); END;
  `);
  db.prepare("INSERT INTO blocked_study_group VALUES (?)").run(ids[1]);
  const before = catalog();
  assert.throws(() => save([ids[0], ids[1]], "2020-11-10", true), /Blocked study insert/);
  assert.deepEqual(catalog(), before, "A failed second row rolls back a successful first insert");
  db.exec(`
    INSERT INTO subjects (id, name, exam_type, expected_questions, display_order) VALUES ('ayt_math', 'AYT Math', 'AYT', 40, 13);
    INSERT INTO topic_groups (subject_id, name, normalized_name, display_order) VALUES ('ayt_math', 'Kümeler', normalize_topic_label('Kümeler'), 1);
  `);
  const aytGroup = db.prepare("SELECT id FROM topic_groups WHERE subject_id = 'ayt_math'").get()?.id as string;
  assert.throws(() => setStudyGroups(db, adminSessionId, { groupIds: [aytGroup], completedOn: "2020-11-10", overwrite: true, examType: "TYT" }), /GROUP_NOT_FOUND/);
  assert.equal(save([aytGroup], "2020-11-10").saved, 1);
  assert.throws(() => clearStudyGroup(db, adminSessionId, aytGroup, "TYT"), /GROUP_NOT_FOUND/);
  assert.equal(clear(aytGroup).cleared, true);
  assert.deepEqual(catalog(), before);
});
