import type { Metadata } from "next";
import type { Query } from "@/lib/yks-navigation";
import { ExamDashboard } from "./exam-dashboard";

export const metadata: Metadata = {
  title: "TYT Gelişim Paneli | YKS 2027",
  description: "TYT net gelişimi, ders sonuçları ve ayrıntılı performans analizi.",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function TytDashboard({ searchParams }: { searchParams: Promise<Query> }) {
  return <ExamDashboard query={await searchParams} scope="tyt" />;
}
