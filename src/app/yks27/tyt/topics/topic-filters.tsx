"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { scopeSubjects } from "@/lib/yks-scope";
import { topicQuery, topicsHref, topicSort, type TopicQueryParams, type TopicRange, type TopicSort } from "@/lib/topic-stats";
import { useGroupState } from "./group-state";

type FilterValues = { subject: string; q: string; sort: TopicSort };
type AppliedFilters = TopicQueryParams & FilterValues & { range: TopicRange };
const defaults: FilterValues = { subject: "", q: "", sort: "performance" };


export function TopicFilters({ applied, children }: { applied: AppliedFilters; children: ReactNode }) {
  const router = useRouter();
  const subjects = scopeSubjects(applied.scope ?? "tyt").filter(s => s.count !== 0);
  const group = useGroupState()?.group ?? applied.group;
  const [expanded, setExpanded] = useState(false);
  const appliedFields = { subject: applied.subject, q: applied.q, sort: applied.sort };
  const appliedKey = topicQuery(appliedFields);
  const [previousKey, setPreviousKey] = useState(appliedKey);
  const [draft, setDraft] = useState<FilterValues>(appliedFields);
  // Range and detail navigation can change the report while the same form inputs are still being edited.
  if (appliedKey !== previousKey) {
    setPreviousKey(appliedKey);
    setDraft(appliedFields);
  }
  const activeCount = Number(Boolean(applied.subject)) + Number(applied.sort !== defaults.sort);
  const dirty = draft.q !== applied.q || draft.subject !== applied.subject || draft.sort !== applied.sort;
  const hasAppliedFilters = activeCount > 0 || Boolean(applied.q) || applied.range !== "all";
  const resetHref = topicsHref({ view: applied.view, scope: applied.scope });

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = draft.q.trim();
    const scopeChanged = q !== applied.q || draft.subject !== applied.subject;
    const next: TopicQueryParams = { ...applied, ...draft, q, group };
    if (scopeChanged) {
      delete next.topic;
      delete next.group;
      delete next.questions;
    }
    setDraft({ ...draft, q });
    router.push(topicsHref(next), { scroll: false });
  }

  return <section aria-label="Konu analizi filtreleri" className="yks-topic-filters mb-3 sm:mb-6">
    <form action={topicsHref({ scope: applied.scope }).split("?")[0]} onSubmit={apply} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1.5 sm:gap-2 md:grid-cols-[minmax(140px,1fr)_176px_150px_auto]">
      {applied.scope && applied.scope !== "tyt" && <input type="hidden" name="track" value={applied.scope} />}
      {applied.range !== "all" ? <input type="hidden" name="range" value={applied.range} /> : null}
      {applied.view ? <input type="hidden" name="view" value={applied.view} /> : null}
      <label htmlFor="topic-search" className="sr-only">Grup veya konu ara</label>
      <Input id="topic-search" type="search" name="q" value={draft.q} onChange={event => setDraft({ ...draft, q: event.target.value })} maxLength={100} autoComplete="off" placeholder="Konu ara…" className="col-start-1 row-start-1 w-full" />
      <Button type="button" variant="ghost" aria-controls="topic-filter-options" aria-expanded={expanded} className="col-start-2 row-start-1 gap-1 md:hidden" onClick={() => setExpanded(value => !value)}>
        Filtreler{activeCount ? <span>({activeCount})</span> : null}
      </Button>
      <div id="topic-filter-options" className={expanded ? "col-span-full row-start-2 grid grid-cols-2 gap-2 md:contents" : "hidden md:contents"}>
        <label htmlFor="topic-subject" className="sr-only">Ders</label>
        <NativeSelect id="topic-subject" name="subject" value={draft.subject} onChange={event => setDraft({ ...draft, subject: event.target.value })} className="md:col-start-2 md:row-start-1">
          <NativeSelectOption value="">Tüm dersler</NativeSelectOption>
          {subjects.map(subject => <NativeSelectOption key={subject.id} value={subject.id}>{subject.name}</NativeSelectOption>)}
        </NativeSelect>
        <label htmlFor="topic-sort" className="sr-only">Sıralama</label>
        <NativeSelect id="topic-sort" name="sort" value={draft.sort} onChange={event => setDraft({ ...draft, sort: topicSort(event.target.value) })} className="md:col-start-3 md:row-start-1">
          <NativeSelectOption value="performance">Başarıya göre</NativeSelectOption>
          <NativeSelectOption value="questions">Soru sayısı</NativeSelectOption>
          <NativeSelectOption value="name">Ada göre</NativeSelectOption>
          <NativeSelectOption value="impact">Kaybedilen nete göre</NativeSelectOption>
        </NativeSelect>
      </div>
      <Button type="submit" variant="outline" className="col-start-3 row-start-1 md:col-start-4">Uygula</Button>
    </form>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4">
      {children}
      {dirty || hasAppliedFilters ? <Button variant="link" asChild><Link href={resetHref} scroll={false} onNavigate={() => setDraft(defaults)}>Filtreleri temizle</Link></Button> : null}
    </div>
  </section>;
}
