import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { getAytExams, getExams } from "@/lib/exams";
import { requireSession } from "@/lib/session";
import type { Query } from "@/lib/yks-navigation";
import { commonHref, scopeFromTrack, scopeHref, scopeLabels } from "@/lib/yks-scope";
import { aytBreakdowns } from "./ayt/data";
import { DashboardHeader, netChange, SubjectSnapshot } from "./dashboard-ui";
import { calculateExam, dateLabel, difference, number, tytBreakdown } from "./tyt/data";
import { SummaryStrip, WorkspaceEmpty } from "./workspace-ui";

export const metadata: Metadata = {
  title: "YKS 2027 | Gelişim Panelleri",
  description: "YKS 2027 deneme sonuçları ve gelişimin.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function Yks27({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const scope = query.exam === "ayt" ? scopeFromTrack(query.track) : "tyt";
  const current = await requireSession(commonHref(scope, "/yks27"));
  const breakdown = scope === "tyt" ? tytBreakdown : aytBreakdowns[scope];
  const rows = scope === "tyt" ? await getExams() : await getAytExams(scope);
  const exams = rows.map(exam => ({ ...calculateExam(exam, breakdown), id: exam.id }));
  const latest = exams.at(-1);
  const previous = exams.at(-2);
  const links = [
    { path: "dashboard", title: "Gelişim paneli", description: "Net ve puan değişimini denemeler arasında karşılaştır." },
    { path: "topics", title: "Konu başarısı", description: "En çok net kaybettiğin konuları ve soruları incele." },
    { path: "study", title: "İşlenen konular", description: "Tamamladığın konuları ve bitiş tarihlerini takip et." },
  ];

  return (
    <main className="yks-page yks-dashboard">
      <div>
        <DashboardHeader title="Hazırlığına genel bakış" scope={scope} section="/yks27" latest={latest} />
        {latest ? (
          <SummaryStrip label="Son deneme özeti" items={[
            { label: "Toplam net", value: number(latest.net), detail: `${breakdown.questions} soru`, lead: true },
            { label: "Öncekine göre", ...netChange(previous ? difference(latest.net, previous.net) : null), detail: previous ? dateLabel(previous.date) : "İlk denemen" },
            { label: "Deneme sayısı", value: exams.length, detail: scope === "tyt" ? "TYT" : `AYT ${scopeLabels[scope]}` },
          ]} />
        ) : (
          <WorkspaceEmpty
            title="Henüz deneme kaydı yok"
            href={current.role === "admin" ? commonHref(scope, "/yks27/admin") : undefined}
            action="İlk denemeyi ekle"
          >
            İlk deneme eklendiğinde sonuçların burada görünecek.
          </WorkspaceEmpty>
        )}

        <div className="mt-6 grid items-start gap-6 md:grid-cols-2">
          {latest && <SubjectSnapshot latest={latest} subjects={breakdown.subjects} scope={scope} />}
          <section className={latest ? "" : "md:col-span-2"} aria-labelledby="workspace-heading">
            <h2 id="workspace-heading" className="mb-2 text-lg font-semibold">Çalışma alanın</h2>
            {links.map(({ path, title, description }) => (
              <Link href={scopeHref(scope, path)} key={path} className="group flex items-center justify-between gap-4 border-t border-border py-4">
                <div>
                  <h3 className="font-semibold group-hover:text-accent group-hover:underline">{title}</h3>
                  <p className="mt-1 text-muted">{description}</p>
                </div>
                <ArrowRight size={18} className="shrink-0 text-accent" aria-hidden="true" />
              </Link>
            ))}
            <nav aria-label="Tüm denemeler" className="flex flex-wrap gap-x-6 border-t border-border pt-2 text-accent">
              <Link href="/yks27/tyt" className="inline-flex min-h-11 items-center gap-1 hover:underline">TYT denemeleri <ChevronRight size={16} aria-hidden="true" /></Link>
              <Link href={scopeHref(scope === "ea" ? "ea" : "say", "")} className="inline-flex min-h-11 items-center gap-1 hover:underline">AYT denemeleri <ChevronRight size={16} aria-hidden="true" /></Link>
            </nav>
          </section>
        </div>
      </div>
    </main>
  );
}
