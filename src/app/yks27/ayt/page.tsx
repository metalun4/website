import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAytExams, type StoredExam } from "@/lib/exams";
import { requireSession } from "@/lib/session";
import type { Query } from "@/lib/yks-navigation";
import { ExamListFilters, examListFilters } from "../exam-list-filters";
import { commonHref, scopeFromTrack, scopeHref, type AytScope } from "@/lib/yks-scope";
import { ScopeSwitch } from "../scope-switch";
import { WorkspaceEmpty } from "../workspace-ui";
import { calculateExam, dateLabel, number } from "../tyt/data";
import { SubjectResults } from "../tyt/subject-results";
import { aytBreakdowns, aytTrackLabels, aytTracks } from "./data";
import { TrackSummary } from "./track-summary";

export const metadata: Metadata = {
  title: "AYT Denemeleri | YKS 2027",
  description: "AYT denemelerinin Sayısal ve Eşit Ağırlık sonuçları.",
};
export const dynamic = "force-dynamic";

function mergeReports(say: StoredExam[], ea: StoredExam[]) {
  const reports = new Map<string, { id: string; name: string; date: string; tracks: Partial<Record<AytScope, StoredExam>> }>();
  for (const [track, exams] of [["say", say], ["ea", ea]] as const) {
    for (const exam of exams) {
      const report = reports.get(exam.id) ?? { id: exam.id, name: exam.name, date: exam.date, tracks: {} };
      report.tracks[track] = exam;
      reports.set(exam.id, report);
    }
  }
  return [...reports.values()].sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id));
}

export default async function AytList({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const scope = scopeFromTrack(query.track);
  const filters = examListFilters(query);
  const { q, from, to, search } = filters;
  const current = await requireSession(scopeHref(scope, "", search));
  const [say, ea] = await Promise.all([getAytExams("say"), getAytExams("ea")]);
  const all = mergeReports(say, ea);
  const filtered = search.size > 0;
  const term = q.toLocaleLowerCase("tr-TR");
  const reports = all.filter(report => (!term || report.name.toLocaleLowerCase("tr-TR").includes(term))
    && (!from || report.date >= from) && (!to || report.date <= to));
  const admin = current.role === "admin";

  return <main className="yks-page"><div className="mx-auto max-w-7xl">
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div><h1 id="yks-content" tabIndex={-1} className="text-3xl font-semibold tracking-tight">AYT denemeleri</h1><p className="mt-2 text-muted">{all.length} deneme · En yeniden eskiye</p></div>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline"><Link href={scopeHref(scope, "topics")}>Konu başarısı</Link></Button>
        <Button asChild><Link href={scopeHref(scope, "dashboard")}>Gelişim paneli</Link></Button>
      </div>
    </header>
    <ScopeSwitch scope={scope} section="" query={query} />
    {all.length > 0 && <ExamListFilters scope={scope} filters={filters} />}
    {!all.length && <WorkspaceEmpty title="Henüz AYT denemesi yok" href={admin ? commonHref(scope, "/yks27/admin") : undefined} action="İlk denemeyi ekle">{admin ? "İlk AYT raporunu PDF olarak ekleyebilirsin." : "Yönetici bir AYT denemesi eklediğinde sonuçlar burada görünecek."}</WorkspaceEmpty>}
    {filtered && all.length > 0 && <p role="status" className="mb-4 text-muted">{reports.length} / {all.length} deneme gösteriliyor</p>}
    {all.length > 0 && !reports.length && <WorkspaceEmpty title="Bu filtrelere uygun deneme yok" href={scopeHref(scope, "")} action="Tüm denemeleri göster">Deneme adını veya tarih aralığını değiştir.</WorkspaceEmpty>}
    <div className="flex flex-col gap-4">{reports.map(report => {
      const href = scopeHref(report.tracks[scope] ? scope : report.tracks.say ? "say" : "ea", report.id);
      const selected = report.tracks[scope];
      return <Card key={report.id} aria-labelledby={`exam-${report.id}`} className="yks-exam-card">
        <CardHeader className="yks-exam-header">
          <div className="min-w-0">
            <CardTitle><h2 id={`exam-${report.id}`}><Link href={href} prefetch={false} className="break-words hover:text-accent hover:underline">{report.name}</Link></h2></CardTitle>
            <p className="mt-2 text-xs leading-6 text-muted"><time dateTime={report.date}>{dateLabel(report.date)}</time></p>
          </div>
          <Button asChild variant="outline" className="justify-self-start sm:justify-self-end"><Link href={href} prefetch={false} aria-label={`${report.name}: Raporu incele`}>Raporu incele</Link></Button>
        </CardHeader>
        <CardContent className="yks-subject-content">
          <div className="grid border-t border-border sm:grid-cols-2">{aytTracks.map(track => {
            const row = report.tracks[track];
            const result = row && calculateExam(row, aytBreakdowns[track]);
            return <section key={track} className="min-w-0 px-4 py-3 sm:px-5">
              <h3 className="mb-2 font-medium">{aytTrackLabels[track]}</h3>
              {result ? <TrackSummary track={track} net={result.net} score={result.score ?? null} comparison={{
                label: "Genel sıralama",
                value: result.rank === null ? "Veri yok" : `${number(result.rank, 0)} / ${number(result.participants, 0)}`,
              }} /> : <p className="text-sm text-muted">Bu denemede sonuç yok.</p>}
            </section>;
          })}</div>
          {selected && <details className="border-t border-border">
            <summary className="flex min-h-11 items-center px-4 py-3 text-sm font-medium text-accent sm:px-5">Ders sonuçları · {aytTrackLabels[scope]}</summary>
            <SubjectResults exam={calculateExam(selected, aytBreakdowns[scope])} breakdown={aytBreakdowns[scope]} />
            <p className="border-t border-border px-4 py-3 text-xs text-muted">Net = doğru − yanlış / 4.</p>
          </details>}
        </CardContent>
      </Card>;
    })}</div>
  </div></main>;
}
