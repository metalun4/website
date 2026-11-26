import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { queryValue, type Query } from "@/lib/yks-navigation";
import { scopeHref, type YksScope } from "@/lib/yks-scope";

export function examListFilters(query: Query) {
  const q = queryValue(query.q).trim().slice(0, 100);
  const date = (value: Query[string]) => /^\d{4}-\d{2}-\d{2}$/.test(queryValue(value)) ? queryValue(value) : "";
  const from = date(query.from);
  const to = date(query.to);
  const search = new URLSearchParams();
  if (q) search.set("q", q);
  if (from) search.set("from", from);
  if (to) search.set("to", to);
  return { q, from, to, search };
}

export function ExamListFilters({ scope, filters: { q, from, to, search } }: {
  scope: YksScope;
  filters: ReturnType<typeof examListFilters>;
}) {
  return <form action={scope === "tyt" ? "/yks27/tyt" : "/yks27/ayt"} className="mb-6">
    {scope !== "tyt" && <input type="hidden" name="track" value={scope} />}
    <FieldGroup className="yks-exam-filters">
      <Field><FieldLabel htmlFor="exam-search">Deneme ara</FieldLabel><Input id="exam-search" type="search" name="q" autoComplete="off" defaultValue={q} maxLength={100} placeholder="Örn. ÖZDEBİR…" /></Field>
      <Button variant="outline" className="self-end">Filtrele</Button>
    </FieldGroup>
    <details open={Boolean(from || to)} className="yks-date-disclosure col-span-full">
      <summary>Tarih aralığı{from || to ? " · Filtre etkin" : " (isteğe bağlı)"}</summary>
      <FieldGroup className="yks-date-filters">
        <Field><FieldLabel htmlFor="exam-from">Başlangıç tarihi</FieldLabel><Input id="exam-from" type="date" name="from" defaultValue={from} max={to || undefined} /></Field>
        <Field><FieldLabel htmlFor="exam-to">Bitiş tarihi</FieldLabel><Input id="exam-to" type="date" name="to" defaultValue={to} min={from || undefined} /></Field>
      </FieldGroup>
    </details>
    {search.size > 0 && <Link href={scopeHref(scope, "")} className="col-span-full inline-flex items-center text-accent hover:underline">Filtreleri temizle</Link>}
  </form>;
}
