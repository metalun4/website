"use client";

import { Button } from "@/components/ui/button";
import { FieldDescription, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useActionState, useState, type DragEvent } from "react";
import Link from "next/link";
import { importPdf, type ImportState } from "./import-actions";
import { AYT_SUBJECTS, AYT_TRACK_SECTIONS, SUBJECTS } from "@/lib/exam-import/types";
import { commonHref, scopeSubjects, scopeLabels, trackKey, type AytScope } from "@/lib/yks-scope";
import { SegmentedControl } from "../tyt/segmented-control";
import { dateLabel, number } from "../tyt/data";

const allSubjects = [...SUBJECTS, ...AYT_SUBJECTS];

const scopeNames = { general: "Genel", institution: "Kurum", branch: "Şube", class: "Sınıf" };
const numericColumns = ["Soru", "D", "Y", "B", "Net", "Ort."];
export function ImportForm() {
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [selectionError, setSelectionError] = useState("");
  const choose = (next: File | undefined) => {
    if (busy) return;
    setSelectionError(""); setFile(next ?? null); setVersion(v => v + 1);
  };
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    if (busy) return;
    if (event.dataTransfer.files.length === 1) choose(event.dataTransfer.files[0]);
    else setSelectionError("Her seferinde tek bir PDF seçin.");
  }
  return <div><div onDragOver={e => e.preventDefault()} onDrop={drop} className="rounded-xl border border-dashed border-border bg-background p-5">
    <label className="block font-medium" htmlFor="exam-pdf">TYT veya AYT karnesi (PDF, en fazla 2 MiB)</label>
    <FieldDescription id="exam-pdf-hint" className="my-2 nth-last-2:mt-2">İki sayfalık bireysel karneyi buraya bırakın veya dosya seçin.</FieldDescription>
    <Input id="exam-pdf" type="file" accept="application/pdf,.pdf" aria-describedby="exam-pdf-hint" disabled={busy} onChange={e => choose(e.target.files?.[0])} className="block max-w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-border file:bg-surface file:px-4 file:text-foreground focus-visible:outline-2 focus-visible:outline-accent" />
    <FieldError className="mt-2 leading-normal">{selectionError}</FieldError>
  </div><ImportReview key={version} file={file} onBusy={setBusy} /></div>;
}
function ImportReview({ file, onBusy }: { file: File | null; onBusy: (busy: boolean) => void }) {
  const [state, action, pending] = useActionState(async (previous: ImportState, form: FormData) => {
    if (file) form.set("pdf", file);
    onBusy(true);
    try { return await importPdf(form); }
    catch { return { error: "İstek tamamlanamadı. Sayfayı yenileyip yeniden önizleyin." }; }
    finally { onBusy(false); }
  }, {});
  const preview = state.preview;
  const [track, setTrack] = useState<AytScope>("say");
  const ayt = preview?.exam.exam_type === "AYT";
  const trackRow = preview?.ayt_tracks?.find(row => row.track === trackKey(track));
  const rows = preview?.subjects.filter(r => !ayt || scopeSubjects(track).some(s => s.id === r.subject_id)) ?? [];
  const rankings = ayt ? trackRow?.rankings ?? [] : preview?.rankings ?? [];
  return <form action={action} className="mt-5 flex flex-col gap-5" aria-busy={pending}>
    {file && <p className="break-all text-muted">Seçilen dosya: {file.name}</p>}
    <div>
      <FieldError className="leading-normal">{state.error}</FieldError>
      <div role="status">
        {state.success && <p>{state.success} <Link href={state.examType === "AYT" ? "/yks27/ayt" : "/yks27/tyt"} className="underline">Denemeleri görüntüle</Link></p>}
        {pending && <p>{preview ? "Rapor doğrulanıyor ve kaydediliyor…" : "PDF okunuyor ve doğrulanıyor…"}</p>}
      </div>
    </div>
    {!state.success && <Button name="mode" value="preview" disabled={!file || pending} >{preview ? "Yeniden önizle" : "PDF’yi önizle"}</Button>}
    {preview && <section aria-label="İçe aktarma önizlemesi" className="flex flex-col gap-4 rounded-xl border border-border p-4">
      <h3 className="break-words text-lg font-semibold">{preview.exam.name}</h3>
      <p>{dateLabel(preview.exam.exam_date)} · {preview.exam.institution_name} · {preview.exam.class_label}</p>
      {ayt ? <>
        <div className="grid gap-3 sm:grid-cols-2">{(["say", "ea"] as const).map(scope => {
          const result = preview.ayt_tracks?.find(row => row.track === trackKey(scope));
          const sections: readonly string[] = AYT_TRACK_SECTIONS[trackKey(scope)];
          const net = preview.subjects.filter(r => r.result_scope === "aggregate" && sections.includes(r.subject_id))
            .reduce((total, r) => total + r.net, 0);
          const general = result?.rankings.find(r => r.scope === "general");
          return <div key={scope} className="rounded-lg border border-border p-3">
            <h4 className="font-semibold">{scopeLabels[scope]}</h4>
            {result ? <><p>{number(net)} / 80 net · {number(result.score)} puan</p>
              {general && <p>Genel sıra {number(general.rank, 0)} / {number(general.participant_count, 0)}</p>}</> : <p>Veri yok</p>}
          </div>;
        })}</div>
        <SegmentedControl label="AYT ders sonuçları ve sıralamaları" value={track} onChange={setTrack}
          options={[{ value: "say", label: scopeLabels.say }, { value: "ea", label: scopeLabels.ea }]} />
      </> : <><p>Puan: {number(preview.exam.score)} · Net: {number(preview.exam.total_net)} · Rapor ortalaması: {number(preview.exam.average_net)}</p>
      <p>{preview.exam.total_correct} doğru · {preview.exam.total_wrong} yanlış · {preview.exam.total_blank} boş</p></>}
      <p>{preview.questionCount} soru · {preview.subjects.length} ders sonucu · {preview.ayt_tracks?.reduce((n, row) => n + row.rankings.length, 0) ?? preview.rankings.length} sıralama · {preview.linkCount} çözüm bağlantısı</p>
      {ayt && !trackRow ? <p>Bu puan türü için tam test sonucu yok.</p> : <Table className="text-xs sm:text-sm">
        <TableCaption className="sr-only">Raporun ders sonuçları</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Ders</TableHead>
            <TableHead scope="col">Kapsam</TableHead>
            {numericColumns.map(label => <TableHead key={label} scope="col" className="text-right">{label}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(result => (
            <TableRow key={`${result.subject_id}:${result.result_scope}`}>
              <TableHead scope="row" className="h-auto py-2">
                {allSubjects.find(subject => subject.id === result.subject_id)?.name}
              </TableHead>
              <TableCell>{result.result_scope === "direct" ? "Doğrudan" : "Toplam"}</TableCell>
              <TableCell className="text-right tabular-nums">{result.question_count}</TableCell>
              <TableCell className="text-right tabular-nums">{result.correct_count}</TableCell>
              <TableCell className="text-right tabular-nums">{result.wrong_count}</TableCell>
              <TableCell className="text-right tabular-nums">{result.blank_count}</TableCell>
              <TableCell className="text-right tabular-nums">{number(result.net)}</TableCell>
              <TableCell className="text-right tabular-nums">{number(result.average_net)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>}
      <ul>{rankings.map(r => <li key={r.scope}>{scopeNames[r.scope]}: {number(r.rank, 0)} / {number(r.participant_count, 0)}</li>)}</ul>
      {preview.warnings.map(w => <p key={w} className="text-muted">{w}</p>)}
      <ReviewLabels labels={preview.reviewTopics} />
      <UnassignedLabels scope={ayt || state.examType === "AYT" ? track : "tyt"} labels={preview.unassignedLabels} />
      {preview.duplicate && <p role="status">Bu rapor zaten kayıtlı. Onaylandığında mevcut kayıt korunur.</p>}
      {preview.collision && <p role="alert" className="text-incorrect">Mevcut bir sınavla olası çakışma bulundu. Tarihi ve sonuçları karşılaştırın; çakışma giderilmeden içe aktarılamaz.</p>}
      <input type="hidden" name="receipt" value={preview.receipt} />
      <Button name="mode" value="confirm" disabled={pending || preview.collision} >{preview.duplicate ? "Mevcut kaydı doğrula" : "Onayla ve içe aktar"}</Button>
    </section>}
    {state.reviewTopics && <ReviewLabels labels={state.reviewTopics.map(t => `${allSubjects.find(s => s.id === t.subject_id)?.name ?? t.subject_id}: ${t.name}`)} />}
    {state.unassignedTopics && <UnassignedLabels scope={ayt || state.examType === "AYT" ? track : "tyt"} labels={state.unassignedTopics.map(t => `${allSubjects.find(s => s.id === t.subject_id)?.name ?? t.subject_id}: ${t.name}`)} />}
  </form>;
}
function UnassignedLabels({ labels, scope }: { labels: string[]; scope: AytScope | "tyt" }) {
  if (!labels.length) return null;
  return <details className="rounded-lg border border-border p-3"><summary className="min-h-6 cursor-pointer font-medium">Gruba bağlanmayan konular ({labels.length})</summary><p className="my-2 text-muted">Bu etiketler olduğu gibi saklanır. Konu yönetiminden bir gruba bağlayabilirsin.</p><ul className="list-inside list-disc flex flex-col gap-1">{labels.map(label => <li key={label} className="break-words">{label}</li>)}</ul><Link href={commonHref(scope, "/yks27/admin/topics")} className="mt-2 inline-flex text-accent hover:underline">Konu yönetimine git</Link></details>;
}
function ReviewLabels({ labels }: { labels: string[] }) {
  if (!labels.length) return null;
  return <details className="rounded-lg border border-border p-3"><summary className="min-h-6 cursor-pointer font-medium">İnceleme gerektiren konular ({labels.length})</summary><p className="my-2 text-muted">Kesilmiş etiketler genişletilmeden, geçici konu olarak saklanır.</p><ul className="list-inside list-disc flex flex-col gap-1">{labels.map(label => <li key={label} className="break-words">{label}</li>)}</ul></details>;
}
