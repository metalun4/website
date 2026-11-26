"use client";

import Link from "next/link";
import { useTransition } from "react";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { commonHref, scopeHref, type YksScope } from "@/lib/yks-scope";

export function ReportError({ retry, scope }: { retry: () => void; scope: YksScope }) {
  const [pending, startTransition] = useTransition();
  return <main className="yks-page"><div>
    <h1 id="yks-content" tabIndex={-1} className="mb-6">Deneme raporu yüklenemedi</h1>
    <Alert><AlertTitle>Verilere şu anda ulaşılamıyor</AlertTitle><AlertDescription>Bağlantını kontrol edip yeniden dene.</AlertDescription></Alert>
    <div className="mt-6 flex flex-wrap items-center gap-5">
      <Button type="button" disabled={pending} onClick={() => startTransition(retry)} variant="outline">{pending ? "Yeniden yükleniyor…" : "Tekrar dene"}</Button>
      <Button variant="link" asChild><Link href={scopeHref(scope, "")}>{scope === "tyt" ? "TYT denemeleri" : "AYT denemeleri"}</Link></Button>
      <Button variant="link" asChild><Link href={commonHref(scope, "/yks27")}>Genel bakış</Link></Button>
    </div>
  </div></main>;
}
