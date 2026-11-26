"use client";

import { ReportError } from "../../report-error";

export default function ExamError({ retry }: { error: unknown; retry: () => void }) {
  return <ReportError retry={retry} scope="tyt" />;
}
