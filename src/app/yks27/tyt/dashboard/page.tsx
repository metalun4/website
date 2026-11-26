import type { Metadata } from "next";
import Link from "next/link";
import { requireSession } from "@/lib/session";
import { getExams, getTargetNet } from "@/lib/exams";
import { loadStudyAnalysis } from "@/lib/topic-study";
import { loadTopicAnalysis } from "@/lib/topic-analysis";
import { lostNetOf, topicRange } from "@/lib/topic-stats";
import { buildTopicView } from "@/lib/topic-view";
import { queryValue, type Query } from "@/lib/yks-navigation";
import { yks26Tyt, yks26TytNet } from "@/lib/yks26-tyt";
import { LazyDetails } from "../../lazy-details";
import { AdvancedAnalytics, type AnalyticsExam } from "../analytics";
import Chart from "../chart";
import type { ChartExam } from "../chart-model";
import { dateLabel, difference, calculateExam, number, subjects, visibleSlice } from "../data";
import { movingAverage3Included, recentComparison, type DistributionExam, type RecentComparison } from "../coach-model";
import { AnswerDistribution } from "./answer-distribution";
import { LostNet, type StudyPriority } from "./lost-net";
import { StudyDashboardSummary } from "./study-summary";
import { SubjectHeatmap } from "./subject-heatmap";
import { ScoreRankTrend } from "./score-rank-trend";
import { TargetForm } from "./target-form";

export const metadata: Metadata = {
  title: "TYT Gelişim Paneli | YKS 2027",
  description: "TYT net gelişimi, ders sonuçları ve ayrıntılı performans analizi.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

import { SummaryStrip, WorkspaceEmpty } from "../../workspace-ui";
import { RangeControl } from "../../url-controls";
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from "@/components/ui/table";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";

type CalculatedExam = ReturnType<typeof calculateExam> & { id: string };

function signed(value: number | null) {
  return number(value, 2, true);
}

function EmptyDashboard({ admin }: { admin: boolean }) {
  return <main className="yks-page"><div><h1 id="yks-content" tabIndex={-1} className="mb-6">TYT gelişimin</h1><WorkspaceEmpty title="Henüz deneme kaydı yok" href={admin ? "/yks27/admin" : "/yks27/tyt"} action={admin ? "İlk denemeyi ekle" : "TYT denemelerine git"}>İlk deneme eklendiğinde gelişim grafiklerin burada görünecek.</WorkspaceEmpty></div></main>;
}
function SummaryCards({ latest, previous, comparison, excludedCount }: { latest: CalculatedExam; previous?: CalculatedExam; comparison: RecentComparison; excludedCount: number }) {
  const exclusionNote = excludedCount > 0 ? " · hariç tutulanlar sayılmaz" : "";
  const recentDetail = comparison.baseline === null
    ? "Karşılaştırılacak önceki deneme yok"
    : `Önceki ${comparison.count} denemenin ortalaması: ${number(comparison.baseline)}`;
  return <SummaryStrip label="Son sınav özeti" items={[
    { label: "Son toplam net", value: number(latest.net), detail: "120 soru üzerinden", lead: true },
    { label: "Önceki denemeye göre", value: previous ? signed(difference(latest.net, previous.net)) : "—", detail: previous ? `${dateLabel(previous.date)} tarihine göre` : "İlk denemen" },
    { label: "Ortalamaya göre", value: signed(latest.relative), detail: `Sınav ortalaması: ${number(latest.average)}` },
    { label: "Son 3 deneme ortalamasına göre", value: comparison.baseline === null ? "—" : signed(comparison.difference), detail: `${recentDetail}${exclusionNote}` },
  ]} />;
}
function Comparisons({ latest, first }: { latest: CalculatedExam; first: CalculatedExam }) {
  return <SummaryStrip label="Sınav karşılaştırmaları" className="yks-comparisons" items={[
    { label: "İlk denemeye göre gelişim", value: signed(difference(latest.net, first.net)), detail: `Net farkı · İlk deneme: ${number(first.net)}` },
    { label: "YKS 2026 TYT’ye göre gelişim", value: signed(difference(latest.net, yks26TytNet)), detail: <>Net farkı · YKS26 TYT: {number(yks26TytNet)}<br />Puan farkı: {signed(difference(latest.score ?? null, yks26Tyt.score))}</> },
  ]} />;
}
function SubjectSnapshot({ latest }: { latest: CalculatedExam }) {
  return <Card className="yks-subject-card mb-7"><CardHeader className="yks-band"><CardTitle><h2 id="subject-heading">Son denemede derslerin</h2></CardTitle><Link href="/yks27/tyt/topics" className="text-sm text-accent hover:underline">Konu başarısını incele</Link></CardHeader><CardContent className="yks-subject-content"><Table className="yks-karne"><TableHeader><TableRow><TableHead scope="col">Ders</TableHead><TableHead scope="col">Net / Soru</TableHead><TableHead scope="col">D</TableHead><TableHead scope="col">Y</TableHead><TableHead scope="col">B</TableHead></TableRow></TableHeader><TableBody>{subjects.map((subject,index) => <TableRow key={subject.key}><TableHead scope="row">{subject.label}</TableHead><TableCell>{number(latest.subjects[index].net)} / {subject.questions}</TableCell><TableCell data-outcome="correct">{number(latest.subjects[index].correct,0)}</TableCell><TableCell data-outcome="incorrect">{number(latest.subjects[index].incorrect,0)}</TableCell><TableCell>{number(latest.subjects[index].empty,0)}</TableCell></TableRow>)}</TableBody></Table><p className="px-6 py-3 text-sm"><Link href={`/yks27/tyt/${latest.id}#konu-analizi`} className="text-accent hover:underline">Soru analizini incele</Link></p></CardContent></Card>;
}

/** Only the counts the distribution chart reads, so the client component gets plain numbers and no exam metadata beyond id, name and date. */
function toDistributionExams(exams: CalculatedExam[]): DistributionExam[] {
  return exams.map(exam => ({
    id: exam.id,
    name: exam.name,
    date: exam.date,
    correct: exam.correct,
    incorrect: exam.incorrect,
    empty: exam.empty,
    subjects: exam.subjects.map(subject => ({ correct: subject.correct, incorrect: subject.incorrect, empty: subject.empty })),
    parts: exam.parts.map(part => ({ id: part.id, correct: part.correct, incorrect: part.incorrect, empty: part.empty })),
    excluded: exam.excluded,
    note: exam.note ?? null,
  }));
}

function toAnalytics(exams: CalculatedExam[], trend: readonly (number | null)[]): AnalyticsExam[] {
  return exams.map((exam, index) => ({
    id: exam.id,
    name: exam.name,
    date: exam.date,
    net: exam.net,
    trend: trend[index] ?? null,
    outperformed: exam.outperformed,
    index: exam.index,
    accuracy: exam.accuracy,
    dps: exam.dps,
    subjects: exam.subjects.map(subject => ({
      relative: subject.relative,
      index: subject.index,
      accuracy: subject.accuracy,
      dps: subject.dps,
    })),
  }));
}

export default async function TytDashboard({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const requested = queryValue(query.range);
  const range = requested === "5" || requested === "10" ? requested : "all";
  const current = await requireSession(`/yks27/tyt/dashboard${queryValue(query.range) ? `?range=${range}` : ""}`);
  const [examRows, target] = await Promise.all([getExams(), getTargetNet()]);
  const all = examRows.map(exam => ({ ...calculateExam(exam), id: exam.id }));
  const latest = all.at(-1);
  const previous = all.at(-2);
  if (!latest) return <EmptyDashboard admin={current.role === "admin"} />;
  const studyAnalysis = await loadStudyAnalysis(latest.id, false).catch(() => null);
  const exams = visibleSlice(all, range);
  // Excluded exams are skipped by the averages but stay on the chart. The shared range filter only hides exams.
  const included = all.map(exam => !exam.excluded);
  const excludedCount = included.filter(item => !item).length;
  const comparison = recentComparison(all.map(exam => exam.net), included);
  const trend = visibleSlice(movingAverage3Included(all.map(exam => exam.net), included), range);
  const chartExams: ChartExam[] = exams.map(exam => ({ id: exam.id, name: exam.name, date: exam.date, muted: exam.excluded, note: exam.note ?? null }));
  const points = toAnalytics(exams, trend);
  const studyPriority: StudyPriority | undefined = await loadTopicAnalysis(topicRange(range))
    .then(analysis => {
      const subjectNames = new Map(analysis.subjects.map(subject => [subject.id, subject.name]));
      const view = buildTopicView(analysis, { subjectId: "", query: "", sort: "impact" });
      return {
        hasObservations: view.hasEnoughObservations,
        items: view.impactTop.map(topic => ({
          id: topic.id,
          name: topic.name,
          subjectName: subjectNames.get(topic.subjectId) ?? topic.subjectId,
          lost: lostNetOf(topic.metrics) ?? 0,
          wrong: topic.metrics.wrong,
          blank: topic.metrics.blank,
          exams: topic.metrics.exams,
        })),
      };
    })
    .catch(() => undefined);
  return <main className="yks-page"><div className="mx-auto max-w-7xl">
    <header className="mb-5">
      <h1 id="yks-content" tabIndex={-1} className="text-3xl font-semibold tracking-tight">TYT gelişimin</h1>
      <p className="mt-2 text-sm leading-6 text-muted">Son deneme: <Link href={`/yks27/tyt/${latest.id}`} className="text-foreground hover:underline">{latest.name}</Link> · {dateLabel(latest.date)}</p>
    </header>
    <StudyDashboardSummary analysis={studyAnalysis} examId={latest.id} />
    <SummaryCards latest={latest} previous={previous} comparison={comparison} excludedCount={excludedCount} />
    <LostNet exams={exams} range={topicRange(range)} priority={studyPriority} />
    <SubjectHeatmap exams={exams} all={all.filter(exam => !exam.excluded)} />
    <AnswerDistribution exams={toDistributionExams(exams)} />
    <div className="w-full min-w-0">
      <Comparisons latest={latest} first={all[0]} />
      <section aria-labelledby="trend-heading" className="mb-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="trend-heading" className="text-lg font-semibold">Net gelişimi</h2>
          <RangeControl value={range} label="Grafik dönemi" />
        </div>
        {current.role === "admin" ? <TargetForm target={target} /> : null}
        <p className="mb-3 text-xs text-muted">{exams.length} / {all.length} deneme · {dateLabel(exams[0].date)} — {dateLabel(latest.date)}{excludedCount > 0 ? ` · ${excludedCount} trendden hariç` : ""}</p>
        <Chart
          exams={chartExams}
          title="Toplam net ve sınav ortalaması"
          description="Her denemede netin ile o sınavın katılımcı ortalamasını karşılaştır."
          unit=" net"
          reference={target ?? undefined}
          referenceNote={target !== null ? `Kesikli çizgi hedef toplam netini (${number(target)}) gösterir.` : undefined}
          series={[
            { label: "Toplam net", color: "var(--chart-primary)", values: points.map(exam => exam.net) },
            { label: "Sınav ortalaması", color: "var(--chart-secondary)", values: exams.map(exam => exam.average) },
          ]}
        />
      </section>
      <ScoreRankTrend
        exams={exams.map(exam => ({ id: exam.id, name: exam.name, date: exam.date, score: exam.score ?? null, estimates: exam.estimates ?? [], muted: exam.excluded, note: exam.note ?? null }))}
        admin={current.role === "admin"}
      />
      <SubjectSnapshot latest={latest} />
      <LazyDetails label="Ayrıntılı analiz · Performans, doğruluk ve DPS">
        <AdvancedAnalytics exams={points} trendIncludesHidden={range !== "all" && exams.length < all.length} />
      </LazyDetails>
    </div>
  </div></main>;
}
