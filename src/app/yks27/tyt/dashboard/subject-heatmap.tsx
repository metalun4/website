import Link from "next/link";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateLabel, number, type ExamPartDefinition } from "../data";
import { scopeHref, type YksScope } from "@/lib/yks-scope";
import { heatmapRows, type HeatmapExam } from "../coach-model";

// Level 0 to 4, matching heatmapLevel() bins: below 20%, then each 20-point step.
const LEGEND = ["< %20", "%20–40", "%40–60", "%60–80", "%80–100"] as const;

export type HeatmapSourceExam = HeatmapExam & { name: string; date: string; excluded?: boolean; note?: string | null };

/**
 * Sub-subject net / question heatmap. `exams` are the visible columns. `all` is the history the recent average
 * uses, so the page passes only the included exams there. Excluded columns are faded; noted ones get a marker.
 */
export function SubjectHeatmap({ exams, all, scope = "tyt", parts }: { exams: readonly HeatmapSourceExam[]; all: readonly HeatmapSourceExam[]; scope?: YksScope; parts?: readonly ExamPartDefinition[] }) {
  const rows = heatmapRows(exams, all, parts);
  const anyExcluded = exams.some(exam => exam.excluded);
  const anyNoted = exams.some(exam => exam.note);
  const flagText = [anyExcluded ? "Hariç tutulan denemeler soluk görünür ve son 3 ortalamasına girmez." : "", anyNoted ? "• işaretli denemelerde not var." : ""].filter(Boolean).join(" ");
  return (
    <section aria-labelledby="subject-heatmap-heading" className="mb-7">
      <div className="mb-3">
        <h2 id="subject-heatmap-heading" className="text-lg font-semibold">Alt derslerde net / soru</h2>
        <p className="mt-1 text-sm text-muted">Hücre rengi net / soru oranını, içindeki sayı neti gösterir. Son sütun son 3 denemenin ortalamasıdır.{flagText ? ` ${flagText}` : ""}</p>
      </div>
      <ul aria-label="Renk ölçeği" className="yks-heatmap-legend mb-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
        {LEGEND.map((label, level) => <li key={label} className="flex items-center gap-1.5"><span aria-hidden="true" data-level={level} className="inline-block size-3 rounded-sm" />{label}</li>)}
      </ul>
      <Table className="yks-heatmap" containerProps={{ className: "overflow-x-auto rounded-xl border border-border", role: "region", "aria-label": "Alt ders ısı haritası", tabIndex: 0 }}>
        <TableCaption className="sr-only">Alt derslerin her denemedeki net ve soru oranı ile son üç deneme ortalaması</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="yks-heatmap-label">Alt ders</TableHead>
            {exams.map(exam => <TableHead key={exam.id} scope="col" className="text-center" data-excluded={exam.excluded || undefined}>
              <Link href={scopeHref(scope, exam.id)} prefetch={false} title={`${exam.name} · ${dateLabel(exam.date)}${exam.excluded ? " · Trendden hariç" : ""}`} className="text-accent hover:underline">
                {dateLabel(exam.date).slice(0, 5)}<span className="sr-only"> {exam.name}, {dateLabel(exam.date)}{exam.excluded ? ", trendden hariç" : ""}</span>
              </Link>
              {exam.note ? <>
                <span aria-hidden="true" title={exam.note} className="ml-1 text-foreground">•</span>
                <span className="sr-only"> Not var: {exam.note}</span>
              </> : null}
            </TableHead>)}
            <TableHead scope="col" className="text-center">Son 3 ort.</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(row => <TableRow key={row.id}>
            <TableHead scope="row" className="yks-heatmap-label">
              {row.label}{scope === "tyt" && <span className="block text-xs font-normal text-muted">/ {row.questions} soru</span>}
            </TableHead>
            {row.cells.map((cell, index) => <TableCell key={cell.examId} data-level={cell.level ?? undefined} data-excluded={exams[index]?.excluded || undefined} className="text-center">
              {cell.net === null ? <><span aria-hidden="true">—</span><span className="sr-only">Veri yok</span></> : number(cell.net)}
            </TableCell>)}
            <TableCell className="text-center font-medium">{number(row.recent)}</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </section>
  );
}
