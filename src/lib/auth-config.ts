import { createHmac } from "node:crypto";

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

export function adminUserId() {
  const value = process.env.ADMIN_USER_ID;
  return isUuid(value) ? value.toLowerCase() : null;
}

export type AuthConfig = {
  adminId: string;
  baseURL: string;
  secret: string;
  secureCookies: boolean;
};

export function readAuthConfig(): AuthConfig | null {
  const adminId = adminUserId();
  const { BETTER_AUTH_URL, BETTER_AUTH_SECRET, SESSION_SECRET } = process.env;
  if (!adminId || !BETTER_AUTH_URL || !BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.length < 32 ||
      !SESSION_SECRET || SESSION_SECRET.length < 32 || SESSION_SECRET === BETTER_AUTH_SECRET) return null;
  try {
    const url = new URL(BETTER_AUTH_URL);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
        url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return {
      adminId,
      baseURL: url.origin,
      secret: BETTER_AUTH_SECRET,
      secureCookies: url.protocol === "https:" || process.env.NODE_ENV === "production",
    };
  } catch {
    return null;
  }
}

export function hash(value: string, secret = process.env.SESSION_SECRET) {
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET eksik.");
  return createHmac("sha256", secret).update(value).digest("hex");
}
