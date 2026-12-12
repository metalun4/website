"use client";

import Link from "next/link";
import { useTransition } from "react";
import { pharmacyPath } from "@/lib/site";
import { PharmacyButton } from "./pharmacy-button";

export default function PharmacyError({ retry }: { error: unknown; retry: () => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <section className="pharmacy-page" lang="tr" aria-labelledby="pharmacy-error-heading">
      <h1 id="pharmacy-error-heading" className="text-2xl font-semibold tracking-tight">Sayfa yüklenemedi</h1>
      <p className="mt-3 text-sm leading-6 text-muted">
        Nöbetçi eczane arayüzü yüklenirken bir hata oluştu. Tekrar deneyebilir veya şehir seçimine dönebilirsiniz.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <PharmacyButton type="button" variant="primary" disabled={pending} onClick={() => startTransition(retry)}>
          {pending ? "Yeniden deneniyor…" : "Tekrar dene"}
        </PharmacyButton>
        <PharmacyButton asChild>
          <Link href={pharmacyPath}>Şehir seçimine dön</Link>
        </PharmacyButton>
      </div>
    </section>
  );
}
