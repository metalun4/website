import { chmodSync, closeSync, existsSync, fsyncSync, linkSync, mkdtempSync, openSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

// Publish a closed single-file database on its destination filesystem. linkSync
// atomically fails if another backup or restore already owns the name.
export async function stagedDatabase(destination, populate) {
  const target = resolve(destination);
  if (!statSync(dirname(target)).isDirectory()) throw new Error("Destination directory must already exist.");
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    if (existsSync(target + suffix)) throw new Error("Destination or a journal already exists.");
  }
  const directory = mkdtempSync(join(dirname(target), ".sqlite-stage-"));
  try {
    const staged = join(directory, basename(target));
    await populate(staged);
    if (["-wal", "-shm", "-journal"].some(suffix => existsSync(staged + suffix))) {
      throw new Error("Staged database still has a journal.");
    }
    chmodSync(staged, 0o600);
    const file = openSync(staged, "r+");
    try { fsyncSync(file); } finally { closeSync(file); }
    linkSync(staged, target);
    if (process.platform !== "win32") {
      const parent = openSync(dirname(target), "r");
      try { fsyncSync(parent); } finally { closeSync(parent); }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function checkIntegrity(db) {
  const checks = db.prepare("PRAGMA integrity_check").all();
  if (checks.length !== 1 || checks[0].integrity_check !== "ok") throw new Error("SQLite integrity check failed.");
  if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error("SQLite foreign key check failed.");
}
