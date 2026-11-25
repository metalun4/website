import type { DatabaseSync } from "node:sqlite";
import { isIP } from "node:net";
import { hash } from "../auth-config";
import { transaction } from "./connection";

const WINDOW_MS = 15 * 60 * 1000;

function clearExpired(db: DatabaseSync, now: Date) {
  db.prepare("DELETE FROM login_attempts WHERE instant_key(window_start) <= instant_key(?)")
    .run(new Date(now.getTime() - WINDOW_MS).toISOString());
  db.prepare("DELETE FROM viewer_sessions WHERE instant_key(expires_at) <= instant_key(?)").run(now.toISOString());
  db.prepare("DELETE FROM auth_session WHERE expiresAt <= ?").run(now.toISOString());
}

function increment(db: DatabaseSync, key: string, maxAttempts: number, now: Date) {
  const row = db.prepare(`INSERT INTO login_attempts (key, attempts, window_start) VALUES (?, 1, ?)
    ON CONFLICT (key) DO UPDATE SET attempts = login_attempts.attempts + 1 WHERE login_attempts.attempts <= ?
    RETURNING attempts`).get(key, now.toISOString(), maxAttempts);
  return !!row && Number(row.attempts) <= maxAttempts;
}

export function consumeAttempt(db: DatabaseSync, key: string, maxAttempts: number, now = new Date()) {
  return transaction(db, () => {
    clearExpired(db, now);
    return increment(db, key, maxAttempts, now);
  });
}

export function consumeLoginAttempt(db: DatabaseSync, request: Headers, now = new Date()) {
  // This header is accepted only with an ingress that overwrites it and is the app's sole entry point.
  const candidate = process.env.TRUST_PROXY_CLIENT_IP === "1" ? request.get("x-real-ip") : null;
  const ip = candidate && isIP(candidate) ? candidate : null;
  return transaction(db, () => {
    clearExpired(db, now);
    if (ip && !increment(db, hash(`login:${ip}`), 10, now)) return false;
    return increment(db, hash("login:global"), 300, now);
  });
}
