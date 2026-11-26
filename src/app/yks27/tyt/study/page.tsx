import type { Metadata } from "next";
import { StudyView } from "@/app/yks27/tyt/study/study-view";

export const metadata: Metadata = { title: "İşlenen konular | YKS 2027", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default function StudyPage() {
  return <StudyView scope="tyt" />;
}
