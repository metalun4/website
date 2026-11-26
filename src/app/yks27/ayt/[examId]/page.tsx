import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAytExamDetail } from "@/lib/exams";
import { requireSession } from "@/lib/session";
import { loadStudyAnalysis } from "@/lib/topic-study";
import { queryValue, type Query } from "@/lib/yks-navigation";
import { scopeFromTrack, scopeHref } from "@/lib/yks-scope";
import { ExamReport } from "../../tyt/[examId]/exam-report";

export const metadata: Metadata = {
  title: "AYT Deneme Detayı | YKS 2027",
  description: "AYT denemesinin Sayısal ve Eşit Ağırlık sonuçları, sıralamaları ve soru analizi.",
};
export const dynamic = "force-dynamic";

export default async function AytExamPage({ params, searchParams }: { params: Promise<{ examId: string }>; searchParams: Promise<Query> }) {
  const [{ examId }, query] = await Promise.all([params, searchParams]);
  const scope = scopeFromTrack(query.track);
  const search = new URLSearchParams();
  for (const key of ["result", "subject"]) {
    const value = queryValue(query[key]);
    if (value) search.set(key, value);
  }
  const current = await requireSession(scopeHref(scope, examId, search));
  const [say, ea] = await Promise.all([getAytExamDetail(examId, "say"), getAytExamDetail(examId, "ea")]);
  const trackResults = { say, ea };
  const detail = trackResults[scope];
  const exam = detail ?? say ?? ea;
  if (!exam) notFound();
  const analysis = detail ? await loadStudyAnalysis(examId, true, scope).catch(() => null) : null;
  return <ExamReport exam={exam} detail={detail} analysis={analysis} admin={current.role === "admin"} scope={scope} query={query} trackResults={trackResults} />;
}
