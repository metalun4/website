import { randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { hash } from "../auth-config";
import { assertAdminSession, revokeAdminSession } from "./admin-session";
import { transaction } from "./connection";

export const VIEWER_SESSION_SECONDS = 24 * 60 * 60;

type ViewerPin = { id: string; label: string; expires_at: string; revoked: number; created_at: string };

export function listViewerPins(db: DatabaseSync) {
  const rows = db.prepare(`SELECT id, label, expires_at, revoked, created_at FROM viewer_pins
    ORDER BY instant_key(created_at) DESC, id`).all() as ViewerPin[];
  const now = Date.now();
  return rows.map(pin => ({ ...pin, revoked: !!pin.revoked,
    status: pin.revoked ? "İptal edildi" : Date.parse(pin.expires_at) <= now ? "Süresi doldu" : "Aktif" }));
}

export function createViewerPin(db: DatabaseSync, sessionId: string, label: string, days: number) {
  return transaction(db, () => {
    assertAdminSession(db, sessionId);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + days * 86_400_000).toISOString();
    const insert = db.prepare(`INSERT INTO viewer_pins (id, label, pin_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT (pin_hash) DO NOTHING`);
    for (let attempt = 0; attempt < 5; attempt++) {
      const pin = Array.from({ length: 10 }, () => randomInt(10)).join("");
      if (insert.run(randomUUID(), label, hash(`pin:${pin}`), expiresAt, now.toISOString()).changes) return { pin, expiresAt };
    }
    throw new Error("PIN oluşturulamadı.");
  });
}

export function revokeViewerPin(db: DatabaseSync, sessionId: string, pinId: string) {
  transaction(db, () => {
    assertAdminSession(db, sessionId);
    db.prepare("UPDATE viewer_pins SET revoked = 1 WHERE id = ?").run(pinId);
    db.prepare("DELETE FROM viewer_sessions WHERE pin_id = ?").run(pinId);
  });
}

export function hasViewerSession(db: DatabaseSync, tokenHash: string, now = new Date()) {
  const instant = now.toISOString();
  return !!db.prepare(`SELECT 1 FROM viewer_sessions AS s JOIN viewer_pins AS p ON p.id = s.pin_id
    WHERE s.token_hash = ? AND instant_key(s.expires_at) > instant_key(?)
      AND p.revoked = 0 AND instant_key(p.expires_at) > instant_key(?)`).get(tokenHash, instant, instant);
}

export function deleteViewerSession(db: DatabaseSync, tokenHash: string) {
  db.prepare("DELETE FROM viewer_sessions WHERE token_hash = ?").run(tokenHash);
}

export function createViewerSession(db: DatabaseSync, pinHash: string, tokenHash: string, {
  previousViewerHash = null,
  previousAdmin = null,
  now = new Date(),
}: { previousViewerHash?: string | null; previousAdmin?: { sessionId: string; adminId: string } | null; now?: Date } = {}) {
  return transaction(db, () => {
    const pin = db.prepare(`SELECT id FROM viewer_pins WHERE pin_hash = ? AND revoked = 0
      AND instant_key(expires_at) > instant_key(?)`).get(pinHash, now.toISOString());
    if (typeof pin?.id !== "string") return false;
    db.prepare("INSERT INTO viewer_sessions (token_hash, pin_id, expires_at) VALUES (?, ?, ?)")
      .run(tokenHash, pin.id, new Date(now.getTime() + VIEWER_SESSION_SECONDS * 1000).toISOString());
    if (previousViewerHash) deleteViewerSession(db, previousViewerHash);
    if (previousAdmin) revokeAdminSession(db, previousAdmin.sessionId, previousAdmin.adminId);
    return true;
  });
}
