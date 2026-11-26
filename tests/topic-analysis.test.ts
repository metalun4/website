import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openDatabase } from "../src/lib/db/connection";
import { importTytExam } from "../src/lib/db/exam-import";
import {
  assignTopicGroup, persistTopicAlias, readTopicAnalysis, readTopicBreakdown, readTopicCatalog, removeTopicAlias,
} from "../src/lib/db/topic-analysis";
import { resolveTopicGroup } from "../src/lib/db/topic-groups";
import { normalizeTopic } from "../src/lib/exam-import/normalize";
import { parseCurriculum } from "../src/lib/topic-curriculum";
import {
  combineTopics, compareTopics, readPerformance, topicMetrics, topicQuery,
  type CountedTopic,
} from "../src/lib/topic-stats";
import { buildTopicView, isMissedQuestion, type TopicAnalysis } from "../src/lib/topic-view";
import { setupTopicDatabase, topicFixtureReport } from "./topic-db-fixtures";

const topic = (patch: Partial<CountedTopic> & Pick<CountedTopic, "id" | "name" | "examIds">): CountedTopic => ({
  subjectId: "tyt_math",
  groupId: "group",
  needsReview: false,
  counts: { valid: 0, correct: 0, wrong: 0, blank: 0, cancelled: 0 },
  ...patch,
});

test("topic metrics keep success, attempt, and accuracy distinct", () => {
  const blank = topicMetrics({ valid: 4, correct: 0, wrong: 0, blank: 4, cancelled: 1, exams: 2 });
  assert.equal(blank.success, 0);
  assert.equal(blank.attempt, 0);
  assert.equal(blank.accuracy, null);
  assert.equal(blank.net, 0);
  assert.equal(readPerformance(blank), "blank");
  const once = topicMetrics({ valid: 5, correct: 5, wrong: 0, blank: 0, cancelled: 0, exams: 1 });
  assert.equal(readPerformance(once), "insufficient");
  const strong = topicMetrics({ valid: 4, correct: 4, wrong: 0, blank: 0, cancelled: 0, exams: 2 });
  assert.equal(readPerformance(strong), "strong");
  assert.equal(strong.net, 4);
  const wrong = topicMetrics({ valid: 4, correct: 1, wrong: 3, blank: 0, cancelled: 0, exams: 2 });
  assert.equal(readPerformance(wrong), "wrong");
  assert.equal(wrong.net, 0.25);
  assert.equal(wrong.success, 0.25);
  assert.equal(wrong.accuracy, 0.25);
  assert.equal(readPerformance(topicMetrics({ valid: 0, correct: 0, wrong: 0, blank: 0, cancelled: 2, exams: 0 })), "empty");
  const shared = topic({ id: "a", name: "A", examIds: ["e1", "e2"], counts: { valid: 2, correct: 2, wrong: 0, blank: 0, cancelled: 0 } });
  const overlap = topic({ id: "b", name: "B", examIds: ["e2"], counts: { valid: 1, correct: 0, wrong: 1, blank: 0, cancelled: 0 } });
  const combined = combineTopics([shared, overlap]);
  assert.equal(combined.valid, 3);
  assert.equal(combined.exams, 2);
  assert.equal(combined.net, 1.75);
  assert.deepEqual(compareTopics("performance", { name: "Boş", metrics: topicMetrics({ valid: 0, correct: 0, wrong: 0, blank: 0, cancelled: 0, exams: 0 }) }, { name: "Dolu", metrics: wrong }) > 0, true);
  assert.equal(topicQuery({ range: "all", sort: "performance" }), "");
  assert.equal(topicQuery({ range: "5", subject: "tyt_math", q: "kök", sort: "name", topic: "abc" }), "?range=5&subject=tyt_math&q=k%C3%B6k&sort=name&topic=abc");
  assert.equal(topicQuery({ topic: "abc", questions: "missed" }), "?topic=abc&questions=missed");
  assert.equal(topicQuery({ questions: "missed" }), "");
});

test("topic view totals count each question once and empty groups stay empty", () => {
  const analysis: TopicAnalysis = {
    examTotal: 2,
    exams: [{ id: "e1", name: "Bir", examDate: "2026-01-01" }, { id: "e2", name: "İki", examDate: "2026-01-02" }],
    subjects: [
      { id: "tyt_math", name: "Matematik", parentId: null, displayOrder: 7 },
      { id: "tyt_geometry", name: "Geometri", parentId: "tyt_math", displayOrder: 8 },
    ],
    groups: [
      { id: "g1", subjectId: "tyt_math", name: "Kümeler", displayOrder: 1 },
      { id: "g2", subjectId: "tyt_math", name: "Mantık", displayOrder: 2 },
      { id: "g3", subjectId: "tyt_geometry", name: "Çokgenler", displayOrder: 1 },
    ],
    topics: [
      topic({ id: "t1", name: "Kümelerde İşlemler", groupId: "g1", examIds: ["e1", "e2"], counts: { valid: 2, correct: 1, wrong: 1, blank: 0, cancelled: 0 } }),
      topic({ id: "t2", name: "İPTAL", subjectId: "tyt_math", groupId: null, examIds: [], counts: { valid: 0, correct: 0, wrong: 0, blank: 0, cancelled: 2 } }),
      topic({ id: "t3", name: "Çokgen", subjectId: "tyt_geometry", groupId: "g3", examIds: ["e1"], counts: { valid: 1, correct: 0, wrong: 0, blank: 1, cancelled: 0 } }),
    ],
  };
  const view = buildTopicView(analysis, { subjectId: "", query: "", sort: "performance" });
  const math = view.sections.flatMap(section => section.subjects).find(subject => subject.id === "tyt_math");
  assert.ok(math);
  assert.equal(math.metrics.valid, 2);
  assert.equal(math.metrics.cancelled, 2);
  assert.equal(math.groups.find(group => group.id === "g2")?.reading, "empty");
  assert.equal(math.groups.reduce((sum, group) => sum + group.metrics.valid, 0) + view.unassigned.filter(item => item.subjectId === "tyt_math").reduce((sum, item) => sum + item.counts.valid, 0), math.metrics.valid);
  assert.equal(view.overall.valid, 3);
  assert.equal(view.unassigned.map(item => item.name).join(), "İPTAL");
  const searched = buildTopicView(analysis, { subjectId: "tyt_math", query: "işlem", sort: "name" });
  assert.equal(searched.sections.flatMap(section => section.subjects).flatMap(subject => subject.groups).flatMap(group => group.topics).map(item => item.name).join(), "Kümelerde İşlemler");
  assert.equal(searched.overall.valid, 2);
  assert.equal(searched.unassigned.length, 0);
  assert.equal(searched.sections[0]?.subjects[0]?.unassignedQuestions, 0);
});

test("study priority and totals use matching topics with enough valid observations", () => {
  const analysis: TopicAnalysis = {
    examTotal: 2,
    exams: [],
    subjects: [
      { id: "tyt_math", name: "Matematik", parentId: null, displayOrder: 1 },
      { id: "tyt_physics", name: "Fizik", parentId: null, displayOrder: 2 },
    ],
    groups: [
      { id: "group", name: "Temel kavramlar", subjectId: "tyt_math", displayOrder: 1 },
      { id: "waves", name: "Dalgalar", subjectId: "tyt_physics", displayOrder: 1 },
    ],
    topics: [
      topic({ id: "mixed", name: "Ondalık sayılar", examIds: ["e1", "e2"], counts: { valid: 5, correct: 1, wrong: 1, blank: 3, cancelled: 4 } }),
      topic({ id: "tie", name: "Kesirler", examIds: ["e1", "e2"], counts: { valid: 4, correct: 0, wrong: 4, blank: 0, cancelled: 0 } }),
      topic({ id: "only-once", name: "Tek deneme", examIds: ["e1"], counts: { valid: 6, correct: 0, wrong: 6, blank: 0, cancelled: 0 } }),
      topic({ id: "only-two", name: "İki soru", examIds: ["e1", "e2"], counts: { valid: 2, correct: 0, wrong: 1, blank: 1, cancelled: 0 } }),
      topic({ id: "cancelled", name: "İPTAL", groupId: null, examIds: [], counts: { valid: 0, correct: 0, wrong: 0, blank: 0, cancelled: 10 } }),
      topic({ id: "physics", name: "Dalga hareketi", subjectId: "tyt_physics", groupId: "waves", examIds: ["e1", "e2"], counts: { valid: 8, correct: 0, wrong: 2, blank: 6, cancelled: 0 } }),
    ],
  };
  const view = (subjectId = "tyt_math", query = "") => buildTopicView(analysis, { subjectId, query, sort: "name" });
  assert.equal(view("").priority?.id, "physics");
  assert.equal(view().priority?.id, "tie", "Equal wrong-plus-blank totals are ordered by topic name");
  assert.equal(view("tyt_math", "temel").priority?.id, "tie", "A group name matches all its topics");
  assert.deepEqual(view().topWrong.map(item => item.id), ["tie", "mixed"], "Sparse topics are not ranked");
  const matched = view("tyt_math", "ondalık");
  assert.equal(matched.priority?.id, "mixed");
  assert.equal(matched.priority.metrics.wrong, 1);
  assert.equal(matched.priority.metrics.blank, 3);
  assert.equal(matched.overall.valid, 5);
  assert.equal(matched.overall.cancelled, 4);
  assert.equal(matched.sections[0].subjects[0].groups[0].metrics.valid, 5);
  assert.deepEqual(matched.unassigned, []);
  const absent = view("tyt_math", "zz-eşleşme-yok");
  assert.deepEqual([absent.sections, absent.unassigned, absent.topWrong, absent.topBlank, absent.topStrong], [[], [], [], [], []]);
  assert.equal(absent.priority, undefined);
  assert.equal(absent.overall.valid, 0);
});

test("performance sort orders groups, children and unassigned topics by observation level", () => {
  const supported = topic({ id: "enough", name: "Kesirler", examIds: ["e1", "e2"], counts: { valid: 7, correct: 5, wrong: 2, blank: 0, cancelled: 0 } });
  const sparse = topic({ id: "sparse", name: "Açılar", examIds: ["e1"], counts: { valid: 8, correct: 0, wrong: 8, blank: 0, cancelled: 0 } });
  const empty = topic({ id: "empty", name: "Bölme", examIds: [], counts: { valid: 0, correct: 0, wrong: 0, blank: 0, cancelled: 1 } });
  const rows = [sparse, empty, supported];
  const analysis: TopicAnalysis = {
    examTotal: 2,
    exams: [],
    subjects: [{ id: "tyt_math", name: "Matematik", parentId: null, displayOrder: 1 }],
    groups: [
      { id: "group", subjectId: "tyt_math", name: "Kesir grubu", displayOrder: 1 },
      { id: "sparse-group", subjectId: "tyt_math", name: "Açı grubu", displayOrder: 2 },
      { id: "empty-group", subjectId: "tyt_math", name: "Boş grup", displayOrder: 3 },
    ],
    topics: [
      ...rows,
      ...rows.map(row => ({ ...row, id: `ungrouped-${row.id}`, groupId: null })),
      { ...sparse, id: "only-sparse", groupId: "sparse-group", counts: { ...sparse.counts, valid: 16, wrong: 16 } },
    ],
  };
  const view = (sort: "performance" | "questions" | "name") => buildTopicView(analysis, { subjectId: "", query: "", sort });
  const ids = (items: { id: string }[]) => items.map(item => item.id);
  const groups = view("performance").sections[0].subjects[0].groups;
  assert.deepEqual(ids(groups), ["group", "sparse-group", "empty-group"]);
  assert.deepEqual(ids(groups[0].topics), ["enough", "sparse", "empty"]);
  assert.deepEqual(ids(view("performance").unassigned), ["ungrouped-enough", "ungrouped-sparse", "ungrouped-empty"]);
  assert.deepEqual(ids(view("questions").unassigned), ["ungrouped-sparse", "ungrouped-enough", "ungrouped-empty"]);
  assert.deepEqual(ids(view("name").unassigned), ["ungrouped-sparse", "ungrouped-empty", "ungrouped-enough"]);
});

test("question links for a study priority exclude correct and cancelled questions", () => {
  const question = { questionNumber: 1, subjectId: "tyt_math", solutionUrl: null, correctAnswer: "A" };
  assert.equal(isMissedQuestion({ ...question, selectedAnswer: "B" }), true);
  assert.equal(isMissedQuestion({ ...question, selectedAnswer: null }), true);
  assert.equal(isMissedQuestion({ ...question, selectedAnswer: "A" }), false);
  assert.equal(isMissedQuestion({ ...question, correctAnswer: "İPTAL", selectedAnswer: null }), false);
});

test("curriculum seed, matching, aggregation, reclassification, and permissions", async t => {
  const [markdown, aliasJson] = await Promise.all([
    readFile("data/tyt-curriculum.md", "utf8"),
    readFile("data/tyt-topic-aliases.json", "utf8"),
  ]);
  const curriculum = parseCurriculum(markdown);
  const aliasSeed = JSON.parse(aliasJson) as { subject_id: string; group: string; alias: string }[];
  assert.equal(curriculum.length, 154);
  const directory = mkdtempSync(join(tmpdir(), "yks-topic-"));
  const path = join(directory, "topics.sqlite");
  const { db, adminSessionId } = setupTopicDatabase(t, path);
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  const groups = db.prepare(`
    SELECT g.subject_id, g.name, g.display_order FROM topic_groups g JOIN subjects s ON s.id = g.subject_id
    WHERE s.exam_type = 'TYT' ORDER BY g.subject_id, g.display_order
  `).all();
  assert.deepEqual(groups.map(row => ({ ...row })), [...curriculum]
    .sort((a, b) => a.subjectId.localeCompare(b.subjectId) || a.displayOrder - b.displayOrder)
    .map(group => ({ subject_id: group.subjectId, name: group.name, display_order: group.displayOrder })));
  const freshCatalog = readTopicCatalog(db);
  const aliases = freshCatalog.aliases;
  const groupNames = new Map(freshCatalog.groups.map(group => [group.id, group.name]));
  assert.equal(aliases.length, 260);
  assert.equal(aliases.length, aliasSeed.length);
  assert.deepEqual(
    new Set(aliases.map(row => JSON.stringify([row.subjectId, groupNames.get(row.groupId), row.alias]))),
    new Set(aliasSeed.map(row => JSON.stringify([row.subject_id, row.group, row.alias]))),
  );
  const normalizeLabel = db.prepare("SELECT normalize_topic_label(?) AS value");
  for (const name of [...curriculum.map(group => group.name), ...aliases.map(row => row.alias)]) {
    assert.equal(normalizeLabel.get(name)?.value, normalizeTopic(name), name);
  }

  const lookupGroup = db.prepare("SELECT id FROM topic_groups WHERE subject_id = ? AND normalized_name = normalize_topic_label(?)");
  const groupId = (subjectId: string, name: string) => (lookupGroup.get(subjectId, name) as { id: string }).id;
  assert.equal(resolveTopicGroup(db, "tyt_turkish", "  PARAGRAFTA   ANLAM "), groupId("tyt_turkish", "Paragrafta anlam"));
  assert.equal(resolveTopicGroup(db, "tyt_math", "Köklü İfadeler"), groupId("tyt_math", "Köklü sayılar"));
  assert.equal(resolveTopicGroup(db, "tyt_math", "Tamamen yeni etiket"), null);
  assert.equal(resolveTopicGroup(db, "tyt_philosophy", "Mantık"), null);
  assert.equal(resolveTopicGroup(db, "tyt_math", "Mantık"), groupId("tyt_math", "Mantık"));
  assert.equal(resolveTopicGroup(db, "tyt_math", "İPTAL"), null);

  const insertAlias = db.prepare("INSERT INTO topic_aliases (subject_id, group_id, alias, normalized_name) VALUES (?, ?, ?, normalize_topic_label(?))");
  const probability = groupId("tyt_math", "Olasılık");
  db.exec("SAVEPOINT ambiguous_alias");
  try {
    const name = "Çakışan konu";
    insertAlias.run("tyt_math", probability, name, name);
    db.prepare(`
      INSERT INTO topic_groups (subject_id, name, normalized_name, display_order)
      VALUES ('tyt_math', ?, normalize_topic_label(?), 250)
    `).run(name, name);
    assert.equal(resolveTopicGroup(db, "tyt_math", name), null);
  } finally {
    db.exec("ROLLBACK TO ambiguous_alias; RELEASE ambiguous_alias");
  }
  assert.equal(resolveTopicGroup(db, "tyt_math", "Kümeler"), groupId("tyt_math", "Kümeler"));
  assert.throws(() => insertAlias.run("tyt_math", probability, "Mantık", "Mantık"), /ALIAS_MATCHES_GROUP/);

  const first = topicFixtureReport();
  assert.equal(importTytExam(db, first, adminSessionId).status, "imported");
  assert.ok(Number(db.prepare("SELECT count(*) AS n FROM topics WHERE group_id IS NOT NULL").get()?.n) > 0);
  const originalTopics = db.prepare("SELECT * FROM topics ORDER BY id").all();
  const originalIds = new Set(originalTopics.map(row => row.id));
  db.exec(`
    CREATE TEMP TABLE touched_topics (id TEXT NOT NULL);
    CREATE TEMP TRIGGER record_topic_update AFTER UPDATE ON main.topics
      BEGIN INSERT INTO touched_topics VALUES (new.id); END;
  `);
  const second = structuredClone(first);
  second.exam.name = "Topic follow-up";
  second.exam.exam_date = "2026-12-15";
  const freshName = db.prepare(`
    SELECT g.name FROM topic_groups g
    WHERE g.subject_id = 'tyt_math' AND g.normalized_name <> normalize_topic_label('Mantık')
      AND NOT EXISTS (SELECT 1 FROM topics t WHERE t.subject_id = g.subject_id AND t.normalized_name = g.normalized_name)
    ORDER BY g.display_order LIMIT 1
  `).get()?.name as string;
  const mathQuestion = second.questions.find(question => question.subject_id === "tyt_math" && question.correct_answer !== "İPTAL");
  const physicsQuestion = second.questions.find(question => question.subject_id === "tyt_physics");
  assert.ok(mathQuestion && physicsQuestion && freshName);
  const physicsLabel = "Bilinmeyen fizik etiketi";
  mathQuestion.topic_label = freshName;
  physicsQuestion.topic_label = physicsLabel;
  const follow = importTytExam(db, second, adminSessionId);
  assert.equal(follow.status, "imported");
  const topicRow = db.prepare("SELECT id, group_id FROM topics WHERE subject_id = 'tyt_math' AND name = ?").get(freshName) as { id: string; group_id: string };
  assert.equal(topicRow.group_id, groupId("tyt_math", freshName));
  const physicsTopic = db.prepare("SELECT id, group_id FROM topics WHERE subject_id = 'tyt_physics' AND name = ?");
  assert.equal(physicsTopic.get(physicsLabel)?.group_id, null);
  assert.ok(follow.unassigned_topics?.some(topic => topic.name === physicsLabel));
  assert.equal(importTytExam(db, second, adminSessionId).status, "duplicate");
  assert.deepEqual(db.prepare("SELECT * FROM topics ORDER BY id").all().filter(row => originalIds.has(row.id)), originalTopics);
  assert.ok(db.prepare("SELECT id FROM touched_topics").all().every(row => !originalIds.has(row.id)));

  const waves = groupId("tyt_physics", "Dalgalar");
  insertAlias.run("tyt_physics", waves, physicsLabel, physicsLabel);
  const third = structuredClone(second);
  third.exam.name = "Alias must not relabel history";
  third.exam.exam_date = "2026-12-16";
  assert.equal(importTytExam(db, third, adminSessionId).status, "imported");
  assert.equal(physicsTopic.get(physicsLabel)?.group_id, null);
  const beforeRollback = db.prepare("SELECT * FROM topics ORDER BY id").all();
  const bad = structuredClone(third);
  bad.exam.name = "Rollback topic import";
  bad.exam.exam_date = "2026-12-17";
  bad.questions[0].topic_label = "Rollback yeni konu";
  bad.rankings[3].participant_count = 0;
  assert.throws(() => importTytExam(db, bad, adminSessionId));
  assert.deepEqual(db.prepare("SELECT * FROM topics ORDER BY id").all(), beforeRollback);

  const topicQuestion = db.prepare("SELECT id, topic_id FROM exam_questions WHERE topic_id = ? LIMIT 1");
  const originalQuestion = topicQuestion.get(topicRow.id);
  assert.ok(originalQuestion);
  const logic = groupId("tyt_math", "Mantık");
  assert.deepEqual(assignTopicGroup(db, adminSessionId, topicRow.id, logic), {
    status: "assigned", topicId: topicRow.id, groupId: logic,
  });
  assert.deepEqual(topicQuestion.get(topicRow.id), originalQuestion);
  const analysis = readTopicAnalysis(db, null);
  const moved = analysis.topics.find(item => item.id === topicRow.id);
  assert.equal(moved?.groupId, logic);
  assert.ok((moved?.counts.valid ?? 0) > 0);
  const view = buildTopicView(analysis, { subjectId: "tyt_math", query: "", sort: "questions" });
  const destination = view.sections.flatMap(section => section.subjects).flatMap(subject => subject.groups).find(group => group.id === logic);
  assert.ok(destination?.topics.some(item => item.id === topicRow.id));
  assert.throws(() => assignTopicGroup(db, adminSessionId, topicRow.id, waves), /SUBJECT_MISMATCH/);
  assert.throws(() => assignTopicGroup(db, adminSessionId, null, logic), /TOPIC_NOT_FOUND/);

  const physicsTopicId = physicsTopic.get(physicsLabel)?.id as string;
  const findPhysicsAlias = () => readTopicCatalog(db).aliases.find(alias => alias.alias === physicsLabel);
  const originalAlias = findPhysicsAlias();
  assert.ok(originalAlias);
  assignTopicGroup(db, adminSessionId, physicsTopicId, waves);
  assert.equal(findPhysicsAlias()?.id, originalAlias.id, "Assigning a label upserts its existing alias");
  assert.deepEqual(assignTopicGroup(db, adminSessionId, physicsTopicId, null), { status: "unassigned", topicId: physicsTopicId });
  assert.equal(findPhysicsAlias(), undefined);
  assert.equal(physicsTopic.get(physicsLabel)?.group_id, null);

  const pin = db.prepare(`
    INSERT INTO viewer_pins (label, pin_hash, expires_at) VALUES ('Viewer', 'hash', '2099-01-01T00:00:00Z') RETURNING id
  `).get() as { id: string };
  db.prepare("INSERT INTO viewer_sessions (token_hash, pin_id, expires_at) VALUES (?, ?, ?)").run("test-viewer", pin.id, "2099-01-01T00:00:00Z");
  const aliasInput = { aliasId: null, subjectId: "tyt_physics", groupId: waves, aliasText: `  ${physicsLabel.toLocaleUpperCase("tr-TR")}  ` };
  for (const session of [null, "test-viewer", "missing"]) {
    assert.throws(() => assignTopicGroup(db, session, topicRow.id, logic), /ADMIN_REQUIRED/);
    assert.throws(() => persistTopicAlias(db, session, aliasInput), /ADMIN_REQUIRED/);
    assert.throws(() => removeTopicAlias(db, session, originalAlias.id), /ADMIN_REQUIRED/);
  }
  assert.equal(physicsTopic.get(physicsLabel)?.group_id, null);
  const saved = persistTopicAlias(db, adminSessionId, aliasInput);
  assert.equal(saved.status, "saved");
  assert.equal(physicsTopic.get(physicsLabel)?.group_id, waves, "Saving an alias assigns a matching ungrouped topic");
  assert.equal(resolveTopicGroup(db, "tyt_physics", physicsLabel), waves);
  assert.throws(() => persistTopicAlias(db, adminSessionId, { ...aliasInput, aliasText: "Dalgalar" }), /ALIAS_MATCHES_GROUP/);
  assert.throws(() => persistTopicAlias(db, adminSessionId, { ...aliasInput, aliasText: "A\nB" }), /INVALID_ALIAS/);
  assert.throws(() => persistTopicAlias(db, adminSessionId, { ...aliasInput, groupId: logic }), /SUBJECT_MISMATCH/);
  assert.throws(() => persistTopicAlias(db, adminSessionId, { ...aliasInput, groupId: null }), /GROUP_NOT_FOUND/);
  const otherPhysicsGroup = db.prepare("SELECT id FROM topic_groups WHERE subject_id = 'tyt_physics' AND id <> ? LIMIT 1").get(waves)?.id as string;
  assert.throws(() => persistTopicAlias(db, adminSessionId, { ...aliasInput, groupId: otherPhysicsGroup }), /ALIAS_TOPIC_CONFLICT/);
  assert.deepEqual(persistTopicAlias(db, adminSessionId, { ...aliasInput, aliasId: saved.aliasId, aliasText: "Fizik alt başlığı" }), saved);
  assert.equal(resolveTopicGroup(db, "tyt_physics", "Fizik alt başlığı"), waves);

  const reopened = openDatabase(path);
  try {
    const catalogAfterReopen = readTopicCatalog(reopened);
    assert.equal(catalogAfterReopen.groups.length, 154);
    assert.equal(catalogAfterReopen.aliases.length, 261);
    assert.ok(catalogAfterReopen.aliases.some(row => row.id === saved.aliasId && row.alias === "Fizik alt başlığı"));
  } finally {
    reopened.close();
  }
  assert.deepEqual(removeTopicAlias(db, adminSessionId, saved.aliasId), { status: "deleted", aliasId: saved.aliasId });
  assert.throws(() => removeTopicAlias(db, adminSessionId, saved.aliasId), /ALIAS_NOT_FOUND/);
  assert.throws(() => removeTopicAlias(db, adminSessionId, null), /ALIAS_NOT_FOUND/);
  assert.equal(physicsTopic.get(physicsLabel)?.group_id, waves);
});

test("limited exam ranges and cancelled questions do not distort learning totals", t => {
  const { db } = setupTopicDatabase(t);
  const insertExam = (index: number, date: string, rows: { topic: string; group: string | null; correct: string; selected: string | null }[]) => {
    const correct = rows.filter(row => row.correct === "İPTAL" || row.selected === row.correct).length;
    const wrong = rows.filter(row => row.correct !== "İPTAL" && row.selected && row.selected !== row.correct).length;
    const blank = rows.filter(row => row.correct !== "İPTAL" && !row.selected).length;
    const id = `10000000-0000-0000-0000-${String(index + 1).padStart(12, "0")}`;
    db.prepare(`
      INSERT INTO exams (id, exam_type, name, exam_date, total_questions, total_correct, total_wrong, total_blank, total_net)
      VALUES (?, 'TYT', ?, ?, ?, ?, ?, ?, ?)
    `).run(id, `Deneme ${index + 1}`, date, rows.length, correct, wrong, blank, correct - wrong / 4);
    for (const [questionIndex, row] of rows.entries()) {
      const topicId = db.prepare(`
        INSERT INTO topics (subject_id, name, normalized_name, group_id)
        VALUES ('tyt_math', ?, normalize_topic_label(?),
          (SELECT id FROM topic_groups WHERE subject_id = 'tyt_math' AND name = ?))
        ON CONFLICT (subject_id, normalized_name) DO UPDATE SET name = topics.name RETURNING id
      `).get(row.topic, row.topic, row.group)?.id as string;
      db.prepare(`
        INSERT INTO exam_questions (exam_id, question_number, subject_id, topic_id, correct_answer, selected_answer, solution_url)
        VALUES (?, ?, 'tyt_math', ?, ?, ?, ?)
      `).run(id, questionIndex + 1, topicId, row.correct, row.selected, "https://example.com/solution");
    }
    return id;
  };

  const examIds = Array.from({ length: 6 }, (_, index) => {
    const date = `2026-01-${String(Math.max(2, index + 1)).padStart(2, "0")}`;
    const rows: { topic: string; group: string | null; correct: string; selected: string | null }[] = [
      { topic: "Kümeler", group: "Kümeler", correct: "A", selected: index === 0 ? "B" : "A" },
    ];
    if (index < 4) rows.push({ topic: "Yalnız boş", group: "Mantık", correct: "A", selected: null });
    if (index === 0) rows.push({ topic: "İptal etiketi", group: null, correct: "İPTAL", selected: null });
    return insertExam(index, date, rows);
  });
  db.exec(`
    INSERT INTO exams (exam_type, name, exam_date, total_questions, total_correct, total_wrong, total_blank, total_net)
    VALUES ('AYT', 'Excluded', '2026-02-01', 1, 1, 0, 0, 1);
  `);
  const all = readTopicAnalysis(db, null);
  const recent = readTopicAnalysis(db, 5);
  assert.equal(all.examTotal, 6);
  assert.equal(recent.examTotal, 6);
  assert.deepEqual(all.exams.map(exam => exam.id), examIds);
  assert.deepEqual(recent.exams.map(exam => exam.id), examIds.slice(1), "Same-day range cutoff uses the larger exam ID");
  assert.deepEqual(readTopicAnalysis(db, 10), all);
  assert.throws(() => readTopicAnalysis(db, 6), /INVALID_RANGE/);
  const find = (analysis: TopicAnalysis, name: string) => analysis.topics.find(item => item.name === name);
  const sets = find(all, "Kümeler");
  assert.ok(sets);
  assert.equal(sets.counts.valid, 6);
  assert.equal(sets.counts.wrong, 1);
  assert.equal(find(recent, "Kümeler")?.counts.valid, 5);
  assert.equal(find(recent, "Kümeler")?.counts.wrong, 0);
  const cancelled = find(all, "İptal etiketi");
  assert.ok(cancelled);
  assert.equal(cancelled.counts.valid, 0);
  assert.equal(cancelled.counts.cancelled, 1);
  assert.equal(cancelled.groupId, null);
  assert.deepEqual(cancelled.examIds, []);
  const detail = readTopicBreakdown(db, sets.id.toUpperCase(), 5);
  assert.equal(detail.topic?.id, sets.id);
  assert.equal(detail.topic?.groupName, "Kümeler");
  assert.deepEqual(detail.exams.map(exam => exam.id), examIds.slice(1));
  assert.deepEqual(detail.exams[0].questions, [{
    questionNumber: 1, subjectId: "tyt_math", correctAnswer: "A", selectedAnswer: "A", solutionUrl: "https://example.com/solution",
  }]);
  const cancelledDetail = readTopicBreakdown(db, cancelled.id, null);
  assert.equal(cancelledDetail.exams[0]?.metrics.cancelled, 1);
  assert.equal(cancelledDetail.exams[0]?.metrics.exams, 0);
  assert.equal(cancelledDetail.exams[0]?.questions[0].selectedAnswer, null);
  assert.deepEqual(readTopicBreakdown(db, cancelled.id, 5).exams, []);
  assert.deepEqual(readTopicBreakdown(db, "00000000-0000-0000-0000-000000000000", null), { topic: null, exams: [] });
  assert.throws(() => readTopicBreakdown(db, null, null), /TOPIC_NOT_FOUND/);
  assert.throws(() => readTopicBreakdown(db, sets.id, 0), /INVALID_RANGE/);
  const blanks = find(all, "Yalnız boş");
  assert.ok(blanks);
  assert.equal(blanks.counts.valid, 4);
  assert.equal(blanks.counts.blank, 4);
  assert.equal(readPerformance(topicMetrics({ ...blanks.counts, exams: blanks.examIds.length })), "blank");
  assert.equal(buildTopicView(all, { subjectId: "", query: "", sort: "name" }).priority?.metrics.blank, 4);
  assert.equal(buildTopicView(recent, { subjectId: "", query: "", sort: "name" }).priority?.metrics.blank, 3);
  const empty = buildTopicView(all, { subjectId: "tyt_math", query: "", sort: "name" }).sections.flatMap(section => section.subjects).flatMap(subject => subject.groups).find(group => group.name === "Temel kavramlar");
  assert.equal(empty?.reading, "empty");
  assert.equal(all.topics.reduce((sum, item) => sum + item.counts.valid + item.counts.cancelled, 0), 6 + 4 + 1);

  const newer = Array.from({ length: 5 }, (_, index) => insertExam(index + 6, `2026-02-0${index + 1}`, [
    { topic: "Kümeler", group: "Kümeler", correct: "A", selected: "A" },
  ]));
  const lastTen = readTopicAnalysis(db, 10);
  assert.equal(lastTen.examTotal, 11);
  assert.deepEqual(lastTen.exams.map(exam => exam.id), [...examIds.slice(1), ...newer]);
  assert.equal(find(lastTen, "Kümeler")?.counts.wrong, 0);
  assert.equal(readTopicBreakdown(db, sets.id, 10).exams.length, 10);
});
