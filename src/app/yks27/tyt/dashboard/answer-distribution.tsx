"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { NativeSelect, NativeSelectOption, NativeSelectOptGroup } from "@/components/ui/native-select";
import { Table, TableCaption } from "@/components/ui/table";
import { dateLabel, number, tytBreakdown, type ExamBreakdown } from "../data";
import { scopeHref, type YksScope } from "@/lib/yks-scope";
import { clipNote } from "../chart-model";
import { answerDistribution, type DistributionExam, type DistributionRow } from "../coach-model";

const percentLabel = (attempt: number) => `%${number(attempt * 100, 0)}`;

function rowLabel(row: DistributionRow, attempt: string, source: DistributionExam | undefined) {
  const flags = `${source?.excluded ? ", trendden hariç" : ""}${source?.note ? `. Not: ${clipNote(source.note)}` : ""}`;
  return `${row.name}, ${dateLabel(row.date)}: ${number(row.correct, 0)} doğru, ${number(row.wrong, 0)} yanlış, ${number(row.blank, 0)} boş, cevaplama ${attempt}${flags}`;
}

/** Correct / wrong / blank stacked bars per exam for one scope. Bars are links to the exam; a table repeats the numbers. */
export function AnswerDistribution({ exams, examScope = "tyt", breakdown = tytBreakdown }: { exams: readonly DistributionExam[]; examScope?: YksScope; breakdown?: ExamBreakdown }) {
  const [scope, setScope] = useState("overall");
  const selectId = useId();
  const rows = useMemo(() => answerDistribution(exams, scope, breakdown), [exams, scope, breakdown]);
  // Exclusion and note flags come from the exam list, so the row model stays the same for every scope.
  const sources = useMemo(() => new Map(exams.map(exam => [exam.id, exam])), [exams]);
  const title = "Doğru, yanlış ve boş dağılımı";
  return (
    <section aria-labelledby="answer-distribution-heading" className="yks-dist mb-7 min-w-0">
      <h2 id="answer-distribution-heading" className="mb-3 text-lg font-semibold">{title}</h2>
      <div className="yks-distribution-panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">Yüzdeler cevaplama oranını gösterir.</p>
          <div className="flex min-w-0 items-center gap-2">
            <label htmlFor={selectId} className="text-sm text-muted">Ders</label>
            <NativeSelect id={selectId} size="sm" value={scope} onChange={event => setScope(event.target.value)}>
              <NativeSelectOption value="overall">Genel</NativeSelectOption>
              {[{ label: "Dersler", options: breakdown.subjects.map(subject => ({ value: subject.key, label: subject.label })) }, { label: "Alt dersler", options: breakdown.parts.map(part => ({ value: part.id, label: part.label })) }].map(group => <NativeSelectOptGroup key={group.label} label={group.label}>
                {group.options.map(option => <NativeSelectOption key={option.value} value={option.value}>{option.label}</NativeSelectOption>)}
              </NativeSelectOptGroup>)}
            </NativeSelect>
          </div>
        </div>
        <ul aria-label="Renk açıklaması" className="yks-dist-legend mb-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="yks-dist-swatch yks-dist-correct" />Doğru</li>
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="yks-dist-swatch yks-dist-wrong" />Yanlış</li>
          <li className="flex items-center gap-1.5"><span aria-hidden="true" className="yks-dist-swatch yks-dist-blank" />Boş</li>
        </ul>
        <div className="yks-dist-scroll" role="region" tabIndex={0} aria-label="Doğru, yanlış ve boş dağılım grafiği">
          <ol className="yks-dist-plot">
            {rows.map(row => {
              const attempt = row.attempt === null ? null : percentLabel(row.attempt);
              const source = sources.get(row.examId);
              return <li key={row.examId} className="yks-dist-col" data-excluded={source?.excluded || undefined}>
                <span aria-hidden="true" className="yks-dist-attempt">{attempt ?? ""}</span>
                {row.correct === null || row.wrong === null || row.blank === null || row.attempt === null ? <>
                  <span aria-hidden="true" className="yks-dist-bar yks-dist-empty" />
                  <span className="sr-only">Veri yok</span>
                </> : <Link
                  href={scopeHref(examScope, row.examId)}
                  prefetch={false}
                  aria-label={rowLabel(row, attempt ?? "", source)}
                  title={rowLabel(row, attempt ?? "", source)}
                  className="yks-dist-bar"
                >
                  <span aria-hidden="true" className="yks-dist-seg yks-dist-correct" style={{ height: `${(row.correct / row.questions) * 100}%` }} />
                  <span aria-hidden="true" className="yks-dist-seg yks-dist-wrong" style={{ height: `${(row.wrong / row.questions) * 100}%` }} />
                  <span aria-hidden="true" className="yks-dist-seg yks-dist-blank" style={{ height: `${(row.blank / row.questions) * 100}%` }} />
                </Link>}
                <span aria-hidden="true" className="yks-dist-date">{dateLabel(row.date).slice(0, 5)}</span>
                {source?.note ? <>
                  <span aria-hidden="true" title={source.note} className="yks-dist-note">•</span>
                  <span className="sr-only">Not var: {clipNote(source.note)}</span>
                </> : null}
              </li>;
            })}
          </ol>
        </div>
        <details className="mt-2 border-t border-border text-xs">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium text-accent">Verileri tablo olarak göster</summary>
          <Table className="text-left text-xs" containerProps={{ className: "max-h-80 overflow-auto pb-3", role: "region", "aria-label": `${title} veri tablosu`, tabIndex: 0 }}>
            <TableCaption className="sr-only">{title}</TableCaption>
            <thead><tr><th scope="col" className="p-2">Deneme</th><th scope="col" className="p-2 text-right">Doğru</th><th scope="col" className="p-2 text-right">Yanlış</th><th scope="col" className="p-2 text-right">Boş</th><th scope="col" className="p-2 text-right">Cevaplama</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.examId} className="border-t border-border">
              <th scope="row" className="min-w-32 p-2 font-normal"><Link href={scopeHref(examScope, row.examId)} prefetch={false} className="yks-action-link block break-words hover:underline">{row.name}</Link><span className="text-subtle">{dateLabel(row.date)}</span>
                {sources.get(row.examId)?.excluded ? <span className="block text-subtle">Trendden hariç</span> : null}
                {sources.get(row.examId)?.note ? <span className="block break-words text-subtle">Not: {clipNote(sources.get(row.examId)?.note ?? "")}</span> : null}
              </th>
              <td className="p-2 text-right whitespace-nowrap tabular-nums">{number(row.correct, 0)}</td>
              <td className="p-2 text-right whitespace-nowrap tabular-nums">{number(row.wrong, 0)}</td>
              <td className="p-2 text-right whitespace-nowrap tabular-nums">{number(row.blank, 0)}</td>
              <td className="p-2 text-right whitespace-nowrap tabular-nums">{row.attempt === null ? "Veri yok" : percentLabel(row.attempt)}</td>
            </tr>)}</tbody>
          </Table>
        </details>
      </div>
    </section>
  );
}
