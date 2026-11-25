import "server-only";
import { readAuthConfig } from "./auth-config";

export function configured() {
  return readAuthConfig() !== null;
}
