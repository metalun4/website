import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SUBJECTS } from "@/lib/exam-import/types";
import { requireSession } from "@/lib/session";
import { loadTopicAnalysis, loadTopicBreakdown } from "@/lib/topic-analysis";
import { buildTopicView, topicSubjectAllowed, type VisibleSection, type VisibleTopic } from "@/lib/topic-view";
import { MISS_RATE, MIN_EXAMS, MIN_VALID_QUESTIONS, STRONG_RATE, isUuid, lostNetOf, readingLabels, topicGroupIds, topicQuery, topicRange, topicSort, type TopicQueryParams } from "@/lib/topic-stats";
import { queryValue, type Query } from "@/lib/yks-navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { SummaryStrip } from "../../workspace-ui";
import { RangeControl, DetailsSwitch } from "../../url-controls";
import { dateLabel, formatPercent, number } from "../data";
import { GroupStateProvider, TopicLink } from "./group-state";
import { KarneTable } from "./karne-table";
import { TopicDetail } from "./topic-detail";
import { TopicFilters } from "./topic-filters";
import { TopicReportLinks, topicMetricsAnchor, topicRankingsAnchor } from "./topic-help";

export const metadata: Metadata = { title: "Konu Başarı Analizi | YKS 2027", description: "TYT denemelerinde konu gruplarına göre doğru, yanlış, boş ve net dağılımı.", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const wholePercent = new Intl.NumberFormat("tr-TR", { style: "percent", maximumFractionDigits: 0 });
const rateLabel = (value: number | null) => value === null ? "Soru yok" : formatPercent(value);
const jumpLinkClass = "yks-topic-jump-link inline-flex shrink-0 items-center whitespace-nowrap rounded-full border bg-card px-2 py-1.5 text-xs text-muted hover:border-accent hover:text-accent sm:px-3";

function TopicEmpty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <Empty>
    <EmptyHeader>
      <h2 className="text-lg font-medium tracking-tight">{title}</h2>
      <EmptyDescription>{children}</EmptyDescription>
    </EmptyHeader>
    {action ? <EmptyContent>{action}</EmptyContent> : null}
  </Empty>;
}

function TopicPriority({ topic, hasEnoughObservations, params }: { topic?: VisibleTopic; hasEnoughObservations: boolean; params: TopicQueryParams }) {
  if (!topic) return <p className="mb-4 text-sm text-muted sm:mb-6">{hasEnoughObservations
    ? "Yeterli gözlemi olan konularda yanlış veya boş soru yok."
    : `Çalışma önceliği için bir konuda en az ${MIN_EXAMS} denemeden ${MIN_VALID_QUESTIONS} geçerli soru gerekir.`}</p>;

  return <section aria-labelledby="topic-priority-heading" className="yks-topic-priority mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2.5 sm:mb-6 sm:gap-x-4 sm:px-4 sm:py-3">
    <div className="min-w-0 flex-1 basis-32 sm:basis-40">
      <h2 id="topic-priority-heading" className="text-xs text-muted">Çalışma önceliği</h2>
      <p className="wrap-anywhere text-base font-semibold">{topic.name}</p>
      <p className="text-xs text-muted">{topic.metrics.wrong} yanlış · {topic.metrics.blank} boş · {topic.metrics.exams} deneme · {number(lostNetOf(topic.metrics) ?? 0, 2)} net kayıp</p>
    </div>
    <Button asChild variant="outline">
      <TopicLink id={`konu-oneri-${topic.id}`} params={{ ...params, topic: topic.id, questions: "missed" }}>Soruları incele</TopicLink>
    </Button>
  </section>;
}

function TopicJumpLinks({ sections, unassignedCount }: { sections: VisibleSection[]; unassignedCount: number }) {
  return <nav aria-label="Derslere git" className="flex max-w-full flex-wrap gap-1 sm:gap-2">
    {sections.map(section => {
      const [first, ...rest] = section.name.split(" ");
      return <a key={section.id} href={`#ders-${section.id}`} className={jumpLinkClass}>
        {first}{rest.length ? <span className="sr-only sm:not-sr-only">&nbsp;{rest.join(" ")}</span> : null}
      </a>;
    })}
    {unassignedCount ? <a href="#gruplanmamis" className={jumpLinkClass}>Grupsuz<span className="sr-only sm:not-sr-only">&nbsp;konular ({unassignedCount})</span></a> : null}
  </nav>;
}

function SubjectCard({ id, title, aside, children }: { id: string; title: string; aside: ReactNode; children: ReactNode }) {
  const headingId = `${id}-baslik`;
  return <Card id={id} role="region" aria-labelledby={headingId} className="mt-4 scroll-mt-5 [--card-spacing:0px] sm:mt-5">
    <CardHeader className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b-1 bg-accent-soft px-3 py-2.5 sm:px-6 sm:py-3">
      <CardTitle className="font-semibold"><h2 id={headingId}>{title}</h2></CardTitle>
      {aside}
    </CardHeader>
    <CardContent>{children}</CardContent>
  </Card>;
}

function SubjectSection({ section, detail, params, keyTableId }: { section: VisibleSection; detail: boolean; params: TopicQueryParams; keyTableId: string | undefined }) {
  const totals = section.subjects.reduce((sum, { metrics }) => ({
    valid: sum.valid + metrics.valid,
    correct: sum.correct + metrics.correct,
    wrong: sum.wrong + metrics.wrong,
    blank: sum.blank + metrics.blank,
  }), { valid: 0, correct: 0, wrong: 0, blank: 0 });

  return <SubjectCard id={`ders-${section.id}`} title={section.name} aside={
      <p className="text-xs text-muted"><span className="text-foreground">{totals.valid} soru</span> · {totals.correct} D · {totals.wrong} Y · {totals.blank} B</p>
  }>
    {section.subjects.map(subject => <section key={subject.id} aria-label={subject.name}>
      {section.subjects.length > 1 ? <h3 className="yks-subheading">{subject.name} <span className="font-normal text-muted">· {subject.metrics.valid} soru · {rateLabel(subject.metrics.success)}</span></h3> : null}
      {subject.groups.length ? <KarneTable groups={subject.groups} detail={detail} params={params} caption={subject.name} showKey={subject.id === keyTableId} /> : <p className="p-4 text-muted">Bu dersin konu grubu yok.</p>}
      {subject.unassignedQuestions ? <p className="px-3 py-2 text-xs sm:px-6"><a href="#gruplanmamis" className="text-accent underline decoration-accent/35 hover:decoration-accent">{subject.unassignedQuestions} grupsuz soru</a></p> : null}
    </section>)}
  </SubjectCard>;
}

function RankList({ rank, title, topics, params }: { rank: "wrong" | "blank" | "strong"; title: string; topics: VisibleTopic[]; params: TopicQueryParams }) {
  if (!topics.length) return null;
  return <section><h3>{title}</h3><ol>{topics.map(topic => <li key={topic.id}>
    <TopicLink id={`konu-siralama-${rank}-${topic.id}`} params={{ ...params, topic: topic.id, questions: rank === "strong" ? undefined : "missed" }} prefetch={false}>{topic.name}</TopicLink>
    <p>{topic.metrics.valid} soruda {topic.metrics.correct} doğru · {topic.metrics.wrong} yanlış · {topic.metrics.blank} boş · {readingLabels[topic.reading]}</p>
  </li>)}</ol></section>;
}

export default async function TopicAnalysisPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const range = topicRange(queryValue(query.range));
  const sort = topicSort(queryValue(query.sort));
  const requestedSubject = queryValue(query.subject);
  const subject = topicSubjectAllowed(requestedSubject) ? requestedSubject : "";
  const q = queryValue(query.q).trim().slice(0, 100);
  const topicId = queryValue(query.topic);
  const group = query.group === undefined ? "" : topicGroupIds(query.group).join(",") || "none";
  const detail = queryValue(query.view) === "detail";
  const params = {
    range, sort, subject, q, group,
    topic: isUuid(topicId) ? topicId.toLowerCase() : "",
    view: detail ? "detail" : "",
    questions: queryValue(query.questions) === "missed" ? "missed" as const : undefined,
  };
  const session = await requireSession(`/yks27/tyt/topics${topicQuery(params)}`);
  const [analysis, breakdown] = await Promise.all([loadTopicAnalysis(range), params.topic ? loadTopicBreakdown(params.topic, range) : null]);
  const view = buildTopicView(analysis, { subjectId: subject, query: q, sort });
  const subjectName = SUBJECTS.find(item => item.id === subject)?.name;
  const selected = view.topics.find(topic => topic.id === params.topic);
  const missingTopic = params.topic && !breakdown?.topic && !subject && !q;
  const admin = session.role === "admin";
  const dates = analysis.exams.map(exam => exam.examDate).sort();
  const groups = view.sections.flatMap(section => section.subjects.flatMap(row => row.groups));
  const keyTableId = groups[0]?.subjectId;
  const searchGroups = q ? groups.filter(group => group.topics.length).map(group => group.id) : [];
  const hasMatches = view.sections.length > 0 || view.unassigned.length > 0;
  const hasRankings = view.topWrong.length > 0 || view.topBlank.length > 0 || view.topStrong.length > 0;

  return <GroupStateProvider searchGroups={searchGroups} renderedTopic={params.topic} renderedQuestions={params.questions}><main className="yks-page"><div>
    <header className="yks-page-heading yks-topic-heading">
      <div>
        <h1 id="yks-content" tabIndex={-1}>Konu Başarı Analizi</h1>
        <p className="yks-context">{analysis.exams.length} deneme{dates.length ? ` · ${dateLabel(dates[0])}–${dateLabel(dates.at(-1)!)}` : ""}</p>
      </div>
      <div className="yks-heading-actions">
        <RangeControl value={range} />
        <DetailsSwitch checked={detail} />
        {analysis.examTotal && detail && hasMatches ? <TopicReportLinks hasRankings={hasRankings} /> : null}
      </div>
    </header>
    {!analysis.examTotal ? <TopicEmpty title="Henüz deneme kaydı yok" action={admin ? <Button asChild><Link href="/yks27/admin">İlk denemeyi ekle</Link></Button> : null}>İlk deneme eklendiğinde konu grupları burada dolacak.</TopicEmpty> : <>
      <SummaryStrip className="yks-topic-summary" label={subjectName ? `${subjectName} dersi · eşleşen konuların özeti` : "Eşleşen konuların özeti"} items={[
        { label: "Geçerli soru", value: number(view.overall.valid, 0), detail: subjectName ? <span className="font-medium text-foreground">{subjectName} dersi</span> : null },
        { label: "Doğru", value: number(view.overall.correct, 0), tone: "correct" },
        { label: "Yanlış", value: number(view.overall.wrong, 0), tone: "incorrect" },
        { label: "Boş", value: number(view.overall.blank, 0) },
        { label: "Başarı", value: rateLabel(view.overall.success) },
      ]} />
      {hasMatches ? <TopicPriority topic={view.priority} hasEnoughObservations={view.hasEnoughObservations} params={params} /> : null}
      <TopicFilters applied={params}>
        {hasMatches ? <TopicJumpLinks sections={view.sections} unassignedCount={view.unassigned.length} /> : null}
      </TopicFilters>
      {selected && breakdown ? <TopicDetail breakdown={breakdown} subjectName={analysis.subjects.find(item => item.id === selected.subjectId)?.name ?? "Ders"} params={params} /> : null}
      {missingTopic ? <div id="konu-detayi" className="yks-drilldown"><TopicEmpty title="Konu bulunamadı" action={<Button asChild><TopicLink params={{ ...params, topic: undefined }}>Konu listesine dön</TopicLink></Button>}>Listeden başka bir konu aç.</TopicEmpty></div> : null}
      {!hasMatches ? <TopicEmpty title="Bu aramada konu bulunamadı">Başka bir grup veya konu adı ara ya da ders filtresini değiştir.</TopicEmpty> : null}
      {view.sections.map(section => <SubjectSection key={section.id} section={section} detail={detail} params={params} keyTableId={keyTableId} />)}
      {view.unassigned.length ? <SubjectCard id="gruplanmamis" title="Grupsuz konular" aside={admin ? <Button asChild variant="link"><Link href="/yks27/admin/topics">Konu yönetiminde eşle</Link></Button> : null}>
        <p className="px-3 py-3 text-sm text-muted sm:px-6">Bu bölümde bir müfredat grubuna bağlanmamış etiketler yer alır. Geçerli soruları özete dahildir.</p>
        <KarneTable topics={view.unassigned} detail={detail} params={params} caption="Grupsuz konular" showKey={!keyTableId} />
      </SubjectCard> : null}
      {detail && hasMatches ? <>
        {hasRankings ? <section className="mt-8" aria-labelledby={topicRankingsAnchor}>
          <h2 id={topicRankingsAnchor} tabIndex={-1} className="scroll-mt-5 text-lg font-semibold">Öne çıkan konular</h2>
          <div className="yks-priorities">
            <RankList rank="wrong" title="En çok yanlış" topics={view.topWrong} params={params} />
            <RankList rank="blank" title="En çok boş" topics={view.topBlank} params={params} />
            <RankList rank="strong" title="Güçlü performans" topics={view.topStrong} params={params} />
          </div>
        </section> : null}
        <section className="mt-6 max-w-3xl border-t pt-6 text-sm leading-6 text-muted">
          <h2 id={topicMetricsAnchor} tabIndex={-1} className="mb-3 scroll-mt-5 font-semibold text-foreground">Bu sayılar neyi ölçer?</h2>
          <p>Başarı = doğru / geçerli soru. Deneme oranı = cevaplanan / geçerli soru. Denenenlerde doğruluk = doğru / cevaplanan soru. Net = doğru − yanlış / 4. Boşlar başarı hesabına, yalnızca cevaplanan sorular doğruluk hesabına girer.</p>
          <p className="mt-3">Performans yorumları için en az {MIN_EXAMS} deneme ve {MIN_VALID_QUESTIONS} geçerli soru gerekir. Güçlü performansta hem başarı hem denenenlerde doğruluk en az {wholePercent.format(STRONG_RATE)} olur. Yanlış ya da boş payı en az {wholePercent.format(MISS_RATE)} olduğunda daha sık görülen sonuç öne çıkar.</p>
          <p className="mt-3">Eşleşen konularda {view.overall.valid + view.overall.cancelled} soru var. {view.grouped.valid + view.grouped.cancelled} soru gruplu, {view.ungrouped.valid + view.ungrouped.cancelled} soru grupsuz. {view.overall.cancelled ? `${view.overall.cancelled} iptal soru resmi nette doğru sayılır ve konu başarısı hesabının dışında kalır.` : ""}</p>
        </section>
      </> : null}
    </>}
  </div></main></GroupStateProvider>;
}
