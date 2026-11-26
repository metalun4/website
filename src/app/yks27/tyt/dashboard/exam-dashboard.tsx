import Link from "next/link";
import { requireSession } from "@/lib/session";
import { getAytExams, getExams, getTargetNet } from "@/lib/exams";
import { getDatabase } from "@/lib/db/connection";
import { readTargetNet } from "@/lib/db/coach";
import { commonHref, scopeHref, trackKey, type YksScope } from "@/lib/yks-scope";
import { ScopeSwitch } from "../../scope-switch";
import { aytBreakdowns, aytTrackLabels } from "../../ayt/data";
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
import { dateLabel, difference, calculateExam, number, tytBreakdown, visibleSlice, type ExamSection } from "../data";
import { movingAverage3Included, recentComparison, type DistributionExam, type RecentComparison } from "../coach-model";
import { AnswerDistribution } from "./answer-distribution";
import { LostNet, type StudyPriority } from "./lost-net";
import { StudyDashboardSummary } from "./study-summary";
import { SubjectHeatmap } from "./subject-heatmap";
import { ScoreTrend } from "./score-trend";
import { TargetForm } from "./target-form";

import { SummaryStrip, WorkspaceEmpty } from "../../workspace-ui";
import { RangeControl } from "../../url-controls";
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from "@/components/ui/table";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";

type CalculatedExam = ReturnType<typeof calculateExam> & { id: string };

function signed(value: number | null) {
  return number(value, 2, true);
}

function EmptyDashboard({ admin, scope, title, query, target }: { admin: boolean; scope: YksScope; title: string; query: Query; target: number | null }) {
  return <main className="yks-page"><div className="mx-auto max-w-7xl">
    <h1 id="yks-content" tabIndex={-1} className="mb-6">{title}</h1>
    <ScopeSwitch scope={scope} section="dashboard" query={query} />
    <WorkspaceEmpty title="Henüz deneme kaydı yok" href={admin ? commonHref(scope, "/yks27/admin") : scopeHref(scope, "")} action={admin ? "İlk denemeyi ekle" : "Denemelere git"}>İlk deneme eklendiğinde gelişim grafiklerin burada görünecek.</WorkspaceEmpty>
    {scope !== "tyt" && <div className="mt-5">
      {admin ? <TargetForm key={scope} target={target} track={scope} /> : target !== null && <p className="text-sm text-muted">Hedef toplam net {number(target)}</p>}
    </div>}
  </div></main>;
}
function SummaryCards({ latest, previous, comparison, excludedCount, questions, showAverage }: { latest: CalculatedExam; previous?: CalculatedExam; comparison: RecentComparison; excludedCount: number; questions: number; showAverage: boolean }) {
  const exclusionNote = excludedCount > 0 ? " · hariç tutulanlar sayılmaz" : "";
  const recentDetail = comparison.baseline === null
    ? "Karşılaştırılacak önceki deneme yok"
    : `Önceki ${comparison.count} denemenin ortalaması: ${number(comparison.baseline)}`;
  return <SummaryStrip label="Son sınav özeti" items={[
    { label: "Son toplam net", value: number(latest.net), detail: `${questions} soru üzerinden`, lead: true },
    { label: "Önceki denemeye göre", value: previous ? signed(difference(latest.net, previous.net)) : "—", detail: previous ? `${dateLabel(previous.date)} tarihine göre` : "İlk denemen" },
    ...(showAverage ? [{ label: "Ortalamaya göre", value: signed(latest.relative), detail: `Sınav ortalaması: ${number(latest.average)}` }] : []),
    { label: "Son 3 deneme ortalamasına göre", value: comparison.baseline === null ? "—" : signed(comparison.difference), detail: `${recentDetail}${exclusionNote}` },
  ]} />;
}
function Comparisons({ latest, first, scope }: { latest: CalculatedExam; first: CalculatedExam; scope: YksScope }) {
  return <SummaryStrip label="Sınav karşılaştırmaları" className="yks-comparisons" items={[
    { label: "İlk denemeye göre gelişim", value: signed(difference(latest.net, first.net)), detail: `Net farkı · İlk deneme: ${number(first.net)}` },
    ...(scope === "tyt" ? [{ label: "YKS 2026 TYT’ye göre gelişim", value: signed(difference(latest.net, yks26TytNet)), detail: <>Net farkı · YKS26 TYT: {number(yks26TytNet)}<br />Puan farkı: {signed(difference(latest.score ?? null, yks26Tyt.score))}</> }] : []),
  ]} />;
}
function SubjectSnapshot({ latest, subjects, scope }: { latest: CalculatedExam; subjects: readonly ExamSection[]; scope: YksScope }) {
  return <Card className="yks-subject-card mb-7"><CardHeader className="yks-band"><CardTitle><h2 id="subject-heading">Son denemede derslerin</h2></CardTitle><Link href={scopeHref(scope, "topics")} className="text-sm text-accent hover:underline">Konu başarısını incele</Link></CardHeader><CardContent className="yks-subject-content"><Table className="yks-karne"><TableHeader><TableRow><TableHead scope="col">Ders</TableHead><TableHead scope="col">Net / Soru</TableHead><TableHead scope="col">D</TableHead><TableHead scope="col">Y</TableHead><TableHead scope="col">B</TableHead></TableRow></TableHeader><TableBody>{subjects.map((subject,index) => <TableRow key={subject.key}><TableHead scope="row">{subject.label}</TableHead><TableCell>{number(latest.subjects[index].net)} / {subject.questions}</TableCell><TableCell data-outcome="correct">{number(latest.subjects[index].correct,0)}</TableCell><TableCell data-outcome="incorrect">{number(latest.subjects[index].incorrect,0)}</TableCell><TableCell>{number(latest.subjects[index].empty,0)}</TableCell></TableRow>)}</TableBody></Table><p className="px-6 py-3 text-sm"><Link href={`${scopeHref(scope, latest.id)}#konu-analizi`} className="text-accent hover:underline">Soru analizini incele</Link></p></CardContent></Card>;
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
    parts: exam.parts.map(part => ({ id: part.id, questions: part.questions, correct: part.correct, incorrect: part.incorrect, empty: part.empty })),
    excluded: exam.excluded,
    note: exam.note ?? null,
  }));
}

function toAnalytics(exams: CalculatedExam[], trend: readonly (number | null)[], scope: YksScope): AnalyticsExam[] {
  return exams.map((exam, index) => ({
    id: exam.id,
    name: exam.name,
    date: exam.date,
    href: scopeHref(scope, exam.id),
    muted: exam.excluded,
    note: exam.note,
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

export async function ExamDashboard({ query, scope }: { query: Query; scope: YksScope }) {
  const ayt = scope !== "tyt";
  const breakdown = ayt ? aytBreakdowns[scope] : tytBreakdown;
  const trackLabel = ayt ? aytTrackLabels[scope] : "TYT";
  const title = ayt ? `AYT gelişimin · ${trackLabel}` : "TYT gelişimin";
  const requested = queryValue(query.range);
  const range = requested === "5" || requested === "10" ? requested : "all";
  const search = new URLSearchParams();
  if (requested) search.set("range", range);
  const current = await requireSession(scopeHref(scope, "dashboard", search));
  const [examRows, target] = await Promise.all([
    ayt ? getAytExams(scope) : getExams(),
    ayt ? readTargetNet(getDatabase(), trackKey(scope)) : getTargetNet(),
  ]);
  const all = examRows.map(exam => ({ ...calculateExam(exam, breakdown), id: exam.id }));
  const latest = all.at(-1);
  const previous = all.at(-2);
  if (!latest) return <EmptyDashboard admin={current.role === "admin"} scope={scope} title={title} query={query} target={target} />;
  const studyPromise = loadStudyAnalysis(latest.id, false, scope).catch(() => null);
  const exams = visibleSlice(all, range);
  // Excluded exams are skipped by the averages but stay on the chart. The shared range filter only hides exams.
  const included = all.map(exam => !exam.excluded);
  const excludedCount = included.filter(item => !item).length;
  const comparison = recentComparison(all.map(exam => exam.net), included);
  const trend = visibleSlice(movingAverage3Included(all.map(exam => exam.net), included), range);
  const chartExams: ChartExam[] = exams.map(exam => ({ id: exam.id, name: exam.name, date: exam.date, href: scopeHref(scope, exam.id), muted: exam.excluded, note: exam.note ?? null }));
  const showAverage = !ayt || exams.some(exam => exam.average !== null);
  const points = toAnalytics(exams, trend, scope);
  const priorityPromise: Promise<StudyPriority | undefined> = loadTopicAnalysis(topicRange(range), scope)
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
  const [studyAnalysis, studyPriority] = await Promise.all([studyPromise, priorityPromise]);
  return <main className="yks-page"><div className="mx-auto max-w-7xl">
    <header className="mb-5">
      <h1 id="yks-content" tabIndex={-1} className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-muted">Son deneme: <Link href={scopeHref(scope, latest.id)} className="text-foreground hover:underline">{latest.name}</Link> · {dateLabel(latest.date)}</p>
    </header>
    <ScopeSwitch scope={scope} section="dashboard" query={query} />
    <StudyDashboardSummary analysis={studyAnalysis} examId={latest.id} scope={scope} />
    <SummaryCards latest={latest} previous={previous} comparison={comparison} excludedCount={excludedCount} questions={breakdown.questions} showAverage={!ayt || latest.average !== null} />
    <LostNet exams={exams} range={topicRange(range)} priority={studyPriority} scope={scope} parts={breakdown.parts} />
    <SubjectHeatmap exams={exams} all={all.filter(exam => !exam.excluded)} scope={scope} parts={breakdown.parts} />
    <AnswerDistribution key={scope} exams={toDistributionExams(exams)} examScope={scope} breakdown={breakdown} />
    <div className="w-full min-w-0">
      <Comparisons latest={latest} first={all[0]} scope={scope} />
      <section aria-labelledby="trend-heading" className="mb-7">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 id="trend-heading" className="text-lg font-semibold">Net gelişimi</h2>
          <RangeControl value={range} label="Grafik dönemi" />
        </div>
        {current.role === "admin" ? <TargetForm key={scope} target={target} track={ayt ? scope : undefined} /> : null}
        <p className="mb-3 text-xs text-muted">{exams.length} / {all.length} deneme · {dateLabel(exams[0].date)} — {dateLabel(latest.date)}{excludedCount > 0 ? ` · ${excludedCount} trendden hariç` : ""}</p>
        <Chart
          exams={chartExams}
          title={showAverage ? "Toplam net ve sınav ortalaması" : "Toplam net"}
          description={showAverage ? "Her denemede netin ile o sınavın katılımcı ortalamasını karşılaştır." : `${trackLabel} puan türünde deneme başına toplam net.`}
          unit=" net"
          reference={target ?? undefined}
          referenceNote={target !== null ? `Kesikli çizgi hedef toplam netini (${number(target)}) gösterir.` : undefined}
          series={[
            { label: "Toplam net", color: "var(--chart-primary)", values: points.map(exam => exam.net) },
            ...(showAverage ? [{ label: "Sınav ortalaması", color: "var(--chart-secondary)", values: exams.map(exam => exam.average) }] : []),
          ]}
        />
      </section>
      <ScoreTrend exams={exams.map(exam => ({ id: exam.id, name: exam.name, date: exam.date, score: exam.score ?? null, href: scopeHref(scope, exam.id), muted: exam.excluded, note: exam.note ?? null }))} label={`${trackLabel} puanı`} />
      <SubjectSnapshot latest={latest} subjects={breakdown.subjects} scope={scope} />
      <LazyDetails label="Ayrıntılı analiz · Performans, doğruluk ve DPS">
        <AdvancedAnalytics key={scope} exams={points} subjects={ayt ? breakdown.subjects : undefined} showOverallIndex={showAverage} trendIncludesHidden={range !== "all" && exams.length < all.length} />
      </LazyDetails>
    </div>
  </div></main>;
}
