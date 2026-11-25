import type { DatabaseSync } from "node:sqlite";
import { adminUserId } from "../auth-config";

export function assertAdminSession(db: DatabaseSync, sessionId: string | null) {
  const userId = adminUserId();
  if (!userId || !sessionId || !db.prepare(`SELECT 1 FROM auth_session AS s
    JOIN auth_user AS u ON u.id = s.userId
    WHERE s.id = ? AND s.userId = ? AND s.expiresAt > ? AND u.emailVerified = 1`
  ).get(sessionId, userId, new Date().toISOString())) throw new Error("ADMIN_REQUIRED");
}

export function revokeAdminSession(db: DatabaseSync, sessionId: string, adminId: string) {
  const activeSession = "id = ? AND userId = ? AND expiresAt > ?";
  const expiresAfter = new Date().toISOString();
  const result = db.prepare(`DELETE FROM auth_session WHERE ${activeSession}`).run(sessionId, adminId, expiresAfter);
  if (!result.changes && db.prepare(`SELECT 1 FROM auth_session WHERE ${activeSession}`).get(sessionId, adminId, expiresAfter)) {
    throw new Error("Yönetici oturumu kapatılamadı.");
  }
}
