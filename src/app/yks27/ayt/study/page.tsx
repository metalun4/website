import type { Metadata } from "next";
import { StudyView } from "@/app/yks27/tyt/study/study-view";
import type { Query } from "@/lib/yks-navigation";
import { scopeFromTrack } from "@/lib/yks-scope";

export const metadata: Metadata = { title: "İşlenen konular | YKS 2027", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function StudyPage({ searchParams }: { searchParams: Promise<Query> }) {
  return <StudyView scope={scopeFromTrack((await searchParams).track)} />;
}
