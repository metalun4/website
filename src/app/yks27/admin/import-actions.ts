"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, readSession, hash } from "@/lib/session";
import { getDatabase } from "@/lib/db/connection";
import { consumeAttempt } from "@/lib/db/login-attempts";
import { prepareReport } from "@/lib/exam-import/prepare";
import { persistImport, previewImport, reportPayload } from "@/lib/exam-import/persist";
import { sha256, signReceipt, readReceipt, verifyReceipt } from "@/lib/exam-import/receipt";
import { ImportError, SUBJECTS, type Preview, type Topic } from "@/lib/exam-import/types";

export type ImportState = { error?: string; success?: string; preview?: Preview; reviewTopics?: Topic[]; unassignedTopics?: Topic[] };
export async function importPdf(form: FormData): Promise<ImportState> {
  const admin = await requireAdmin();
  try {
    const allowed = consumeAttempt(getDatabase(), hash(`pdf-import:${admin.sessionId}`), 30);
    if (!allowed) return { error: "Çok fazla PDF isteği. 15 dakika sonra yeniden deneyin." };
    const file = form.get("pdf");
    if (!(file instanceof File) || !/\.pdf$/i.test(file.name) || !["", "application/pdf"].includes(file.type)) return { error: "Bir PDF dosyası seçin." };
    if (!file.size || file.size > 2 * 1024 * 1024) return { error: "PDF en fazla 2 MiB olabilir." };
    const mode = form.get("mode");
    if (mode !== "preview" && mode !== "confirm") return { error: "Önce raporu önizleyin." };
    const bytes = new Uint8Array(await file.arrayBuffer());
    const fileHash = sha256(bytes);
    const secret = process.env.SESSION_SECRET!;
    // Reject stale/tampered confirmation attempts before spawning a PDF worker.
    const receipt = String(form.get("receipt") ?? "");
    if (mode === "confirm") readReceipt(receipt, fileHash, admin.sessionId, secret);
    const parsed = await prepareReport(bytes);
    const reportHash = sha256(JSON.stringify(reportPayload(parsed)));
    const current = await readSession();
    if (current?.role !== "admin" || current.sessionId !== admin.sessionId) {
      return { error: "Oturumunuz sona erdi. Yeniden giriş yapıp PDF’yi önizleyin." };
    }
    if (mode === "confirm") {
      verifyReceipt(receipt, fileHash, reportHash, current.sessionId, secret);
      const result = persistImport(parsed, current.sessionId);
      if (result.status === "collision") return { error: "Bu rapor mevcut bir sınavla çakışıyor. Kayıtların tarihini ve sonuçlarını karşılaştırın; hiçbir kayıt değiştirilmedi." };
      for (const path of ["/yks27/admin", "/yks27/admin/topics", "/yks27/tyt", "/yks27/tyt/dashboard", "/yks27/tyt/topics"]) revalidatePath(path);
      revalidatePath("/yks27/tyt/[examId]", "page");
      const unassigned = result.unassigned_topics?.length ? ` ${result.unassigned_topics.length} konu grubu bekliyor.` : "";
      const estimates = parsed.estimates.length ? ` ${parsed.estimates.length} ÖSYM tahmini kaydedildi.` : "";
      const message = result.status === "duplicate"
        ? (result.estimates_updated
          ? `Bu rapor zaten kayıtlı. ÖSYM tahmini sıralamaları güncellendi (${result.estimates_updated} yıl).`
          : "Bu rapor zaten kayıtlı. İkinci bir kayıt oluşturulmadı. ÖSYM tahminleri zaten güncel.")
        : `Deneme içe aktarıldı: 120 soru, 13 ders sonucu ve 4 sıralama kaydedildi.${unassigned}${estimates}`;
      return { success: message, reviewTopics: result.review_topics, unassignedTopics: result.unassigned_topics ?? [] };
    }
    const existing = previewImport(parsed, current.sessionId);
    const describeLabel = (label: { subject_id: string; topic_label: string }) => {
      const subject = SUBJECTS.find(s => s.id === label.subject_id)?.name ?? label.subject_id;
      return `${subject}: ${label.topic_label}`;
    };
    const reviewTopics = [...new Set(existing.review_labels.map(describeLabel))];
    const unassignedLabels = [...new Set(existing.unassigned_labels.map(describeLabel))];
    return { preview: { exam: parsed.exam, subjects: parsed.subjects, rankings: parsed.rankings, estimates: parsed.estimates, warnings: parsed.warnings, questionCount: parsed.questions.length, linkCount: parsed.questions.filter(q => q.solution_url).length, reviewTopics, unassignedLabels, receipt: signReceipt(fileHash, reportHash, current.sessionId, secret), duplicate: existing.status === "duplicate", collision: existing.status === "collision" } };
  } catch (error) {
    if (error instanceof ImportError) return { error: error.message };
    if (error instanceof Error && error.message === "ADMIN_REQUIRED") {
      return { error: "Oturumunuz sona erdi. Yeniden giriş yapıp PDF’yi önizleyin." };
    }
    // Neither raw database errors nor PDF contents/PII are logged or returned.
    return { error: "İçe aktarma tamamlanamadı. Veritabanı kurulumunu ve bağlantısını kontrol edip yeniden deneyin." };
  }
}
