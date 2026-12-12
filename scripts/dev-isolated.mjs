// npm run dev:isolated — http://127.0.0.1:3457, with a disposable SQLite file.
// Seeded only from repository goldens. For state QA, stdin accepts
// fail-detail on/off, empty on/off, and shutdown.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { createAdminAuth } from "../src/lib/admin-auth.ts";
import { hash } from "../src/lib/auth-config.ts";
import { transaction } from "../src/lib/db/connection.ts";
import { importTytExam } from "../src/lib/db/exam-import.ts";
import { createViewerSession } from "../src/lib/db/viewer-access.ts";
import { createIsolatedAdapter, isolatedAdmin } from "./isolated-adapter.mjs";

const origin = "http://127.0.0.1:3457";
const isolated = await createIsolatedAdapter(origin);
const { db, env } = isolated;
const viewer = randomBytes(32).toString("hex");
const pinHash = hash("pin:1234567890", env.SESSION_SECRET);
const pin = randomUUID();
process.env.ADMIN_USER_ID = env.ADMIN_USER_ID;
db.prepare("INSERT INTO viewer_pins (id, label, pin_hash, expires_at, created_at) VALUES (?, 'Yerel izleyici', ?, ?, ?)")
  .run(pin, pinHash, new Date(Date.now() + 7 * 86_400_000).toISOString(), new Date().toISOString());
createViewerSession(db, pinHash, hash(viewer, env.SESSION_SECRET));
const auth = createAdminAuth(db, { adminId: env.ADMIN_USER_ID, baseURL: origin, secret: env.BETTER_AUTH_SECRET, secureCookies: false });
const signedIn = await auth.signIn(new Headers(), isolatedAdmin.email, isolatedAdmin.password);
const adminCookie = signedIn?.headers.getSetCookie().find(value => value.startsWith("better-auth.session_token="))?.split(";", 1)[0];
const admin = adminCookie && await auth.read(new Headers({ cookie: adminCookie }));
if (!admin) throw new Error("Isolated administrator fixture could not sign in.");
const goldens = JSON.parse(await readFile("tests/fixtures/tyt/goldens.json", "utf8"));
const examIds = [];
for (let i = 0; i < 8; i++) {
  const source = structuredClone(goldens[i % goldens.length]);
  delete source.file; delete source.sha256;
  source.warnings = [];
  source.exam.name = `${source.exam.name} · Yerel örnek ${i + 1}`;
  source.exam.exam_date = new Date(Date.UTC(2026, 8, 4 + i * 7)).toISOString().slice(0, 10);
  source.exam.report_generated_at = null;
  // Cancelled and unmapped cases stay local. The golden subject totals are
  // recomputed below so the official results still credit cancellations.
  if (i === 3) { const q = source.questions.find(q => q.subject_id === "tyt_math"); q.correct_answer = "İPTAL"; q.selected_answer = null; q.topic_label = "İPTAL"; }
  if (i === 0) source.questions.find(q => q.subject_id === "tyt_physics").topic_label = "Tek gözlem: Fizikte ölçüm";
  if (i === 6) source.questions.find(q => q.subject_id === "tyt_turkish").topic_label = "Birleşik konu etiketi";
  const direct = source.subjects.filter(row => row.result_scope === "direct");
  for (const row of direct) {
    const questions = source.questions.filter(q => q.subject_id === row.subject_id);
    row.correct_count = questions.filter(q => q.correct_answer === "İPTAL" || q.selected_answer === q.correct_answer).length;
    row.wrong_count = questions.filter(q => q.correct_answer !== "İPTAL" && q.selected_answer && q.selected_answer !== q.correct_answer).length;
    row.blank_count = questions.length - row.correct_count - row.wrong_count;
    row.net = row.correct_count - row.wrong_count / 4;
  }
  const children = { tyt_social: ["tyt_history","tyt_geography","tyt_philosophy","tyt_religion"], tyt_math: ["tyt_math","tyt_geometry"], tyt_science: ["tyt_physics","tyt_chemistry","tyt_biology"] };
  for (const row of source.subjects.filter(row => row.result_scope === "aggregate")) {
    const parts = direct.filter(part => children[row.subject_id].includes(part.subject_id));
    for (const field of ["correct_count","wrong_count","blank_count","net"]) row[field] = parts.reduce((sum, part) => sum + part[field], 0);
  }
  for (const [field, resultField] of [["total_correct","correct_count"],["total_wrong","wrong_count"],["total_blank","blank_count"],["total_net","net"]]) source.exam[field] = direct.reduce((sum,row) => sum + row[resultField], 0);
  const result = importTytExam(db, source, admin.sessionId);
  if (result.status !== "imported") throw new Error(`Local seed rejected: ${result.status}`);
  examIds.push(result.exam_id);
}
// Exercise a single-exam observation mapped to a real group without changing
// the import pipeline's ambiguity rules for production.
db.exec("UPDATE topics SET group_id = (SELECT id FROM topic_groups WHERE subject_id = 'tyt_physics' AND name = 'Fizik bilimine giriş') WHERE name = 'Tek gözlem: Fizikte ölçüm'");
const single = db.prepare("SELECT group_id FROM topics WHERE name = 'Tek gözlem: Fizikte ölçüm'").get();
if (!single?.group_id) throw new Error("Single-observation seed must belong to a curriculum group");
const preview = { origin, adminCookie, viewerCookie: `yks_viewer_session=${viewer}`, examIds };
await mkdir(".impeccable/review", { recursive: true });
await writeFile(".impeccable/review/isolated-session.json", JSON.stringify(preview, null, 2), { mode: 0o600 });
console.log(`ISOLATED_READY ${origin}\n8 TYT exams seeded. Isolated browser credentials are in .impeccable/review/isolated-session.json.`);
let empty = false;
let failedDetail = false;
let commandQueue = Promise.resolve();
function control(command) {
  if (command === "fail-detail on" || command === "fail-detail off") {
    const enabled = command === "fail-detail on";
    if (enabled === failedDetail) return;
    db.exec(enabled ? "ALTER TABLE exam_questions RENAME TO isolated_exam_questions" : "ALTER TABLE isolated_exam_questions RENAME TO exam_questions");
    failedDetail = enabled;
  } else if (command === "empty on" || command === "empty off") {
    const enabled = command === "empty on";
    if (enabled === empty) return;
    transaction(db, () => db.exec(enabled
      ? "ALTER TABLE exams RENAME TO isolated_exams; CREATE TABLE exams AS SELECT * FROM isolated_exams WHERE 0;"
      : "DROP TABLE exams; ALTER TABLE isolated_exams RENAME TO exams;"));
    empty = enabled;
  } else throw new Error("Unsupported isolated state command");
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", chunk => {
  commandQueue = commandQueue.then(async () => {
    for (const command of chunk.trim().split(/\r?\n/)) {
      if (command === "shutdown") { await close(); return; }
      control(command);
      console.log(`ISOLATED_STATE ${command}`);
    }
  }).catch(error => console.error("Isolated QA command failed:", error.message));
});
const childEnv = { ...process.env, ...env, YKS_ISOLATED: "1" };
const child = spawn(process.execPath, ["--import", "./scripts/without-dotenv.mjs", "node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3457"],
  { env: childEnv, stdio: "inherit", windowsHide: true });
let closing;
function close() {
  return closing ??= (async () => {
    process.stdin.pause();
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      if (process.platform === "win32" && child.pid) {
        // Terminate the process tree so Next's grandchild start-server.js releases port 3457 and SQLite handles.
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      } else {
        child.kill();
      }
      await exited;
    }
    await rm(".impeccable/review/isolated-session.json", { force: true });
    await isolated.close();
  })();
}
process.on("SIGINT", () => { void close(); });
process.on("SIGTERM", () => { void close(); });
child.on("exit", async code => { await close(); process.exitCode = code ?? 0; });
