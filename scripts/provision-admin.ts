import { readFileSync } from "node:fs";
import { hashPassword } from "better-auth/crypto";
import { adminUserId } from "../src/lib/auth-config";
import { normalizeAdminEmail, writeAdminAccount } from "../src/lib/db/admin-account";
import { openDatabase, transaction } from "../src/lib/db/connection";

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0].startsWith("--email=")) throw new Error("Supply --email=<address> and pipe the password to stdin.");
  const email = normalizeAdminEmail(args[0].slice("--email=".length));
  const id = adminUserId();
  const path = process.env.SQLITE_DB_PATH;
  if (!id || !path) throw new Error("Set ADMIN_USER_ID to a UUID and set SQLITE_DB_PATH before provisioning.");
  if (process.stdin.isTTY) throw new Error("Pipe the password from a private source to stdin.");
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(0));
  } catch {
    throw new Error("Password on stdin must be valid UTF-8.");
  }
  if (decoded.startsWith("\uFEFF")) throw new Error("Password on stdin must not include a UTF-8 BOM.");
  const password = decoded.replace(/\r?\n$/, "");
  if (password.length < 8 || password.length > 1024 || /[\r\n\0]/.test(password)) {
    throw new Error("Provide one 8–1024 character password on stdin.");
  }
  const passwordHash = await hashPassword(password);
  const db = openDatabase(path);
  try {
    transaction(db, () => writeAdminAccount(db, { id, email, passwordHash }, "provision"));
  } finally {
    db.close();
  }
  console.log("Administrator credentials updated and existing administrator sessions revoked.");
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Administrator provisioning failed.");
  process.exitCode = 1;
});
