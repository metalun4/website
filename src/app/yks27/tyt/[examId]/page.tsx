import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { getTytExamDetail } from "@/lib/exams";
import { loadStudyAnalysis } from "@/lib/topic-study";
import { queryValue, type Query } from "@/lib/yks-navigation";
import { ExamReport } from "./exam-report";

export const metadata: Metadata = { title: "TYT Deneme Detayı | YKS 2027", description: "TYT denemesinin ders sonuçları, sıralamaları ve soru bazında konu analizi.", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ExamPage({ params, searchParams }: { params: Promise<{ examId: string }>; searchParams: Promise<Query> }) {
  const [{ examId }, query] = await Promise.all([params, searchParams]);
  const search = new URLSearchParams();
  for (const key of ["result", "subject"]) if (queryValue(query[key])) search.set(key, queryValue(query[key]));
  const current = await requireSession(`/yks27/tyt/${examId}${search.size ? "?" + search : ""}`);
  const [exam, studyAnalysis] = await Promise.all([
    getTytExamDetail(examId),
    loadStudyAnalysis(examId, true).catch(() => null),
  ]);
  if (!exam) notFound();
  return <ExamReport exam={exam} detail={exam} analysis={studyAnalysis} admin={current.role === "admin"} scope="tyt" query={query} />;
}
