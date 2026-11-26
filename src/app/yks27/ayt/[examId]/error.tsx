"use client";

import { useSearchParams } from "next/navigation";
import { scopeFromTrack } from "@/lib/yks-scope";
import { ReportError } from "../../report-error";

export default function AytExamError({ retry }: { error: unknown; retry: () => void }) {
  const search = useSearchParams();
  return <ReportError retry={retry} scope={scopeFromTrack(search.get("track") ?? undefined)} />;
}
