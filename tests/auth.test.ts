import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { hash as bcrypt } from "bcryptjs";
import { hashPassword } from "better-auth/crypto";
import { createAdminAuth } from "../src/lib/admin-auth";
import { hash } from "../src/lib/auth-config";
import { readAdminPasswordHash, writeAdminAccount } from "../src/lib/db/admin-account";
import { assertAdminSession, revokeAdminSession } from "../src/lib/db/admin-session";
import { openDatabase, transaction } from "../src/lib/db/connection";
import { consumeLoginAttempt } from "../src/lib/db/login-attempts";
import { createViewerPin, createViewerSession, hasViewerSession, revokeViewerPin } from "../src/lib/db/viewer-access";
import { createAdminFixture, fixtureAdminId } from "./auth-fixtures";

const email = "admin@example.test";
const password = "confirmed-fixture-password";

function env(t: TestContext, key: string, value: string) {
  const previous = process.env[key];
  process.env[key] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
}

function authFixture(t: TestContext) {
  env(t, "ADMIN_USER_ID", fixtureAdminId);
  const directory = mkdtempSync(join(tmpdir(), "yks-auth-test-"));
  const path = join(directory, "auth.sqlite");
  const db = openDatabase(path, { seed: false });
  const authDb = openDatabase(path, { seed: false });
  t.after(() => {
    authDb.close();
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const auth = createAdminAuth(authDb, {
    adminId: fixtureAdminId,
    baseURL: "http://localhost:3000",
    secret: randomBytes(32).toString("hex"),
    secureCookies: true,
  }, db);
  return { auth, db };
}

function adminRequest(headers: Headers) {
  const cookie = headers.getSetCookie().find(value => value.startsWith("__Secure-better-auth.session_token="));
  assert.ok(cookie, "Expected the signed Better Auth session cookie");
  return new Headers({ cookie: cookie.split(";", 1)[0] });
}

test("Better Auth verifies an imported administrator, upgrades bcrypt, and enforces the fixed persisted session", async t => {
  const { auth, db } = authFixture(t);
  const bcryptHash = await bcrypt(password, 4);
  transaction(db, () => writeAdminAccount(db, {
    id: fixtureAdminId, email: "Admin@example.test", passwordHash: bcryptHash,
    createdAt: "2021-02-28T15:20:30.000001+00:00", updatedAt: "2021-02-28T15:20:30.000002+00:00",
  }, "import"));
  assert.equal(db.prepare("SELECT createdAt FROM auth_user").get()?.createdAt, "2021-02-28T15:20:30.000001Z");
  assert.ok(!await auth.signIn(new Headers(), email, "incorrect"));
  assert.ok(readAdminPasswordHash(db, fixtureAdminId) === bcryptHash, "A failed login leaves the stored hash intact");

  const signedIn = await auth.signIn(new Headers(), "ADMIN@EXAMPLE.TEST", password);
  assert.ok(signedIn);
  assert.ok(readAdminPasswordHash(db, fixtureAdminId) !== bcryptHash, "A successful legacy login upgrades the hash");
  const request = adminRequest(signedIn.headers);
  const current = await auth.read(request);
  assert.ok(current);
  assert.deepEqual(Object.keys(current).sort(), ["role", "sessionId"]);
  const getSession = () => db.prepare("SELECT userId, createdAt, updatedAt, expiresAt FROM auth_session WHERE id = ?").get(current.sessionId);
  const first = getSession();
  assert.ok(first);
  assert.equal(first.userId, fixtureAdminId);
  assert.ok(Math.abs(Date.parse(String(first.expiresAt)) - Date.parse(String(first.createdAt)) - 43_200_000) < 1000);
  assert.doesNotThrow(() => transaction(db, () => assertAdminSession(db, current.sessionId)));
  assert.deepEqual(await auth.read(request), current);
  assert.deepEqual(getSession(), first);

  const replaced = await auth.signIn(request, email, password);
  assert.ok(replaced, "Native password login works after the upgrade");
  assert.ok(!await auth.read(request), "The earlier session was replaced");
  const newRequest = adminRequest(replaced.headers);
  const live = await auth.read(newRequest);
  assert.ok(live);
  db.prepare("UPDATE auth_session SET expiresAt = ? WHERE id = ?").run(new Date(Date.now() - 1000).toISOString(), live.sessionId);
  assert.ok(!await auth.read(newRequest), "An expired database session cannot be read");
  assert.throws(() => transaction(db, () => assertAdminSession(db, live.sessionId)), /ADMIN_REQUIRED/);

  const retry = await auth.signIn(new Headers(), email, password);
  assert.ok(retry);
  const retryRequest = adminRequest(retry.headers);
  const retrySessionId = await auth.readSessionId(retryRequest);
  assert.ok(retrySessionId);
  transaction(db, () => revokeAdminSession(db, retrySessionId, fixtureAdminId));
  assert.ok(!await auth.read(retryRequest), "A revoked signed cookie cannot be replayed");
});

test("bcrypt inputs at and beyond 72 UTF-8 bytes retain the legacy verification semantics", async t => {
  const { auth, db } = authFixture(t);
  const prefix = "ç".repeat(36);
  const extended = `${prefix}-legacy-suffix`;
  const bcryptHash = await bcrypt(prefix, 4);
  transaction(db, () => writeAdminAccount(db, { id: fixtureAdminId, email, passwordHash: bcryptHash }, "import"));
  assert.equal(Buffer.byteLength(prefix), 72);
  assert.ok(await auth.signIn(new Headers(), email, prefix));
  assert.ok(await auth.signIn(new Headers(), email, extended));
  assert.ok(readAdminPasswordHash(db, fixtureAdminId) === bcryptHash, "Both accepted inputs leave the bcrypt hash in place");
});

test("a password reset racing sign-in cannot be overwritten or mint a usable stale session", async t => {
  const { auth, db } = authFixture(t);
  const bcryptHash = await bcrypt(password, 4);
  const replacement = "replacement-fixture-password";
  const replacementHash = await hashPassword(replacement);
  transaction(db, () => writeAdminAccount(db, { id: fixtureAdminId, email, passwordHash: bcryptHash }, "import"));
  db.exec("CREATE TABLE reset_test_password (password TEXT NOT NULL) STRICT");
  db.prepare("INSERT INTO reset_test_password VALUES (?)").run(replacementHash);
  // Model a reset in the interval after credential verification and before returning the cookie.
  db.exec(`CREATE TRIGGER reset_during_login AFTER INSERT ON auth_session BEGIN
    UPDATE auth_account SET password = (SELECT password FROM reset_test_password) WHERE userId = NEW.userId;
    DELETE FROM auth_session WHERE userId = NEW.userId AND id <> NEW.id;
  END`);
  assert.ok(!await auth.signIn(new Headers(), email, password), "The verified credential changed during sign-in");
  assert.equal(db.prepare("SELECT count(*) AS n FROM auth_session").get()?.n, 0);
  assert.ok(readAdminPasswordHash(db, fixtureAdminId) === replacementHash, "The newer credential remains in place");
  db.exec("DROP TRIGGER reset_during_login; DROP TABLE reset_test_password;");
  const signedIn = await auth.signIn(new Headers(), email, replacement);
  assert.ok(signedIn);
  const request = adminRequest(signedIn.headers);
  assert.ok(await auth.read(request));
  transaction(db, () => writeAdminAccount(db, { id: fixtureAdminId, email, passwordHash: replacementHash }, "provision"));
  assert.ok(!await auth.read(request), "Offline provisioning revokes all prior administrator sessions");
});

test("a confirmed identity other than ADMIN_USER_ID cannot get an administrator session", async t => {
  const { auth, db } = authFixture(t);
  const otherId = randomUUID();
  const passwordHash = await hashPassword(password);
  transaction(db, () => writeAdminAccount(db, { id: otherId, email, passwordHash }, "provision"));
  assert.ok(!await auth.signIn(new Headers(), email, password));
  assert.equal(db.prepare("SELECT count(*) AS n FROM auth_session").get()?.n, 0);
  const wrongSession = createAdminFixture(db, { userId: otherId });
  assert.throws(() => transaction(db, () => assertAdminSession(db, wrongSession)), /ADMIN_REQUIRED/);
});

test("PIN creation and revocation require a live administrator and preserve instant precision", t => {
  env(t, "ADMIN_USER_ID", fixtureAdminId);
  env(t, "SESSION_SECRET", randomBytes(32).toString("hex"));
  const db = openDatabase(":memory:", { seed: false });
  t.after(() => db.close());
  const admin = createAdminFixture(db);
  const { pin } = createViewerPin(db, admin, "Fixture PIN", 1);
  const pinHash = hash(`pin:${pin}`);
  const first = hash("first-fixture-token"), second = hash("second-fixture-token");
  const pinId = String(db.prepare("SELECT id FROM viewer_pins").get()?.id);
  const boundary = new Date("2026-11-25T10:00:00.000Z");
  db.prepare("UPDATE viewer_pins SET expires_at = ?").run("2026-11-25T10:00:00.000001Z");
  assert.ok(createViewerSession(db, pinHash, first, { now: boundary }));
  assert.ok(createViewerSession(db, pinHash, second, { previousViewerHash: first, now: boundary }));
  assert.ok(!hasViewerSession(db, first, boundary));
  assert.ok(hasViewerSession(db, second, boundary));
  assert.ok(!hasViewerSession(db, second, new Date(boundary.getTime() + 1)));
  assert.throws(() => revokeViewerPin(db, randomUUID(), pinId), /ADMIN_REQUIRED/);
  assert.ok(hasViewerSession(db, second, boundary));
  revokeViewerPin(db, admin, pinId);
  assert.ok(!hasViewerSession(db, second, boundary));
  assert.ok(!createViewerSession(db, pinHash, first, { now: boundary }));
  assert.equal(db.prepare("SELECT count(*) AS n FROM viewer_sessions").get()?.n, 0);
});

test("the SQLite throttle uses one global window and only a configured trusted ingress address", t => {
  env(t, "SESSION_SECRET", randomBytes(32).toString("hex"));
  env(t, "TRUST_PROXY_CLIENT_IP", "0");
  const db = openDatabase(":memory:", { seed: false });
  t.after(() => db.close());
  const now = new Date("2026-11-25T10:00:00.000Z");
  const getCount = (bucket: string) => db.prepare("SELECT attempts FROM login_attempts WHERE key = ?").get(hash(bucket))?.attempts;
  const request = new Headers({ "x-real-ip": "192.0.2.1", "x-forwarded-for": "192.0.2.2", "x-client-ip": "192.0.2.3" });
  assert.ok(consumeLoginAttempt(db, request, now));
  assert.equal(getCount("login:192.0.2.1"), undefined);
  assert.equal(getCount("login:global"), 1);
  process.env.TRUST_PROXY_CLIENT_IP = "1";
  for (let call = 0; call < 10; call++) assert.ok(consumeLoginAttempt(db, request, now));
  assert.ok(!consumeLoginAttempt(db, request, now));
  assert.equal(getCount("login:192.0.2.1"), 11);
  assert.equal(getCount("login:192.0.2.2"), undefined);
  assert.equal(getCount("login:192.0.2.3"), undefined);
  assert.equal(getCount("login:global"), 11);
  assert.ok(consumeLoginAttempt(db, new Headers({ "x-real-ip": "192.0.2.1, 192.0.2.2" }), now));
  db.prepare("UPDATE login_attempts SET attempts = 300 WHERE key = ?").run(hash("login:global"));
  const other = new Headers({ "x-real-ip": "192.0.2.4" });
  assert.ok(!consumeLoginAttempt(db, other, now));
  assert.ok(consumeLoginAttempt(db, other, new Date(now.getTime() + 15 * 60 * 1000)), "The window resets at exactly 15 minutes");
  assert.equal(getCount("login:global"), 1);
  assert.equal(getCount("login:192.0.2.1"), undefined);
  assert.equal(getCount("login:192.0.2.4"), 1);
});
