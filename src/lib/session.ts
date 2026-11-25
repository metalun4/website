import "server-only";
import { randomBytes } from "node:crypto";
import { getSessionCookie } from "better-auth/cookies";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createAdminAuth } from "./admin-auth";
import { hash, readAuthConfig, type AuthConfig } from "./auth-config";
import { revokeAdminSession } from "./db/admin-session";
import { getDatabase, openDatabase, transaction } from "./db/connection";
import { consumeLoginAttempt } from "./db/login-attempts";
import { createViewerSession, deleteViewerSession, hasViewerSession, listViewerPins, VIEWER_SESSION_SECONDS } from "./db/viewer-access";
import { loginHref } from "./yks-navigation";

export { hash } from "./auth-config";

const viewerCookieName = "yks_viewer_session";
let adminAuth: ReturnType<typeof createAdminAuth> | undefined;

function getAdminAuth(settings: AuthConfig) {
  if (!adminAuth) {
    const db = getDatabase();
    const location = db.location();
    if (!location) throw new Error("Yönetici oturumu için dosya tabanlı veritabanı gerekli.");
    // Keep Better Auth's asynchronous adapter separate from synchronous app transactions.
    adminAuth = createAdminAuth(openDatabase(location, { seed: false }), settings, db);
  }
  return adminAuth;
}

function viewerTokenHash(token: string | undefined) {
  return token && /^[a-f0-9]{64}$/.test(token) ? hash(token) : null;
}

async function readAdminCookie(settings: AuthConfig, request: Headers) {
  if (!getSessionCookie(request)) return null;
  const auth = getAdminAuth(settings);
  const sessionId = await auth.readSessionId(request);
  return { cookie: auth.sessionCookie, session: sessionId ? { sessionId, adminId: settings.adminId } : null };
}

function clearAdminCookie(jar: Awaited<ReturnType<typeof cookies>>, cookie: ReturnType<typeof createAdminAuth>["sessionCookie"]) {
  jar.set(cookie.name, "", { ...cookie.attributes, sameSite: "lax", maxAge: 0 });
}

// Deduplicate only within this render. PDF confirmation also rechecks after parsing.
export const session = cache(readSession);

export async function readSession() {
  const settings = readAuthConfig();
  if (!settings) return null;
  const request = await headers();
  if (getSessionCookie(request)) {
    const admin = await getAdminAuth(settings).read(request);
    if (admin) return admin;
  }
  const tokenHash = viewerTokenHash((await cookies()).get(viewerCookieName)?.value);
  return tokenHash && hasViewerSession(getDatabase(), tokenHash) ? { role: "viewer" as const } : null;
}

export async function requireSession(returnTo = "/yks27") {
  const current = await session();
  if (!current) redirect(loginHref(returnTo));
  return current;
}

export async function requireAdmin() {
  const current = await requireSession("/yks27/admin");
  if (current.role !== "admin") redirect("/yks27/tyt");
  return current;
}

export async function getAdminPins() {
  await requireAdmin();
  return listViewerPins(getDatabase());
}

export async function signInAdmin(email: string, password: string) {
  const settings = readAuthConfig();
  if (!settings) return false;
  const [request, jar] = await Promise.all([headers(), cookies()]);
  const previousViewer = viewerTokenHash(jar.get(viewerCookieName)?.value);
  const result = await getAdminAuth(settings).signIn(request, email, password, previousViewer);
  if (!result) return false;
  if (previousViewer) jar.delete(viewerCookieName);
  return true;
}

export async function signInViewer(pin: string) {
  const settings = readAuthConfig();
  if (!settings) return false;
  const [request, jar] = await Promise.all([headers(), cookies()]);
  const previousAdmin = await readAdminCookie(settings, request);
  const token = randomBytes(32).toString("hex");
  const created = createViewerSession(getDatabase(), hash(`pin:${pin}`), hash(token), {
    previousViewerHash: viewerTokenHash(jar.get(viewerCookieName)?.value),
    previousAdmin: previousAdmin?.session,
  });
  if (!created) return false;
  if (previousAdmin) clearAdminCookie(jar, previousAdmin.cookie);
  jar.set(viewerCookieName, token, { httpOnly: true, secure: settings.secureCookies, sameSite: "lax", path: "/", maxAge: VIEWER_SESSION_SECONDS });
  return true;
}

export async function destroySession() {
  const settings = readAuthConfig();
  const [request, jar] = await Promise.all([headers(), cookies()]);
  const viewerToken = jar.get(viewerCookieName)?.value;
  if (settings) {
    const admin = await readAdminCookie(settings, request);
    const tokenHash = viewerTokenHash(viewerToken);
    if (admin?.session || tokenHash) {
      const db = getDatabase();
      transaction(db, () => {
        if (admin?.session) revokeAdminSession(db, admin.session.sessionId, admin.session.adminId);
        if (tokenHash) deleteViewerSession(db, tokenHash);
      });
    }
    if (admin) clearAdminCookie(jar, admin.cookie);
  } else if (getSessionCookie(request) || viewerToken) {
    throw new Error("Oturum ayarları eksik.");
  }
  jar.delete(viewerCookieName);
}

export async function allowLogin() {
  return consumeLoginAttempt(getDatabase(), await headers());
}
