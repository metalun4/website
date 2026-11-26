import type { Metadata } from "next";
import type { Query } from "@/lib/yks-navigation";
import { scopeFromTrack } from "@/lib/yks-scope";
import { ExamDashboard } from "../../tyt/dashboard/exam-dashboard";

export const metadata: Metadata = {
  title: "AYT Gelişim Paneli | YKS 2027",
  description: "Sayısal ve eşit ağırlık denemelerinin net gelişimi ve ders sonuçları.",
};
export const dynamic = "force-dynamic";

export default async function AytDashboard({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  return <ExamDashboard query={query} scope={scopeFromTrack(query.track)} />;
}
