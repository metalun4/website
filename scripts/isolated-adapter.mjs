import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hash as bcrypt } from "bcryptjs";
import { hashPassword } from "better-auth/crypto";
import { writeAdminAccount } from "../src/lib/db/admin-account.ts";
import { openDatabase, transaction } from "../src/lib/db/connection.ts";

export const isolatedAdmin = { email: "admin@example.test", password: "test-password" };

// Each runner and its Next.js child share a disposable local SQLite file.
export async function createIsolatedAdapter(origin, { legacy = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "yks-isolated-"));
  const env = {
    SQLITE_DB_PATH: join(directory, "website.sqlite"),
    ADMIN_USER_ID: randomUUID(),
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    SESSION_SECRET: randomBytes(32).toString("hex"),
    TRUST_PROXY_CLIENT_IP: "0",
  };
  let db;
  try {
    db = openDatabase(env.SQLITE_DB_PATH);
    const passwordHash = legacy ? await bcrypt(isolatedAdmin.password, 4) : await hashPassword(isolatedAdmin.password);
    transaction(db, () => writeAdminAccount(db, { id: env.ADMIN_USER_ID, email: isolatedAdmin.email, passwordHash }, legacy ? "import" : "provision"));
  } catch (error) {
    db?.close();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    db,
    env,
    async close() {
      db.close();
      await rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
    },
  };
}
