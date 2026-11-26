import Link from "next/link";
import { commonHref, scopeHref, scopeLabels, scopeSubjects, type YksScope } from "@/lib/yks-scope";
import type { Query } from "@/lib/yks-navigation";

export function ScopeSwitch({ scope, section, query = {}, trackOnly = false }: {
  scope: YksScope; section: string; query?: Query; trackOnly?: boolean;
}) {
  const link = (target: YksScope, label: string, active: boolean) => {
    const params = new URLSearchParams();
    for (const key of ["q", "from", "to", "range", "sort", "view", "result"]) {
      const value = query[key];
      if (typeof value === "string" && value) params.set(key, value);
    }
    const subject = query.subject;
    if (typeof subject === "string" && scopeSubjects(target).some(s => s.id === subject)) params.set("subject", subject);
    const href = section.startsWith("/") ? commonHref(target, section) : scopeHref(target, section, params);
    return <Link key={label} href={href} scroll={false} aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent ${active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-muted"}`}>{label}</Link>;
  };
  return <div className="my-3 flex flex-wrap items-center gap-2">
    {!trackOnly && <nav aria-label="Sınav türü" className="inline-flex rounded-lg border border-border p-0.5">
      {link("tyt", "TYT", scope === "tyt")}{link(scope === "ea" ? "ea" : "say", "AYT", scope !== "tyt")}
    </nav>}
    {scope !== "tyt" && <nav aria-label="AYT puan türü" className="inline-flex rounded-lg border border-border p-0.5">
      {link("say", scopeLabels.say, scope === "say")}{link("ea", scopeLabels.ea, scope === "ea")}
    </nav>}
  </div>;
}
