import { AsyncLocalStorage } from "node:async_hooks";
import type { DatabaseSync } from "node:sqlite";
import { compare } from "bcryptjs";
import { APIError, betterAuth } from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { getCookies, getSessionCookie } from "better-auth/cookies";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { nextCookies } from "better-auth/next-js";
import type { AuthConfig } from "./auth-config";
import { isLegacyPasswordHash, readAdminPasswordHash, upgradeAdminPasswordHash } from "./db/admin-account";
import { revokeAdminSession } from "./db/admin-session";
import { transaction } from "./db/connection";

const ADMIN_SESSION_SECONDS = 12 * 60 * 60;

type SignIn = {
  verifiedHash?: string;
  previousSessionId: string | null;
  previousViewerHash: string | null;
};

export function createAdminAuth(database: DatabaseSync, settings: AuthConfig, writeDb: DatabaseSync = database) {
  const signIn = new AsyncLocalStorage<SignIn>();
  const auth = betterAuth({
    appName: "YKS 2027",
    baseURL: settings.baseURL,
    secret: settings.secret,
    secrets: [{ version: 1, value: settings.secret }],
    database,
    trustedOrigins: [settings.baseURL],
    user: { modelName: "auth_user" },
    account: { modelName: "auth_account" },
    verification: { modelName: "auth_verification" },
    session: {
      modelName: "auth_session",
      expiresIn: ADMIN_SESSION_SECONDS,
      disableSessionRefresh: true,
      deferSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    advanced: { useSecureCookies: settings.secureCookies, ipAddress: { disableIpTracking: true } },
    logger: { disabled: true },
    telemetry: { enabled: false },
    rateLimit: { enabled: false }, // Both modes use the same SQLite throttle in the login action.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      maxPasswordLength: 1024,
      password: {
        hash: hashPassword,
        async verify(input) {
          const valid = isLegacyPasswordHash(input.hash) ? await compare(input.password, input.hash) : await verifyPassword(input);
          const operation = signIn.getStore();
          if (valid && operation) operation.verifiedHash = input.hash;
          return valid;
        },
      },
    },
    databaseHooks: {
      session: { create: { before: async row => row.userId === settings.adminId ? { data: row } : false } },
    },
    hooks: {
      after: createAuthMiddleware(async ctx => {
        if (ctx.path !== "/sign-in/email" || !ctx.context.newSession) return;
        const { session } = ctx.context.newSession;
        const operation = signIn.getStore();
        const password: string = ctx.body.password;
        const verifiedHash = operation?.verifiedHash;
        // bcrypt truncates at 72 UTF-8 bytes, so even an exact-length match could be a prefix.
        // Preserve those hashes and passwords whose bytes would change under NFKC.
        const upgraded = verifiedHash && isLegacyPasswordHash(verifiedHash) && Buffer.byteLength(password, "utf8") < 72 &&
          !password.includes("\0") && password === password.normalize("NFKC") ? await hashPassword(password) : null;
        const accepted = transaction(writeDb, () => {
          if (!operation || !verifiedHash || readAdminPasswordHash(writeDb, settings.adminId) !== verifiedHash) {
            writeDb.prepare("DELETE FROM auth_session WHERE id = ?").run(session.id);
            return false;
          }
          if (upgraded) upgradeAdminPasswordHash(writeDb, settings.adminId, verifiedHash, upgraded);
          if (operation.previousSessionId) {
            revokeAdminSession(writeDb, operation.previousSessionId, settings.adminId);
          }
          if (operation.previousViewerHash) {
            writeDb.prepare("DELETE FROM viewer_sessions WHERE token_hash = ?").run(operation.previousViewerHash);
          }
          return true;
        });
        if (!accepted) {
          ctx.context.responseHeaders?.delete("set-cookie");
          throw new APIError("UNAUTHORIZED", { message: "Invalid email or password." });
        }
      }),
    },
    plugins: [nextCookies()],
  });

  async function readDesignatedSession(request: Headers) {
    if (!getSessionCookie(request)) return null;
    const value = await auth.api.getSession({ headers: request, query: { disableCookieCache: true, disableRefresh: true } });
    if (value?.user.id !== settings.adminId || value.session.userId !== settings.adminId ||
        !(value.session.expiresAt.getTime() > Date.now())) return null;
    return value;
  }

  return {
    sessionCookie: getCookies(auth.options).sessionToken,
    async read(request: Headers) {
      const value = await readDesignatedSession(request);
      return value?.user.emailVerified ? { role: "admin" as const, sessionId: value.session.id } : null;
    },
    async readSessionId(request: Headers) {
      return (await readDesignatedSession(request))?.session.id ?? null;
    },
    async signIn(request: Headers, email: string, password: string, previousViewerHash: string | null = null) {
      const previous = await readDesignatedSession(request);
      try {
        return await signIn.run({ previousSessionId: previous?.session.id ?? null, previousViewerHash },
          () => auth.api.signInEmail({ headers: request, body: { email, password }, returnHeaders: true }));
      } catch (error) {
        if (isAPIError(error) && [400, 401, 403].includes(error.statusCode)) return null;
        throw error;
      }
    },
  };
}
