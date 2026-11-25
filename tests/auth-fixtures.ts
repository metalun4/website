import { randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const fixtureAdminId = "11111111-1111-4111-8111-111111111111";

// Transaction-guard tests use this fixture. Access tests acquire real cookies from login.
export function createAdminFixture(db: DatabaseSync, {
  userId = fixtureAdminId,
  sessionId = randomUUID(),
  expiresAt = new Date(Date.now() + 3_600_000).toISOString(),
  email = `${userId}@example.test`,
}: { userId?: string; sessionId?: string; expiresAt?: string; email?: string } = {}) {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO auth_user(id, name, email, emailVerified, createdAt, updatedAt)
    VALUES (?, 'Fixture', ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING`).run(userId, email, now, now);
  db.prepare(`INSERT INTO auth_session(id, userId, token, expiresAt, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)`).run(sessionId, userId, randomBytes(24).toString("hex"), expiresAt, now, now);
  return sessionId;
}
