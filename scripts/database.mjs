import { backup, DatabaseSync } from "node:sqlite";
import { openDatabase, openReadOnlyDatabase, transaction } from "../src/lib/db/connection.ts";
import { existsSync } from "node:fs";
import { checkIntegrity, stagedDatabase } from "./sqlite-files.mjs";

const [operation, file, destination, ...extra] = process.argv.slice(2);
try {
  if (extra.length || !file) throw new Error();
  if (operation === "init" && !destination) {
    const db = openDatabase(file);
    try { checkIntegrity(db); } finally { db.close(); }
  } else if (operation === "revoke-sessions" && !destination && existsSync(file)) {
    const db = openDatabase(file);
    try {
      transaction(db, () => db.exec("DELETE FROM auth_session; DELETE FROM viewer_sessions"));
    } finally { db.close(); }
  } else if ((operation === "backup" || operation === "restore") && destination) {
    const source = openReadOnlyDatabase(file);
    try {
      await stagedDatabase(destination, async staged => {
        await backup(source, staged);
        // The backup inherits WAL mode. Convert the private copy to a portable
        // single file before opening it read-only for the integrity check.
        const copy = new DatabaseSync(staged);
        try { copy.exec("PRAGMA journal_mode=DELETE"); } finally { copy.close(); }
        const check = openReadOnlyDatabase(staged);
        try { checkIntegrity(check); } finally { check.close(); }
      });
    } finally { source.close(); }
  } else throw new Error();
  console.log("SQLite " + operation + " verified.");
} catch {
  console.error("SQLite operation failed. Use init <file>, backup <source> <new-file>, restore <backup> <new-file>, or revoke-sessions <restored-file>. Check paths, permissions, integrity and available disk space.");
  process.exitCode = 1;
}
