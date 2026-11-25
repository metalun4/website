import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isUuid } from "../auth-config";

export function isLegacyPasswordHash(hash: string) {
  return /^\$2[aby]\$(?:0[4-9]|[12][0-9]|3[01])\$[./A-Za-z0-9]{53}$/.test(hash);
}

type AdminAccount = { id: string; email: string; passwordHash: string; createdAt?: string; updatedAt?: string };

function normalizeTimestamp(value: string | undefined, fallback: string) {
  if (value === undefined) return fallback;
  const utc = value.replace(/\+00(?::00)?$/, "Z");
  const date = new Date(utc);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(utc) ||
      !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== utc.slice(0, 19)) {
    throw new Error("Invalid administrator timestamp.");
  }
  return utc;
}

export function normalizeAdminEmail(value: string) {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^(?!\.)(?!.*\.\.)[a-z0-9_'+.\-]*[a-z0-9_+\-]@(?:[a-z0-9][a-z0-9\-]*\.)+[a-z]{2,}$/.test(email)) {
    throw new Error("Invalid administrator email address.");
  }
  return email;
}

// Callers own the transaction, including import transactions that also write app data.
export function writeAdminAccount(db: DatabaseSync, account: AdminAccount, mode: "import" | "provision") {
  if (!isUuid(account.id)) throw new Error("Invalid administrator ID.");
  const id = account.id.toLowerCase();
  const email = normalizeAdminEmail(account.email);
  const validHash = mode === "import"
    ? isLegacyPasswordHash(account.passwordHash)
    : /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(account.passwordHash);
  if (!validHash) throw new Error("Invalid administrator password hash.");
  if (db.prepare("SELECT 1 FROM auth_user WHERE id <> ? OR ? = 'import' LIMIT 1").get(id, mode)) {
    throw new Error("Database already contains a different administrator identity or an imported account.");
  }

  const now = new Date().toISOString();
  const createdAt = normalizeTimestamp(account.createdAt, now);
  const updatedAt = normalizeTimestamp(account.updatedAt, now);
  db.prepare(`INSERT INTO auth_user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, 'Yönetici', ?, 1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET email = excluded.email, emailVerified = 1, updatedAt = excluded.updatedAt`
  ).run(id, email, createdAt, updatedAt);
  db.prepare(`INSERT INTO auth_account (id, accountId, providerId, userId, password, createdAt, updatedAt)
    VALUES (?, ?, 'credential', ?, ?, ?, ?)
    ON CONFLICT(providerId, accountId) DO UPDATE SET password = excluded.password, updatedAt = excluded.updatedAt`
  ).run(randomUUID(), id, id, account.passwordHash, createdAt, updatedAt);
  if (mode === "provision") db.prepare("DELETE FROM auth_session WHERE userId = ?").run(id);
}

export function readAdminPasswordHash(db: DatabaseSync, adminId: string): string | null {
  const account = db.prepare(`SELECT password FROM auth_account
    WHERE userId = ? AND accountId = ? AND providerId = 'credential'`).get(adminId, adminId);
  return typeof account?.password === "string" ? account.password : null;
}

export function upgradeAdminPasswordHash(db: DatabaseSync, adminId: string, previous: string, upgraded: string) {
  db.prepare(`UPDATE auth_account SET password = ?, updatedAt = ?
    WHERE userId = ? AND accountId = ? AND providerId = 'credential' AND password = ?`
  ).run(upgraded, new Date().toISOString(), adminId, adminId, previous);
}
