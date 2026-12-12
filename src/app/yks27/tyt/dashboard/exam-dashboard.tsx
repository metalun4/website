import { requireSession } from "@/lib/session";
import { getAytExams, getExams, getTargetNet } from "@/lib/exams";
import { getDatabase } from "@/lib/db/connection";
import { readTargetNet } from "@/lib/db/coach";
import { commonHref, scopeHref, trackKey, type AytScope, type YksScope } from "@/lib/yks-scope";
import { DashboardHeader, netChange, SubjectSnapshot } from "../../dashboard-ui";
import { aytBreakdowns, aytTrackLabels, aytTracks } from "../../ayt/data";
import { loadStudyAnalysis } from "@/lib/topic-study";
import { loadTopicAnalysis } from "@/lib/topic-analysis";
import { lostNetOf, topicRange } from "@/lib/topic-stats";
import { buildTopicView } from "@/lib/topic-view";
import { queryValue, type Query } from "@/lib/yks-navigation";
import { yks26AytNet } from "@/lib/yks26-ayt";
import { yks26TytNet } from "@/lib/yks26-tyt";
import { LazyDetails } from "../../lazy-details";
import { AdvancedAnalytics, type AnalyticsExam } from "../analytics";
import Chart from "../chart";
import type { ChartExam } from "../chart-model";
import { dateLabel, difference, calculateExam, number, tytBreakdown, visibleSlice } from "../data";
import { lostNet, movingAverage3Included, recentComparison, type DistributionExam, type RecentComparison } from "../coach-model";
import { AnswerDistribution } from "./answer-distribution";
import { LostNet, type StudyPriority } from "./lost-net";
import { StudyDashboardSummary } from "./study-summary";
import { SubjectHeatmap } from "./subject-heatmap";
import { ScoreTrend } from "./score-trend";
import { TargetForm } from "./target-form";

import { SummaryStrip, WorkspaceEmpty } from "../../workspace-ui";
import { RangeControl } from "../../url-controls";

type CalculatedExam = ReturnType<typeof calculateExam> & { id: string };
type AytLatestExams = Record<AytScope, Pick<CalculatedExam, "net" | "date"> | undefined>;

function EmptyDashboard({ admin, scope, title, query, target, aytLatest }: { admin: boolean; scope: YksScope; title: string; query: Query; target: number | null; aytLatest?: AytLatestExams }) {
  return <main className="yks-page yks-dashboard"><div>
    <DashboardHeader title={title} scope={scope} section="dashboard" query={query} />
    <WorkspaceEmpty title="Henüz deneme kaydı yok" href={admin ? commonHref(scope, "/yks27/admin") : scopeHref(scope, "")} action={admin ? "İlk denemeyi ekle" : "Denemelere git"}>İlk deneme eklendiğinde gelişim grafiklerin burada görünecek.</WorkspaceEmpty>
    {aytLatest && <div className="mt-5"><Comparisons aytLatest={aytLatest} /></div>}
    {scope !== "tyt" && <div className="mt-5">
      {admin ? <TargetForm key={scope} target={target} track={scope} /> : target !== null && <p className="text-sm text-muted">Hedef toplam net {number(target)}</p>}
    </div>}
  </div></main>;
}
function SummaryCards({ latest, previous, comparison, excludedCount, questions, showAverage }: { latest: CalculatedExam; previous?: CalculatedExam; comparison: RecentComparison; excludedCount: number; questions: number; showAverage: boolean }) {
  const recentDetail = comparison.baseline === null
    ? "Önceki sonuç yok"
    : `Ortalama ${number(comparison.baseline)}${excludedCount ? " · hariç tutulanlar sayılmaz" : ""}`;
  return <SummaryStrip label="Son sınav özeti" items={[
    { label: "Toplam net", value: number(latest.net), detail: `${questions} soru`, lead: true },
    { label: "Öncekine göre", ...netChange(previous ? difference(latest.net, previous.net) : null), detail: previous ? dateLabel(previous.date) : "İlk denemen" },
    ...(showAverage ? [{ label: "Sınav ortalamasına göre", ...netChange(latest.relative), detail: latest.average === null ? "Ortalama yok" : `Ortalama ${number(latest.average)}` }] : []),
    { label: comparison.count ? `Önceki ${comparison.count} denemeye göre` : "Önceki denemelere göre", ...netChange(comparison.difference), detail: recentDetail },
  ]} />;
}

function Comparisons({ latest, first, aytLatest }: { latest?: CalculatedExam; first?: CalculatedExam; aytLatest?: AytLatestExams }) {
  const items = [];
  if (latest && first) {
    items.push({ label: "İlk denemeyle net farkı", ...netChange(difference(latest.net, first.net)), detail: `İlk deneme: ${number(first.net)} net` });
  }
  if (aytLatest) {
    for (const track of aytTracks) {
      const exam = aytLatest[track];
      const reference = yks26AytNet[track];
      items.push({
        label: `YKS 2026 AYT · ${aytTrackLabels[track]} net farkı`,
        ...netChange(difference(exam?.net ?? null, reference)),
        detail: <>
          YKS 2026: {number(reference)} net<br />
          {exam ? <>
            {exam.net === null ? "Son deneme neti yok" : `Son deneme: ${number(exam.net)} net`}<br />
            <time dateTime={exam.date}>{dateLabel(exam.date)}</time>
          </> : "Son deneme yok"}
        </>,
      });
    }
  } else if (latest) {
    items.push({ label: "YKS26 TYT ile net farkı", ...netChange(difference(latest.net, yks26TytNet)), detail: `YKS 2026: ${number(yks26TytNet)} net` });
  }
  return <SummaryStrip label="Sınav karşılaştırmaları" className={aytLatest ? "yks-comparisons yks-ayt-comparisons" : "yks-comparisons"} items={items} />;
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
  const title = ayt ? `AYT gelişimin (${trackLabel})` : "TYT gelişimin";
  const requested = queryValue(query.range);
  const range = requested === "5" || requested === "10" ? requested : "all";
  const search = new URLSearchParams();
  if (requested) search.set("range", range);
  const current = await requireSession(scopeHref(scope, "dashboard", search));
  const otherTrack = scope === "say" ? "ea" : "say";
  const [examRows, target, otherTrackExams] = await Promise.all([
    ayt ? getAytExams(scope) : getExams(),
    ayt ? readTargetNet(getDatabase(), trackKey(scope)) : getTargetNet(),
    ayt ? getAytExams(otherTrack) : undefined,
  ]);
  const all = examRows.map(exam => ({ ...calculateExam(exam, breakdown), id: exam.id }));
  const latest = all.at(-1);
  const previous = all.at(-2);
  const otherTrackExam = otherTrackExams?.at(-1);
  const otherLatest = otherTrackExam && calculateExam(otherTrackExam, aytBreakdowns[otherTrack]);
  const aytLatest = ayt ? { say: scope === "say" ? latest : otherLatest, ea: scope === "ea" ? latest : otherLatest } : undefined;
  if (!latest) return <EmptyDashboard admin={current.role === "admin"} scope={scope} title={title} query={query} target={target} aytLatest={aytLatest} />;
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
  const selectedRange = topicRange(range);
  const priorityPromise = loadTopicAnalysis(selectedRange, scope)
    .then(analysis => {
      const subjectNames = new Map(analysis.subjects.map(subject => [subject.id, subject.name]));
      function priorityFor(subjectId: string): StudyPriority {
        const view = buildTopicView(analysis, { subjectId, query: "", sort: "impact" });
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
      }
      return {
        all: priorityFor(""),
        bySubject: Object.fromEntries(breakdown.parts.map(part => [part.id, priorityFor(part.id)])),
      };
    })
    .catch(() => undefined);
  const [studyAnalysis, studyPriority] = await Promise.all([studyPromise, priorityPromise]);
  const hiddenInRange = exams.filter(exam => exam.excluded).length;
  return <main className="yks-page yks-dashboard"><div>
    <DashboardHeader title={title} scope={scope} section="dashboard" query={query} latest={latest} />
    <SummaryCards latest={latest} previous={previous} comparison={comparison} excludedCount={excludedCount} questions={breakdown.questions} showAverage={!ayt || latest.average !== null} />

    <section aria-labelledby="trend-heading" className="mb-7">
      <div className="yks-trend-toolbar">
        <div>
          <h2 id="trend-heading" className="text-lg font-semibold">Net gelişimi</h2>
          <p className="mt-1 text-xs text-muted" aria-live="polite">
            {exams.length} / {all.length} deneme · {dateLabel(exams[0].date)} – {dateLabel(latest.date)}
            {hiddenInRange > 0 && ` · ${hiddenInRange} trendden hariç`}
          </p>
        </div>
        <RangeControl value={range} label="Grafik dönemi" />
      </div>
      <div className="yks-trend-layout">
        <div className="min-w-0">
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
          {current.role === "admin" && <div className="mt-3"><TargetForm key={scope} target={target} track={ayt ? scope : undefined} /></div>}
        </div>
        <div className="min-w-0">
          <SubjectSnapshot latest={latest} subjects={breakdown.subjects} scope={scope} />
          <StudyDashboardSummary analysis={studyAnalysis} examId={latest.id} scope={scope} readOnly={current.role !== "admin"} />
        </div>
      </div>
      <Comparisons latest={latest} first={all[0]} aytLatest={aytLatest} />
    </section>

    <LostNet key={scope} rows={lostNet(exams, exam => !exam.excluded, breakdown.parts)} examCount={exams.length} hidden={hiddenInRange} range={selectedRange} priority={studyPriority} scope={scope} />
    <SubjectHeatmap exams={exams} all={all.filter(exam => !exam.excluded)} scope={scope} parts={breakdown.parts} />
    <div className="grid gap-x-6 lg:grid-cols-2">
      <ScoreTrend exams={exams.map(exam => ({ id: exam.id, name: exam.name, date: exam.date, score: exam.score ?? null, href: scopeHref(scope, exam.id), muted: exam.excluded, note: exam.note ?? null }))} label={`${trackLabel} puanı`} />
      <AnswerDistribution key={scope} exams={toDistributionExams(exams)} examScope={scope} breakdown={breakdown} />
    </div>
    <LazyDetails label="Ayrıntılı analiz · Performans, doğruluk ve DPS">
      <AdvancedAnalytics key={scope} exams={points} subjects={ayt ? breakdown.subjects : undefined} showOverallIndex={showAverage} trendIncludesHidden={range !== "all" && exams.length < all.length} />
    </LazyDetails>
  </div></main>;
}
