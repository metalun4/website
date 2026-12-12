"use client";

import { ArrowDown, Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MIN_EXAMS, MIN_VALID_QUESTIONS, topicsHref, type TopicRange } from "@/lib/topic-stats";
import type { YksScope } from "@/lib/yks-scope";
import type { LostNetRow } from "../coach-model";
import { number } from "../data";

type StudyPriorityItem = { id: string; name: string; subjectName: string; lost: number; wrong: number; blank: number; exams: number };
export type StudyPriority = { hasObservations: boolean; items: StudyPriorityItem[] };

const share = (part: number | null, whole: number) => `${part === null ? 0 : Math.min(100, (part / whole) * 100)}%`;

export function LostNet({ rows, examCount, hidden, range, priority, scope }: {
  rows: LostNetRow[];
  examCount: number;
  hidden: number;
  range: TopicRange;
  priority?: { all: StudyPriority; bySubject: Record<string, StudyPriority> };
  scope: YksScope;
}) {
  const [subject, setSubject] = useState("");
  const selectedButton = useRef<HTMLButtonElement>(null);
  const selectedRow = rows.find(row => row.id === subject);
  const current = priority && (selectedRow ? priority.bySubject[selectedRow.id] : priority.all);
  // A net must occupy the same width in every subject, regardless of its question count.
  const maxLoss = Math.max(1, ...rows.map(row => row.lost ?? 0));
  const linkParams = { scope, range, subject: selectedRow?.id, sort: "impact" };
  const emptyMessage = current?.hasObservations
    ? selectedRow ? "Bu derste yeterli gözlemi olan konularda yanlış veya boş soru yok." : "Yeterli gözlemi olan konularda yanlış veya boş soru yok."
    : `Çalışma önceliği için bir konuda en az ${MIN_EXAMS} denemeden ${MIN_VALID_QUESTIONS} geçerli soru gerekir.`;

  return <section aria-labelledby="lost-net-heading" className="yks-lost mb-7">
    <div className="mb-3">
      <h2 id="lost-net-heading" className="text-lg font-semibold">Kaybedilen net</h2>
      <p className="mt-1 text-sm text-muted">
        Deneme başına ortalama net kaybın, soru sayısından netin çıkarılarak hesaplanır.
        {priority && " Çalışma önceliklerini filtrelemek için bir ders seç."}
      </p>
    </div>
    <div className={current ? "yks-lost-layout" : undefined}>
      <div className="yks-lost-bars min-w-0">
        <ul className="yks-lost-legend mb-2 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="yks-lost-swatch yks-lost-blank" />Boş (1 net)</li>
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="yks-lost-swatch yks-lost-wrong" />Yanlış (1,25 net)</li>
          <li className="ml-auto">{examCount - hidden} deneme{hidden > 0 ? ` · ${hidden} hariç` : ""}</li>
        </ul>
        <ol className="yks-lost-list">
          {rows.map(row => {
            const id = `lost-net-${row.id}`;
            const selected = subject === row.id;
            const showQuestions = scope === "tyt";
            const values = <>
              <span className="yks-lost-name">{row.label}{showQuestions && <span id={`${id}-questions`} className="ml-1.5 text-xs font-normal text-muted">{row.questions} soru</span>}</span>
              <span id={`${id}-value`} className="yks-lost-value">{number(row.lost)}{row.lost !== null && <span className="sr-only"> net kayıp</span>}</span>
              <span className="yks-lost-track" aria-hidden="true">
                <span className="yks-lost-seg yks-lost-blank" style={{ width: share(row.fromBlank, maxLoss) }} />
                <span className="yks-lost-seg yks-lost-wrong" style={{ width: share(row.fromWrong, maxLoss) }} />
              </span>
              <span id={`${id}-detail`} className="yks-lost-detail">Boş: {number(row.fromBlank)} · Yanlış: {number(row.fromWrong)}</span>
            </>;
            const Indicator = selected ? Check : ChevronRight;
            return <li key={row.id} className="yks-lost-item">
              {current ? <button type="button" id={id} ref={selected ? selectedButton : undefined} className="yks-lost-row"
                aria-label={row.label} aria-describedby={`${showQuestions ? `${id}-questions ` : ""}${id}-value ${id}-detail`}
                aria-pressed={selected} aria-controls="study-priority"
                onClick={() => setSubject(previous => previous === row.id ? "" : row.id)}>
                {values}<Indicator className="yks-lost-indicator" size={16} aria-hidden="true" />
              </button> : <div className="yks-lost-row">{values}</div>}
              {current && selected && <a href="#study-priority-heading" className="yks-lost-jump">
                Çalışma önceliğine git <ArrowDown size={16} aria-hidden="true" />
              </a>}
            </li>;
          })}
        </ol>
      </div>
      {current && <Card id="study-priority" role="region" aria-labelledby="study-priority-heading" size="sm" className="yks-lost-priority">
        <CardHeader className="yks-lost-priority-header">
          <div>
            <CardTitle><h3 id="study-priority-heading" tabIndex={-1} className="scroll-mt-5 text-base font-semibold">Çalışma önceliği</h3></CardTitle>
            <p role="status" className="mt-1 text-xs text-muted">
              {selectedRow?.label ?? "Tüm dersler"}
              <span className="sr-only">. {current.items.length ? `${current.items.length} öncelikli konu.` : emptyMessage}</span>
            </p>
          </div>
          {selectedRow && <button type="button" className="yks-lost-clear" onClick={() => {
            selectedButton.current?.focus();
            setSubject("");
          }}>Filtreyi kaldır</button>}
        </CardHeader>
        <CardContent>
          {current.items.length ? <ol className="yks-priority-list">
            {current.items.map(item => <li key={item.id} className="yks-priority-item">
              <Link href={topicsHref({ ...linkParams, topic: item.id, questions: "missed" })} className="font-medium text-accent hover:underline">{item.name}</Link>
              <span className="block text-xs text-muted">{item.subjectName}</span>
              <span className="block text-sm text-muted">{number(item.lost)} net kayıp · {item.wrong} yanlış · {item.blank} boş · {item.exams} deneme</span>
            </li>)}
          </ol> : <p className="text-sm text-muted">{emptyMessage}</p>}
          <p className="mt-3 text-sm"><Link href={topicsHref(linkParams)} className="text-accent hover:underline">
            {selectedRow ? "Dersin konularını net kaybına göre sırala" : "Tüm konuları net kaybına göre sırala"}
          </Link></p>
        </CardContent>
      </Card>}
    </div>
  </section>;
}
