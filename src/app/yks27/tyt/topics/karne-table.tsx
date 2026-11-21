"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import { readingLabels, topicGroupIds, type TopicMetrics, type PerformanceReading, type TopicQueryParams } from "@/lib/topic-stats";
import { TopicLink, useGroupState } from "./group-state";
import type { VisibleGroup, VisibleTopic } from "@/lib/topic-view";
import { number, formatPercent } from "../data";
import { TopicTableKey, topicColumns } from "./topic-help";

const rate = (value: number | null) => value === null ? "—" : formatPercent(value);

function Success({ metrics }: { metrics: TopicMetrics }) {
  if (metrics.success === null) return <span>Soru yok</span>;
  return <div className="yks-success"><Progress value={metrics.success * 100} aria-label={`Başarı ${rate(metrics.success)}`} /><span>{number(metrics.success * 100, 0)}</span></div>;
}
function Cells({ metrics, reading, detail }: { metrics: TopicMetrics; reading: PerformanceReading; detail: boolean }) {
  return <><TableCell>{metrics.valid}</TableCell><TableCell data-outcome="correct">{metrics.correct}</TableCell><TableCell data-outcome="incorrect">{metrics.wrong}</TableCell><TableCell>{metrics.blank}</TableCell><TableCell><Success metrics={metrics} /></TableCell>{detail ? <><TableCell className="yks-extra-col">{rate(metrics.attempt)}</TableCell><TableCell className="yks-extra-col">{rate(metrics.accuracy)}</TableCell><TableCell className="yks-extra-col">{number(metrics.net)}</TableCell><TableCell className="yks-extra-col">{metrics.exams}</TableCell><TableCell className="yks-extra-col"><Badge variant="outline">{readingLabels[reading]}</Badge></TableCell></> : null}</>;
}
function ExtraMetrics({ metrics, reading }: { metrics: TopicMetrics; reading: PerformanceReading }) {
  return <dl className="yks-extra-metrics">
    <div><dt>Deneme oranı</dt><dd>{rate(metrics.attempt)}</dd></div><div><dt>Denenenlerde doğruluk</dt><dd>{rate(metrics.accuracy)}</dd></div>
    <div><dt>Net</dt><dd>{number(metrics.net)}</dd></div><div><dt>Deneme sayısı</dt><dd>{metrics.exams}</dd></div>
    <div><dt className="sr-only">Performans</dt><dd><Badge variant="outline">{readingLabels[reading]}</Badge></dd></div>
    {metrics.cancelled ? <div><dt>Başarıya katılmayan iptal</dt><dd>{metrics.cancelled}</dd></div> : null}
  </dl>;
}
function TopicRows({ topic, detail, params }: { topic: VisibleTopic; detail: boolean; params: TopicQueryParams }) {
  return <>
    <TableRow className="yks-child-row">
      <TableHead scope="row">
        <TopicLink id={`konu-satir-${topic.id}`} params={{ ...params, topic: topic.id, questions: undefined }} className="hover:text-accent hover:underline" prefetch={false}>
          <span>{topic.name}{!detail && topic.reading === "insufficient" ? <span className="block text-xs text-muted">{readingLabels.insufficient}</span> : null}</span>
        </TopicLink>
        {topic.needsReview ? <span className="block text-xs text-muted">Konu adı inceleme bekliyor</span> : null}
      </TableHead>
      <Cells metrics={topic.metrics} reading={topic.reading} detail={detail} />
    </TableRow>
    {detail ? <TableRow className="yks-detail-row yks-child-row"><TableCell colSpan={6}><ExtraMetrics metrics={topic.metrics} reading={topic.reading} /></TableCell></TableRow> : null}
  </>;
}

function GroupRows({ group, detail, params, open, toggle }: { group: VisibleGroup; detail: boolean; params: TopicQueryParams; open: boolean; toggle?: (id: string, open: boolean) => void }) {
  const contentId = `alt-konular-${group.id}`;
  const name = <span>{group.name}{!detail && group.reading === "insufficient" ? <span className="block text-xs text-muted">{readingLabels.insufficient}</span> : null}</span>;
  const hasTopics = group.topics.length > 0;
  return <>
    <TableBody id={`grup-${group.id}`}>
      <TableRow className={group.metrics.valid ? undefined : "yks-empty-row"}>
        <TableHead scope="row">{hasTopics ? <button type="button" className="yks-row-toggle" aria-expanded={open} aria-controls={contentId} onClick={() => toggle?.(group.id, !open)}><ChevronRight aria-hidden="true" />{name}</button> : name}</TableHead>
        <Cells metrics={group.metrics} reading={group.reading} detail={detail} />
      </TableRow>
      {detail ? <TableRow className="yks-detail-row"><TableCell colSpan={6}><ExtraMetrics metrics={group.metrics} reading={group.reading} /></TableCell></TableRow> : null}
    </TableBody>
    {hasTopics ? <TableBody id={contentId} hidden={!open}>{open ? group.topics.map(topic => <TopicRows key={topic.id} topic={topic} detail={detail} params={params} />) : null}</TableBody> : null}
  </>;
}

const extraLabels = ["Deneme oranı", "Denenenlerde doğruluk", "Net", "Deneme sayısı", "Performans"];

function KarneHeader({ detail, showKey }: { detail: boolean; showKey?: boolean }) {
  const [keyOpen, setKeyOpen] = useState(false);
  const keyId = useId();

  return <TableHeader>
    <TableRow>
      <TableHead scope="col" aria-label={showKey ? "Konu Adı" : undefined}>
        {showKey ? <div className="flex flex-wrap items-center gap-x-1.5">
          <span>Konu Adı</span>
          <button type="button" aria-expanded={keyOpen} aria-controls={keyId} onClick={() => setKeyOpen(open => !open)} className="-my-1 min-h-6 min-w-6 cursor-pointer rounded-sm px-1 text-xs font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent aria-expanded:bg-accent-soft max-[767px]:min-h-11 max-[767px]:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            Sütunlar
          </button>
        </div> : "Konu Adı"}
      </TableHead>
      {topicColumns.map(([label, definition]) => <TableHead scope="col" key={label} title={definition}>{label}</TableHead>)}
      {detail ? extraLabels.map(label => <TableHead key={label} scope="col" className="yks-extra-col">{label}</TableHead>) : null}
    </TableRow>
    {showKey ? <TableRow hidden={!keyOpen} className="bg-surface-muted">
      <TableCell colSpan={6}><TopicTableKey id={keyId} /></TableCell>
      {detail ? <TableCell colSpan={5} className="yks-extra-col" /> : null}
    </TableRow> : null}
  </TableHeader>;
}

export function KarneTable({ groups, topics, detail, params, caption, showKey }: { groups?: VisibleGroup[]; topics?: VisibleTopic[]; detail: boolean; params: TopicQueryParams; caption: string; showKey?: boolean }) {
  const state = useGroupState();
  const openGroups = new Set(topicGroupIds(state?.group ?? params.group));
  return <Table className={detail ? "yks-karne yks-karne-detail" : "yks-karne"}><caption className="sr-only">{caption}. SS: Soru sayısı, D: Doğru, Y: Yanlış, B: Boş. Başarı: doğru / geçerli soru.</caption><colgroup><col />{[0,1,2,3].map(i => <col key={i} className="yks-number-col" />)}<col className="yks-success-col" />{detail ? ["attempt", "accuracy", "net", "exams", "reading"].map(name => <col key={name} className={`yks-extra-col yks-${name}-col`} />) : null}</colgroup>
    <KarneHeader detail={detail} showKey={showKey} />
    {groups?.map(group => <GroupRows key={group.id} group={group} detail={detail} params={params} open={openGroups.has(group.id)} toggle={state?.toggle} />)}
    {topics ? <TableBody>{topics.map(topic => <TopicRows key={topic.id} topic={topic} detail={detail} params={params} />)}</TableBody> : null}
  </Table>;
}
