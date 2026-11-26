import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MIN_EXAMS, MIN_VALID_QUESTIONS, topicQuery, type TopicRange } from "@/lib/topic-stats";
import { number, type ExamPartDefinition } from "../data";
import { scopeHref, type YksScope } from "@/lib/yks-scope";
import { lostNet, type LostNetExam } from "../coach-model";

export type StudyPriorityItem = { id: string; name: string; subjectName: string; lost: number; wrong: number; blank: number; exams: number };
export type StudyPriority = { hasObservations: boolean; items: StudyPriorityItem[] };

const share = (part: number | null, whole: number) => `${part === null ? 0 : Math.min(100, (part / whole) * 100)}%`;

/** Mean net lost per sub-subject. `exams` are the visible range; `priority` is omitted when topic data could not load. */
export function LostNet({ exams, range, priority, scope = "tyt", parts }: { exams: readonly (LostNetExam & { excluded?: boolean })[]; range: TopicRange; priority?: StudyPriority; scope?: YksScope; parts?: readonly ExamPartDefinition[] }) {
  const rows = lostNet(exams, exam => !exam.excluded, parts);
  const hidden = exams.filter(exam => exam.excluded).length;
  return <section aria-labelledby="lost-net-heading" className="yks-lost mb-7">
    <div className="mb-3">
      <h2 id="lost-net-heading" className="text-lg font-semibold">Kaybedilen net</h2>
      <p className="mt-1 text-sm text-muted">Seçili dönemde deneme başına ortalama: soru sayısı − net. Boş bıraktığın her soru 1, yanlış yaptığın her soru 1,25 net götürür.</p>
      <p className="mt-1 text-xs text-muted">{exams.length - hidden} deneme{hidden > 0 ? ` · ${hidden} hariç` : ""}</p>
    </div>
    <div className={priority ? "yks-lost-layout" : undefined}>
      <div className="yks-lost-bars min-w-0">
        <ul className="yks-lost-legend mb-2 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="yks-lost-swatch yks-lost-blank" />Boş bırakılan (1 net)</li>
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="yks-lost-swatch yks-lost-wrong" />Yanlış (1,25 net)</li>
        </ul>
        <ol className="yks-lost-list">
          {rows.map(row => <li key={row.id} className="yks-lost-row">
            <div className="yks-lost-head">
              <span className="yks-lost-name">{row.label}{scope === "tyt" && <span className="ml-1.5 text-xs font-normal text-muted">/ {row.questions} soru</span>}</span>
              <span className="yks-lost-value">{number(row.lost)}</span>
            </div>
            <div className="yks-lost-track" aria-hidden="true">
              <span className="yks-lost-seg yks-lost-blank" style={{ width: share(row.fromBlank, row.questions) }} />
              <span className="yks-lost-seg yks-lost-wrong" style={{ width: share(row.fromWrong, row.questions) }} />
            </div>
            <p className="yks-lost-detail">Boş: {number(row.fromBlank)} · Yanlış: {number(row.fromWrong)}</p>
          </li>)}
        </ol>
      </div>
      {priority ? <Card size="sm" className="yks-lost-priority">
        <CardHeader>
          <CardTitle><h3 id="study-priority-heading" className="text-base font-semibold">Çalışma önceliği</h3></CardTitle>
        </CardHeader>
        <CardContent>
          {priority.items.length ? <ol className="yks-priority-list">
            {priority.items.map(item => <li key={item.id} className="yks-priority-item">
              <Link href={scopeHref(scope, "topics", new URLSearchParams(topicQuery({ range, sort: "impact", topic: item.id, questions: "missed" })))} className="font-medium text-accent hover:underline">{item.name}</Link>
              <span className="block text-xs text-muted">{item.subjectName}</span>
              <span className="block text-sm text-muted">{number(item.lost)} net kayıp · {item.wrong} yanlış · {item.blank} boş · {item.exams} deneme</span>
            </li>)}
          </ol> : <p className="text-sm text-muted">{priority.hasObservations
            ? "Yanlış veya boş soru yok."
            : `Çalışma önceliği için bir konuda en az ${MIN_EXAMS} denemeden ${MIN_VALID_QUESTIONS} geçerli soru gerekir.`}</p>}
          <p className="mt-3 text-sm"><Link href={scopeHref(scope, "topics", new URLSearchParams(topicQuery({ range, sort: "impact" })))} className="text-accent hover:underline">Tüm konuları kaybedilen nete göre sırala</Link></p>
        </CardContent>
      </Card> : null}
    </div>
  </section>;
}
