import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizeTopic, timestampParts } from "../exam-import/normalize";
import { seedAytCurriculum, seedCurriculum } from "./seed";

const migrations = ["001-app.sql", "002-auth.sql", "003-coach-context.sql", "004-ayt.sql", "005-reviewed-question-topics.sql"];
export const SCHEMA_VERSION = migrations.length;
const applicationId = 0x594b5332; // YKS2
const examTables = [
  "viewer_pins", "viewer_sessions", "login_attempts", "exams", "subjects", "topic_groups", "topics", "topic_aliases",
  "topic_label_corrections", "exam_questions", "exam_subject_results", "exam_rankings", "topic_group_study",
];
const authTables = ["auth_user", "auth_account", "auth_session", "auth_verification"];
// Added by migration 3. Version 1 and 2 databases are upgraded in place, so they must not require these tables yet.
const coachContextTables = ["exam_annotations", "tyt_goals"];
const aytTables = ["ayt_exam_tracks", "ayt_exam_rankings", "ayt_goals"];
const appDatabase = globalThis as typeof globalThis & { yksDatabase?: DatabaseSync };
const controlChars = /\p{Cc}/u;

function connect(path: string, readOnly: boolean) {
  const db = new DatabaseSync(path, { readOnly, enableForeignKeyConstraints: true, timeout: 5000 });
  db.function("random_uuid", () => randomUUID());
  db.function("is_uuid", { deterministic: true }, value => Number(typeof value === "string" && value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)));
  db.function("normalize_topic_label", { deterministic: true }, value => typeof value === "string" ? normalizeTopic(value) : null);
  db.function("no_control_chars", { deterministic: true }, value => Number(typeof value === "string" && !controlChars.test(value)));
  db.function("valid_solution_url", { deterministic: true }, value => Number(typeof value === "string" && !controlChars.test(value) &&
    /^https?:\/\/[^/@\s]+(?:[/?#]|$)/u.test(value)));
  db.function("is_report_timestamp", { deterministic: true }, value => Number(timestampParts(value) !== null));
  db.function("instant_key", { deterministic: true }, value => {
    if (typeof value !== "string" || !value.endsWith("Z")) return null;
    const parts = timestampParts(value.slice(0, -1));
    return parts ? `${parts[1]}T${parts[2]}.${(parts[3] ?? "").padEnd(6, "0")}Z` : null;
  });
  return db;
}

function runTransaction<T>(db: DatabaseSync, begin: string, operation: () => T): T {
  db.exec(begin);
  try {
    const result = operation();
    if (result && typeof (result as { then?: unknown }).then === "function") {
      throw new TypeError("SQLite transactions must be synchronous.");
    }
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

export function transaction<T>(db: DatabaseSync, operation: () => T): T {
  return runTransaction(db, "BEGIN IMMEDIATE", operation);
}

export function readTransaction<T>(db: DatabaseSync, operation: () => T): T {
  if (db.isTransaction) return operation();
  return runTransaction(db, "BEGIN DEFERRED", operation);
}

function verifySchema(db: DatabaseSync, allowEmpty: boolean) {
  return readTransaction(db, () => {
    const { application_id: id, user_version: version } = db.prepare(`
      SELECT application_id, user_version FROM pragma_application_id(), pragma_user_version()
    `).get() as { application_id: number; user_version: number };
    if (id === 0 && version === 0 && allowEmpty && !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) return 0;
    if (id === applicationId && version > migrations.length) throw new Error("SQLite schema is newer than this application.");
    if (version >= 1 && version <= migrations.length && (id === applicationId || (id === 0 && version === 1))) {
      const tables = new Set(db.prepare(`
        SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND strict = 1
      `).all().map(row => row.name));
      const required = [
        ...examTables,
        ...(version >= 2 ? authTables : []),
        ...(version >= 3 ? coachContextTables : []),
        ...(version >= 4 ? aytTables : []),
      ];
      const hasReviewedTopic = version < 5 || db.prepare(`
        SELECT 1 FROM pragma_table_info('exam_questions') WHERE name = 'reviewed_topic_id'
      `).get() !== undefined;
      if (hasReviewedTopic && required.every(table => tables.has(table))) return version;
    }
    throw new Error("File is not a website SQLite database.");
  });
}

function migrate(db: DatabaseSync, version: number, seed: boolean) {
  if (version === migrations.length) return;
  transaction(db, () => {
    const previous = verifySchema(db, true);
    if (previous === migrations.length) return;
    for (const file of migrations.slice(previous)) {
      db.exec(readFileSync(join(process.cwd(), "db", "migrations", file), "utf8"));
    }
    if (previous === 0 && seed) seedCurriculum(db);
    if (previous < 4 && seed) seedAytCurriculum(db);
    db.exec(`PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${migrations.length};`);
  });
}

function createPrivateDatabaseFile(path: string) {
  mkdirSync(/* turbopackIgnore: true */ dirname(path), { recursive: true, mode: 0o700 });
  let fd: number;
  try {
    fd = openSync(/* turbopackIgnore: true */ path, "wx", 0o600);
  } catch (error) {
    if (!(error instanceof Error) || (error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return false;
  }
  closeSync(fd);
  return true;
}

export function openDatabase(path: string, options: { seed?: boolean } = {}): DatabaseSync {
  if (path !== ":memory:" && (existsSync(/* turbopackIgnore: true */ path) || !createPrivateDatabaseFile(path))) {
    // Reading the header first keeps a rejected file out of a write connection.
    const probe = connect(path, true);
    try { verifySchema(probe, true); } finally { probe.close(); }
  }
  const db = connect(path, false);
  try {
    const version = verifySchema(db, true);
    const mode = db.prepare("PRAGMA journal_mode = WAL").get()?.journal_mode;
    if (path !== ":memory:" && mode !== "wal") throw new Error("SQLite could not enable WAL journaling.");
    db.exec("PRAGMA synchronous = FULL");
    migrate(db, version, options.seed !== false);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function openReadOnlyDatabase(path: string): DatabaseSync {
  const db = connect(path, true);
  try {
    verifySchema(db, false);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function getDatabase(): DatabaseSync {
  if (appDatabase.yksDatabase) return appDatabase.yksDatabase;
  const path = resolve(/* turbopackIgnore: true */ process.env.SQLITE_DB_PATH ?? "data/website.sqlite");
  if (process.env.NODE_ENV === "production" && !existsSync(/* turbopackIgnore: true */ path)) {
    throw new Error("SQLite veritabanı henüz oluşturulmadı.");
  }
  appDatabase.yksDatabase = openDatabase(path);
  return appDatabase.yksDatabase;
}
