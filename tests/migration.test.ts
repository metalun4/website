import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { DatabaseSync } from "node:sqlite";
import { hashSync } from "bcryptjs";
import { writeAdminAccount } from "../src/lib/db/admin-account";
import { openDatabase, openReadOnlyDatabase, SCHEMA_VERSION } from "../src/lib/db/connection";
import { readTopicAnalysis } from "../src/lib/db/topic-analysis";
import { resolveTopicGroup } from "../src/lib/db/topic-groups";
import { readStudyAnalysis } from "../src/lib/db/topic-study";
import { parseTopicAnalysis } from "../src/lib/topic-view";
import { parseStudyAnalysis } from "../src/lib/topic-study-view";

function createFixture(path: string) {
  const stamp = "2026-10-05T10:11:12.123456Z";
  const examId = randomUUID();
  const topicId = randomUUID();
  const groupId = randomUUID();
  const sourceLabel = "Newton İlkeleri";
  const subject = { id: "tyt_physics", name: "Fizik", parent_id: "tyt_science", display_order: 10 };
  const parent = { id: "tyt_science", name: "Fen Bilimleri", parent_id: null, display_order: 9 };
  const group = { id: groupId, subject_id: subject.id, name: "Kuvvet ve hareket", display_order: 1 };
  const topic = { id: topicId, subject_id: subject.id, name: "Newton Yasaları", group_id: groupId, needs_review: false };
  const exam = { id: examId, name: "SQLite Fixture", exam_date: "2026-10-02" };
  const questions = [
    { question_number: 1, correct_answer: "A", selected_answer: "B", source_topic_label: sourceLabel, solution_url: "https://example.com/solution" },
    { question_number: 2, correct_answer: "A", selected_answer: "A", source_topic_label: null, solution_url: null },
    { question_number: 3, correct_answer: "C", selected_answer: null, source_topic_label: topic.name, solution_url: null },
    { question_number: 4, correct_answer: "İPTAL", selected_answer: null, source_topic_label: topic.name, solution_url: null },
  ].map(question => ({ ...question, id: randomUUID(), exam_id: examId, subject_id: subject.id, topic_id: topicId }));
  const tables = {
    subjects: [
      { ...parent, exam_type: "TYT", expected_questions: 0 },
      { ...subject, exam_type: "TYT", expected_questions: 4 },
    ],
    topic_groups: [{ ...group, normalized_name: "kuvvet ve hareket" }],
    topics: [{ ...topic, needs_review: 0, normalized_name: "newton yasaları", created_at: stamp }],
    topic_label_corrections: [{ subject_id: subject.id, source_label: sourceLabel, normalized_source: "newton ilkeleri", canonical_topic_id: topicId }],
    topic_aliases: [{ id: randomUUID(), subject_id: subject.id, group_id: groupId, alias: "Hareket Kanunları", normalized_name: "hareket kanunları", created_at: stamp }],
    topic_group_study: [{ group_id: groupId, completed_on: "2026-10-01", created_at: stamp, updated_at: stamp }],
    exams: [{ ...exam, exam_type: "TYT", institution_name: "Fixture Institute", class_label: null, score: 123.45,
      total_questions: 4, total_correct: 2, total_wrong: 1, total_blank: 1, total_net: 1.75, average_net: 1.53,
      report_generated_at: "2026-10-05T10:11:12.123456", source_pdf_path: null, created_at: stamp }],
    exam_subject_results: [{ exam_id: examId, subject_id: subject.id, result_scope: "direct", question_count: 4,
      correct_count: 2, wrong_count: 1, blank_count: 1, net: 1.75, average_net: 1.53 }],
    exam_rankings: [{ exam_id: examId, scope: "branch", rank: 2, participant_count: 9 }],
    exam_questions: questions,
    viewer_pins: [{ id: randomUUID(), label: "Fixture", pin_hash: randomBytes(32).toString("hex"), expires_at: stamp, revoked: 0, created_at: stamp }],
    login_attempts: [{ key: randomBytes(32).toString("hex"), attempts: 3, window_start: stamp }],
  };
  const admin = {
    id: randomUUID(), email: "fixture@example.test", createdAt: stamp, updatedAt: "2026-10-06T11:12:13.654321Z",
    passwordHash: hashSync(randomBytes(24).toString("hex"), 10),
  };
  const db = openDatabase(path, { seed: false });
  try {
    for (const [table, rows] of Object.entries(tables)) {
      for (const row of rows) {
        const keys = Object.keys(row);
        db.prepare(`INSERT INTO ${table} (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).run(...Object.values(row));
      }
    }
    writeAdminAccount(db, admin, "import");
  } finally { db.close(); }
  return {
    tables, admin,
    topics: {
      exam_total: 1, exams: [exam], subjects: [parent, subject], groups: [group],
      topics: [{ ...topic, valid: 3, correct: 1, wrong: 1, blank: 1, cancelled: 1, exam_ids: [examId] }],
    },
    study: [{
      status: "available", exam_id: examId, exam_date: exam.exam_date, has_study_records: true,
      counts: { cancelled: 1, unmapped: 0, missing_completion: 0, same_day: 0, pre_study: 0, post_study: 3 },
      post_study: { correct: 1, wrong: 1, blank: 1 },
    }],
  };
}

function databaseOperation(operation: "backup" | "restore", source: string, target: string) {
  return spawnSync(process.execPath, ["--import", "tsx", "scripts/database.mjs", operation, source, target], {
    encoding: "utf8", timeout: 20_000,
  });
}

function removeReviewedQuestionSchema(db: DatabaseSync) {
  db.exec(`
    DROP TRIGGER question_reviewed_topic_insert_check;
    DROP TRIGGER question_reviewed_topic_update_check;
    DROP TRIGGER topic_reviewed_subject_update_check;
    DROP INDEX exam_questions_reviewed_topic_idx;
    DROP INDEX exam_questions_effective_topic_idx;
    ALTER TABLE exam_questions DROP COLUMN reviewed_topic_id;
  `);
}

function removeAytSchema(db: DatabaseSync) {
  removeReviewedQuestionSchema(db);
  db.exec(`
    DROP TRIGGER ayt_exam_track_update_check;
    DROP TABLE ayt_exam_rankings;
    DROP TABLE ayt_exam_tracks;
    DROP TABLE ayt_goals;
  `);
}

function priorAppRows(db: DatabaseSync, tableNames: string[]) {
  return tableNames.map(table => {
    const filter = table === "subjects" ? "WHERE exam_type = 'TYT'"
      : table === "topic_groups" || table === "topic_aliases" ? "WHERE subject_id IN (SELECT id FROM subjects WHERE exam_type = 'TYT')"
        : "";
    const rows = db.prepare(`SELECT * FROM ${table} ${filter} ORDER BY rowid`).all();
    if (table !== "exam_questions") return rows;
    return rows.map(({ reviewed_topic_id, ...row }) => {
      assert.equal(reviewed_topic_id ?? null, null);
      return row;
    });
  });
}

test("SQLite backup restores application records and committed WAL data without overwriting", async () => {
  const directory = mkdtempSync(join(tmpdir(), "website-import-"));
  try {
    const target = join(directory, "new.sqlite");
    const snapshot = createFixture(target);
    const { admin } = snapshot;
    const id = admin.id;
    const pin = snapshot.tables.viewer_pins[0];
    const attempts = snapshot.tables.login_attempts[0];
    const backup = join(directory, "first.sqlite");
    const restored = join(directory, "restored.sqlite");
    const walKey = randomBytes(32).toString("hex");
    const writer = openDatabase(target);
    try {
      writer.exec("PRAGMA wal_autocheckpoint = 0");
      const mainFile = readFileSync(target);
      writer.prepare("INSERT INTO login_attempts (key, attempts) VALUES (?, 7)").run(walKey);
      assert.ok(statSync(`${target}-wal`).size > 32, "The committed write occupies WAL frames");
      assert.ok(readFileSync(target).equals(mainFile), "The main database file has not checkpointed the write");
      writer.exec("BEGIN IMMEDIATE");
      writer.prepare("UPDATE login_attempts SET attempts = 8 WHERE key = ?").run(walKey);
      // Each operator command opens its own read-only connection while this writer is active.
      for (const [op, from, to] of [["backup", target, backup], ["restore", backup, restored]] as const) {
        const result = databaseOperation(op, from, to);
        assert.equal(result.status, 0, result.stderr || result.error?.message || `SQLite ${op} failed`);
        const prior = readFileSync(to);
        const refused = databaseOperation(op, from, to);
        assert.equal(refused.status, 1, refused.stderr || refused.error?.message || `SQLite ${op} did not refuse the existing destination`);
        assert.ok(readFileSync(to).equals(prior), `${op} preserves the existing destination`);
        assert.ok(["-wal", "-shm", "-journal"].every(suffix => !existsSync(to + suffix)));
      }
    } finally {
      if (writer.isTransaction) writer.exec("ROLLBACK");
      writer.close();
    }
    const db = openReadOnlyDatabase(restored);
    try {
      assert.equal(db.prepare("SELECT created_at FROM viewer_pins").get()?.created_at, "2026-10-05T10:11:12.123456Z");
      assert.ok(db.prepare("SELECT 1 FROM viewer_pins WHERE id = ? AND pin_hash = ?").get(pin.id, pin.pin_hash), "The PIN hash matches the source");
      assert.equal(db.prepare("SELECT count(*) n FROM auth_user WHERE id=?").get(id)?.n, 1);
      assert.ok(db.prepare("SELECT 1 FROM auth_account WHERE userId = ? AND password = ?").get(id, admin.passwordHash), "The bcrypt hash matches the source");
      const accountTimestamps = db.prepare(`
        SELECT u.createdAt AS userCreatedAt, u.updatedAt AS userUpdatedAt,
          a.createdAt AS accountCreatedAt, a.updatedAt AS accountUpdatedAt
        FROM auth_user u JOIN auth_account a ON a.userId = u.id WHERE u.id = ?
      `).get(id);
      assert.deepEqual({ ...accountTimestamps }, {
        userCreatedAt: "2026-10-05T10:11:12.123456Z", userUpdatedAt: "2026-10-06T11:12:13.654321Z",
        accountCreatedAt: "2026-10-05T10:11:12.123456Z", accountUpdatedAt: "2026-10-06T11:12:13.654321Z",
      });
      assert.equal(db.prepare("SELECT attempts FROM login_attempts WHERE key = ?").get(attempts.key)?.attempts, 3);
      assert.equal(db.prepare("SELECT attempts FROM login_attempts WHERE key = ?").get(walKey)?.attempts, 7);
      assert.equal(db.prepare("SELECT count(*) n FROM viewer_sessions").get()?.n, 0);
      assert.equal(db.prepare("SELECT count(*) n FROM auth_session").get()?.n, 0);

      const examId = snapshot.tables.exams[0].id;
      const correctedQuestion = snapshot.tables.exam_questions[0];
      const corrected = db.prepare(`
        SELECT q.source_topic_label, q.topic_id, t.name, c.canonical_topic_id
        FROM exam_questions q JOIN topics t ON t.id = q.topic_id
        JOIN topic_label_corrections c ON c.subject_id = q.subject_id
          AND c.normalized_source = normalize_topic_label(q.source_topic_label)
        WHERE q.id = ?
      `).get(correctedQuestion.id);
      assert.deepEqual({ ...corrected }, {
        source_topic_label: correctedQuestion.source_topic_label, topic_id: correctedQuestion.topic_id,
        name: "Newton Yasaları", canonical_topic_id: correctedQuestion.topic_id,
      });
      assert.equal(db.prepare("SELECT source_topic_label FROM exam_questions WHERE question_number = 2").get()?.source_topic_label, null);
      assert.equal(db.prepare("SELECT report_generated_at FROM exams WHERE id = ?").get(examId)?.report_generated_at, "2026-10-05T10:11:12.123456");
      assert.equal(db.prepare("SELECT total_net FROM exams WHERE id = ?").get(examId)?.total_net, 1.75);
      assert.equal(db.prepare("SELECT net FROM exam_subject_results WHERE exam_id = ? AND result_scope = 'direct'").get(examId)?.net, 1.75);
      const ranking = db.prepare("SELECT rank, participant_count FROM exam_rankings WHERE exam_id = ? AND scope = 'branch'").get(examId);
      assert.deepEqual({ ...ranking }, { rank: 2, participant_count: 9 });
      assert.equal(resolveTopicGroup(db, "tyt_physics", "Hareket Kanunları"), snapshot.tables.topic_groups[0].id);
      assert.deepEqual(readTopicAnalysis(db, null), parseTopicAnalysis(snapshot.topics));
      assert.deepEqual(readStudyAnalysis(db, examId, false), parseStudyAnalysis(snapshot.study[0], false));
      const detail = readStudyAnalysis(db, examId, true);
      assert.equal(detail.status, "available");
      assert.deepEqual(detail.questions?.map(question => question.bucket), ["post_study", "post_study", "post_study", "cancelled"]);
    } finally { db.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("SQLite upgrades a version-one database in place and preserves every app table", async () => {
  const directory = mkdtempSync(join(tmpdir(), "website-upgrade-"));
  try {
    const target = join(directory, "legacy.sqlite");
    const snapshot = createFixture(target);
    const appRows = (db: DatabaseSync) => priorAppRows(db, Object.keys(snapshot.tables));
    const legacy = openDatabase(target);
    let original;
    try {
      removeAytSchema(legacy);
      legacy.exec(`
        DROP TABLE auth_account;
        DROP TABLE auth_session;
        DROP TABLE auth_verification;
        DROP TABLE auth_user;
        DROP TABLE exam_annotations;
        DROP TABLE tyt_goals;
        PRAGMA application_id = 0;
        PRAGMA user_version = 1;
      `);
      original = appRows(legacy);
    } finally { legacy.close(); }
    const versionOne = openReadOnlyDatabase(target);
    try {
      assert.equal(versionOne.prepare("PRAGMA user_version").get()?.user_version, 1);
      assert.equal(versionOne.prepare("PRAGMA application_id").get()?.application_id, 0);
      assert.equal(versionOne.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'auth_user'").get(), undefined);
    } finally { versionOne.close(); }

    const upgraded = openDatabase(target);
    try {
      assert.equal(upgraded.prepare("PRAGMA user_version").get()?.user_version, SCHEMA_VERSION);
      assert.equal(upgraded.prepare("PRAGMA application_id").get()?.application_id, 0x594b5332);
      assert.equal(upgraded.prepare("SELECT count(*) AS total FROM auth_user").get()?.total, 0);
      assert.deepEqual(appRows(upgraded), original);
      assert.deepEqual(readTopicAnalysis(upgraded, null), parseTopicAnalysis(snapshot.topics));
      assert.deepEqual(readStudyAnalysis(upgraded, snapshot.tables.exams[0].id, false), parseStudyAnalysis(snapshot.study[0], false));
      assert.equal(upgraded.prepare("PRAGMA foreign_key_check").get(), undefined);
    } finally { upgraded.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("SQLite upgrades a version-two database and preserves existing application rows", async () => {
  const directory = mkdtempSync(join(tmpdir(), "website-coach-"));
  try {
    const target = join(directory, "version-two.sqlite");
    const snapshot = createFixture(target);
    const appRows = (db: DatabaseSync) => priorAppRows(db, [...Object.keys(snapshot.tables), "auth_user", "auth_account"]);
    const current = openDatabase(target);
    let original;
    try {
      removeAytSchema(current);
      current.exec(`
        DROP TABLE exam_annotations;
        DROP TABLE tyt_goals;
        PRAGMA user_version = 2;
      `);
      original = appRows(current);
    } finally { current.close(); }

    const upgraded = openDatabase(target);
    try {
      assert.equal(upgraded.prepare("PRAGMA user_version").get()?.user_version, SCHEMA_VERSION);
      assert.deepEqual(appRows(upgraded), original);
      for (const table of ["exam_annotations", "tyt_goals"]) {
        const row = upgraded.prepare(`SELECT strict FROM pragma_table_list WHERE schema = 'main' AND name = '${table}'`).get();
        assert.equal(row?.strict, 1, `${table} is a STRICT table`);
        assert.equal(upgraded.prepare(`SELECT count(*) AS total FROM ${table}`).get()?.total, 0);
      }
      assert.equal(upgraded.prepare("PRAGMA foreign_key_check").get(), undefined);
      assert.deepEqual(readTopicAnalysis(upgraded, null), parseTopicAnalysis(snapshot.topics));
    } finally { upgraded.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("SQLite upgrades version three without changing existing study group IDs or coach records", () => {
  const directory = mkdtempSync(join(tmpdir(), "website-ayt-"));
  try {
    const target = join(directory, "version-three.sqlite");
    const snapshot = createFixture(target);
    const legacy = openDatabase(target);
    let groupId;
    try {
      removeAytSchema(legacy);
      const examId = snapshot.tables.exams[0].id;
      legacy.prepare("INSERT INTO exam_annotations (exam_id, note) VALUES (?, 'Preserve coach note')").run(examId);
      legacy.exec(`
        PRAGMA user_version = 3;
        INSERT INTO tyt_goals (id, target_net) VALUES (1, 110);
        INSERT INTO subjects (id, name, exam_type, display_order) VALUES ('ayt_math', 'Matematik', 'AYT', 5);
      `);
      const group = legacy.prepare(`
        INSERT INTO topic_groups (subject_id, name, normalized_name, display_order)
        VALUES ('ayt_math', 'Temel matematik bilgileri ve sayılar', 'temel matematik bilgileri ve sayılar', 1)
        RETURNING id
      `).get()!;
      groupId = group.id;
      legacy.prepare("INSERT INTO topic_group_study (group_id, completed_on) VALUES (?, '2026-10-01')").run(groupId);
    } finally { legacy.close(); }

    for (const open of [openDatabase, openReadOnlyDatabase]) {
      const upgraded = open(target);
      try {
        assert.equal(upgraded.prepare("PRAGMA user_version").get()?.user_version, SCHEMA_VERSION);
        assert.equal(upgraded.prepare("SELECT note FROM exam_annotations").get()?.note, "Preserve coach note");
        assert.equal(upgraded.prepare("SELECT target_net FROM tyt_goals").get()?.target_net, 110);
        assert.equal(upgraded.prepare(`
          SELECT count(*) AS count FROM topic_groups g JOIN subjects s ON s.id = g.subject_id WHERE s.exam_type = 'AYT'
        `).get()?.count, 189);
        assert.equal(resolveTopicGroup(upgraded, "ayt_math", "Sayı Kümeleri"), groupId);
        assert.equal(upgraded.prepare("SELECT completed_on FROM topic_group_study WHERE group_id = ?").get(groupId)?.completed_on, "2026-10-01");
        assert.equal(upgraded.prepare("PRAGMA foreign_key_check").get(), undefined);
      } finally { upgraded.close(); }
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("SQLite upgrades version four without changing imported question records", () => {
  const directory = mkdtempSync(join(tmpdir(), "website-reviewed-topics-"));
  try {
    const target = join(directory, "version-four.sqlite");
    const snapshot = createFixture(target);
    const legacy = openDatabase(target);
    try {
      removeReviewedQuestionSchema(legacy);
      legacy.exec("PRAGMA user_version = 4");
    } finally { legacy.close(); }

    const upgraded = openDatabase(target);
    try {
      assert.equal(upgraded.prepare("PRAGMA user_version").get()?.user_version, SCHEMA_VERSION);
      const questions = upgraded.prepare("SELECT * FROM exam_questions ORDER BY question_number").all();
      assert.deepEqual(questions.map(question => ({ ...question })), snapshot.tables.exam_questions.map(question => ({ ...question, reviewed_topic_id: null })));
      assert.equal(upgraded.prepare("PRAGMA foreign_key_check").get(), undefined);
    } finally { upgraded.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
