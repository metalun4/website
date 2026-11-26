import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption } from "@/components/ui/table";
import { SummaryStrip, ReportBreadcrumb } from "../../workspace-ui";
import Link from "next/link";
import { groupQuestions, groupResults, rankingLabels, type ExamDetail } from "@/lib/exam-detail";
import { dateLabel, formatPercent, number } from "../data";
import { Badge } from "@/components/ui/badge";
import { AnnotationForm } from "./annotation-form";
import { QuestionAnalysis } from "./question-analysis";
import { StudyAnalysisSection } from "./study-analysis";

import { AYT_TRACK_SECTIONS } from "@/lib/exam-import/types";
import type { StudyAnalysis } from "@/lib/topic-study-view";
import type { Query } from "@/lib/yks-navigation";
import { scopeHref, trackKey, type YksScope } from "@/lib/yks-scope";
import { ScopeSwitch } from "../../scope-switch";
import { aytTrackLabels, aytTracks } from "../../ayt/data";
import { TrackSummary } from "../../ayt/track-summary";

function Rankings({ exam }: { exam: ExamDetail }) {
  return <dl className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4">{Object.entries(rankingLabels).map(([scope, label]) => {
      const ranking = exam.exam_rankings.find(row => row.scope === scope);
      return <div key={scope} className="min-w-0 p-2"><dt className="text-sm text-muted">{label}</dt><dd className="mt-2 font-semibold tabular-nums">{ranking ? <>{number(ranking.rank, 0)}. <span className="font-normal text-muted">/ {number(ranking.participant_count, 0)} kişi</span>{ranking.participant_count > 0 && <span className="mt-2 block text-sm text-accent">Yüzdelik dilim: {formatPercent(ranking.rank / ranking.participant_count)}</span>}</> : "Veri yok"}</dd></div>;
  })}</dl>;
}

type ExamReportProps = {
  exam: ExamDetail;
  detail: ExamDetail | null;
  analysis: StudyAnalysis | null;
  admin: boolean;
  scope: YksScope;
  query: Query;
  trackResults?: Record<(typeof aytTracks)[number], ExamDetail | null>;
};

export function ExamReport({ exam, detail, analysis, admin, scope, query, trackResults }: ExamReportProps) {
  const ayt = scope !== "tyt";
  return <main className="yks-page"><div className="mx-auto max-w-7xl">
    <header className="mb-5">
      <ReportBreadcrumb current="Deneme raporu" href={scopeHref(scope, "")} label={ayt ? "AYT denemeleri" : "TYT denemeleri"} />
      <h1 id="yks-content" tabIndex={-1} className="text-2xl font-semibold tracking-tight sm:text-3xl">{exam.name}</h1>
      <p className="mt-2 text-sm text-muted"><time dateTime={exam.exam_date}>{dateLabel(exam.exam_date)}</time>{exam.institution_name && <> · {exam.institution_name}</>}{exam.class_label && <> · {exam.class_label}</>}</p>
    </header>
    {trackResults ? <div className="mb-6 grid gap-3 sm:grid-cols-2">{aytTracks.map(track => {
      const result = trackResults[track];
      const ranking = result?.exam_rankings.find(row => row.scope === "general");
      return <section key={track} aria-label={aytTrackLabels[track]} className="min-w-0 rounded-xl border border-border bg-surface p-4">
        <h2 className="mb-3 font-semibold">{aytTrackLabels[track]}</h2>
        {result ? <TrackSummary track={track} net={result.total_net} score={result.score} comparison={{
          label: "Genel sıralama",
          value: ranking ? `${number(ranking.rank, 0)} / ${number(ranking.participant_count, 0)}` : "Veri yok",
        }} /> : <p className="text-sm text-muted">Bu denemede bu puan türü için sonuç yok.</p>}
      </section>;
    })}</div> : <SummaryStrip label="Deneme özeti" className="yks-report-summary" items={[["Toplam net", number(exam.total_net)], ["Puan", number(exam.score)], ["Ortalama net", number(exam.average_net)]].map(([label,value],i) => ({ label, value, lead: i === 0 }))} />}
    {trackResults && <ScopeSwitch scope={scope} section={exam.id} trackOnly query={query} />}
    {detail && <SummaryStrip label="Yanıt dağılımı" items={[["Soru",detail.total_questions],["Doğru",detail.total_correct],["Yanlış",detail.total_wrong],["Boş",detail.total_blank]].map(([label,value]) => ({ label: String(label), value: number(value as number,0), tone: label === "Doğru" ? "correct" : label === "Yanlış" ? "incorrect" : undefined }))} />}
    {admin || exam.note || exam.excluded ? <section id="koc-notu" aria-labelledby="coach-note-heading" className="mb-6 min-w-0 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="coach-note-heading" className="text-base font-semibold">Koç notu</h2>
        {exam.excluded ? <Badge variant="secondary">Trendden hariç</Badge> : null}
      </div>
      {ayt && admin && <p className="mt-2 text-sm text-muted">Bu not ve trend ayarı, denemenin her iki puan türü için geçerli.</p>}
      {admin
        ? <AnnotationForm key={exam.id} examId={exam.id} note={exam.note} excluded={exam.excluded} ayt={ayt} />
        : exam.note ? <p className="mt-2 text-sm leading-6 break-words whitespace-pre-line">{exam.note}</p> : null}
    </section> : null}
    {detail ? <>
    <nav aria-label="Rapor bölümleri" className="yks-jump-links mb-6"><a href="#ders-analizi">Ders sonuçları</a><a href="#siralamalar">Sıralamalar</a><a href="#islenen-konularda-kacirilanlar">İşlediğim konularda kaçırdıklarım</a><a href="#konu-analizi">Bu denemenin soruları</a><Link href={scopeHref(scope, "topics")}>Denemeler arası konu başarısı</Link></nav>
    <section id="ders-analizi" aria-labelledby="ders-heading" className="mt-9 scroll-mt-6">
      <h2 id="ders-heading" className="text-xl font-semibold">Ders sonuçları</h2><p className="mt-2 mb-4 text-sm leading-6 text-muted">Doğru, yanlış ve boş sayılarını ders bazında incele. Toplam satırları alt dersleri kapsar.</p>
      <div className="flex flex-col gap-3">{groupResults(detail.exam_subject_results, scope === "tyt" ? undefined : [...AYT_TRACK_SECTIONS[trackKey(scope)]]).map(group => {
        const total = group.rows.find(row => row.result_scope === "aggregate") ?? group.rows.find(row => row.subject_id === group.id);
        return <section key={group.id} className="rounded-xl border border-border bg-surface">
          <header className="yks-band"><h3 className="min-w-0 font-semibold">{group.name}</h3><span className="shrink-0 font-semibold text-accent tabular-nums">{number(total?.net ?? null)} net</span></header>
          <dl className="divide-y divide-border border-t border-border md:hidden">{group.rows.map(row => <div key={`${row.subject_id}-${row.result_scope}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-start gap-3 p-4"><dt className="min-w-0 break-words font-medium">{row.subject.name}{row.result_scope === "aggregate" ? " · Toplam" : ""}</dt><dd className="min-w-0 text-right tabular-nums"><strong className="text-accent tabular-nums">{number(row.net)} net</strong><span className="mt-1 block text-xs text-muted">{row.correct_count} doğru · {row.wrong_count} yanlış · {row.blank_count} boş</span><span className="mt-1 block text-xs text-muted">{row.question_count} soru · Ortalama {number(row.average_net)}</span></dd></div>)}</dl>
          <Table className="yks-results-table yks-detail-results" containerProps={{ className: "hidden rounded-b-xl border-t border-border md:block", role: "region", "aria-label": `${group.name} ders sonuçları`, tabIndex: 0 }}>
            <TableCaption className="sr-only">{group.name} ayrıntılı ders sonuçları</TableCaption>
            <colgroup><col />{Array.from({ length: 6 }, (_, i) => <col key={i} />)}</colgroup>
            <TableHeader><TableRow><TableHead scope="col">Ders</TableHead>{["Soru", "Doğru", "Yanlış", "Boş", "Net", "Ortalama"].map(label => <TableHead key={label} scope="col">{label}</TableHead>)}</TableRow></TableHeader>
            <TableBody>{group.rows.map(row => <TableRow key={`${row.subject_id}-${row.result_scope}`} data-result={`${row.subject_id}-${row.result_scope}`} className={row.result_scope === "aggregate" ? "bg-surface-emphasis font-semibold" : undefined}><TableHead scope="row" className="break-words">{row.subject.name}{row.result_scope === "aggregate" ? " · Toplam" : ""}</TableHead>{[row.question_count, row.correct_count, row.wrong_count, row.blank_count, row.net, row.average_net].map((value, i) => <TableCell key={i} className={i === 4 ? "font-semibold text-accent" : undefined}>{number(value, i < 4 ? 0 : 2)}</TableCell>)}</TableRow>)}</TableBody>
          </Table>
        </section>;
      })}</div>
    </section>
    </> : <p className="yks-panel text-sm text-muted">Bu puan türünde ayrıntılı sonuç yok. Üstteki alandan diğer puan türünü seçebilirsin.</p>}
    <section id="siralamalar" aria-labelledby="rankings-heading" className="mt-8 scroll-mt-6 rounded-xl border border-border bg-surface">
      <h2 id="rankings-heading" className="px-4 pt-4 text-lg font-semibold">Sıralamalar</h2>
      <p className="px-4 pt-2 pb-4 text-xs leading-6 text-muted">Yüzdelik dilim = sıra / katılımcı sayısı × 100. Daha düşük değer daha iyi sıralamayı gösterir.</p>
      {trackResults ? <div className="grid gap-2 border-t border-border md:grid-cols-2">{aytTracks.flatMap(track => {
        const result = trackResults[track];
        return result ? [<div key={track}><h3 className="px-4 pt-4 font-medium">{aytTrackLabels[track]}</h3><Rankings exam={result} /></div>] : [];
      })}</div> : <div className="border-t border-border"><Rankings exam={exam} /></div>}
    </section>
    {detail && <>
    <StudyAnalysisSection analysis={analysis} exam={detail} scope={scope} />
    <div className="mt-9"><QuestionAnalysis key={scope} groups={groupQuestions(detail.exam_subject_results, detail.exam_questions)} scope={scope} /></div>
    </>}
  </div></main>;
}
