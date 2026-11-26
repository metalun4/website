import type { Query } from "@/lib/yks-navigation";
import { TopicAnalysisView } from "@/app/yks27/tyt/topics/topic-analysis-view";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Konu Başarı Analizi | YKS 2027", description: "TYT denemelerinde konu gruplarına göre doğru, yanlış, boş ve net dağılımı.", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default async function TopicsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  return <TopicAnalysisView scope={"tyt"} query={query} />;
}
