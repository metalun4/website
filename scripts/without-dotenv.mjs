// Preload for isolated Next commands. Next normally discovers .env files even
// when every required credential is already supplied. Hide those paths before
// discovery, so private environment files are never opened by this process.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncBuiltinESMExports } from "node:module";

function toFilePath(file) {
  if (typeof file === "string") return file;
  if (Buffer.isBuffer(file)) return file.toString("utf8");
  if (file instanceof URL && file.protocol === "file:") return fileURLToPath(file);
  return null;
}

const original = fs.statSync;
fs.statSync = function (file, options, ...rest) {
  const filePath = toFilePath(file);
  if (filePath && /^\.env(?:\..*)?$/.test(path.basename(filePath))) {
    if (options && typeof options === "object" && options.throwIfNoEntry === false) return undefined;
    const error = new Error("Environment file discovery disabled for isolated commands");
    error.code = "ENOENT";
    throw error;
  }
  return original.call(this, file, options, ...rest);
};
syncBuiltinESMExports();
