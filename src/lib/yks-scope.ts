import { AYT_SUBJECTS, AYT_TRACK_SECTIONS, SUBJECTS } from "./exam-import/types";
import type { Query } from "./yks-navigation";

export type AytScope = "say" | "ea";
export type YksScope = "tyt" | AytScope;
export const scopeLabels = { tyt: "TYT", say: "Sayısal", ea: "Eşit Ağırlık" } as const;
export const scopeFromTrack = (value: Query[string]): AytScope => value === "ea" ? "ea" : "say";
export const trackKey = (scope: AytScope) => scope === "ea" ? "EA" : "SAY";

export function scopeSubjects(scope: YksScope) {
  if (scope === "tyt") return [...SUBJECTS];
  const sections: readonly string[] = AYT_TRACK_SECTIONS[trackKey(scope)];
  return AYT_SUBJECTS.filter(s => sections.includes(s.id) || (s.parent !== null && sections.includes(s.parent)));
}

export function scopeHref(scope: YksScope, section: string, params?: URLSearchParams) {
  const search = new URLSearchParams(params);
  if (scope === "tyt") search.delete("track");
  else search.set("track", scope);
  const base = `/yks27/${scope === "tyt" ? "tyt" : "ayt"}${section ? "/" + section : ""}`;
  return search.size ? `${base}?${search}` : base;
}

export function commonHref(scope: YksScope, path: string) {
  return scope === "tyt" ? path : path + "?exam=ayt&track=" + scope;
}
