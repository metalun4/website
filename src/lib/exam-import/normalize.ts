import { ImportError } from "./types";
import { safePdfUrl } from "../pdf-url";

export function normalizeTopic(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/\s+/gu, " ").trim();
}
export const truncated = (value: string) => /(?:…|\.{3})\s*$/u.test(value);
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || value.startsWith("0000-") || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function timestampParts(value: unknown) {
  if (typeof value !== "string") return null;
  const parts = value.match(/^(\d{4}-\d{2}-\d{2})T((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,6}))?$/u);
  return parts?.[0] === value && isCalendarDate(parts[1]) ? parts : null;
}
export function turkishNumber(value: string): number {
  const clean = value.trim().replace(/\u2212/g, "-");
  if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(clean)) throw new ImportError("NUMBER", "Raporun bir sayısal hücresi okunamadı.");
  const n = Number(clean.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) throw new ImportError("NUMBER", "Geçersiz sayısal değer.");
  return n;
}
export function turkishDate(value: string): string {
  const m = value.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!m) throw new ImportError("DATE", "Sınav tarihi okunamadı.");
  const iso = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (!isCalendarDate(iso)) throw new ImportError("DATE", "Sınav tarihi geçersiz.");
  return iso;
}
export const solutionUrl = safePdfUrl;
