// Pure coaching calculations for the sub-subject heatmap. No React and no server-only imports.
import { subjectParts } from "./data";

const finite = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);

/**
 * Mean of the last `count` finite values, skipping gaps. The search keeps looking back until `count`
 * finite values are found, so a missing exam does not shorten the window. With fewer finite values
 * than `count`, the mean covers what exists. Returns null only when there is no finite value at all.
 */
export function lastAverage(values: readonly (number | null)[], count = 3): number | null {
  const picked: number[] = [];
  for (let index = values.length - 1; index >= 0 && picked.length < count; index -= 1) {
    const value = values[index];
    if (finite(value)) picked.push(value);
  }
  return picked.length ? picked.reduce((total, value) => total + value, 0) / picked.length : null;
}

/** Lower bounds of levels 1 to 4. A ratio below the first bound is level 0. */
export const HEATMAP_BINS = [0.2, 0.4, 0.6, 0.8] as const;

/** Maps a net / question ratio to a heatmap level. Negative ratios are level 0; null stays null. */
export function heatmapLevel(ratio: number | null): 0 | 1 | 2 | 3 | 4 | null {
  if (!finite(ratio)) return null;
  let level = 0;
  for (const bin of HEATMAP_BINS) if (ratio >= bin) level += 1;
  return level as 0 | 1 | 2 | 3 | 4;
}

export type HeatmapPart = { id: string; net: number | null };
export type HeatmapExam = { id: string; parts: readonly HeatmapPart[] };
export type HeatmapCell = { examId: string; net: number | null; ratio: number | null; level: 0 | 1 | 2 | 3 | 4 | null };
export type HeatmapRow = { id: string; label: string; questions: number; cells: HeatmapCell[]; recent: number | null };

/**
 * One row per direct sub-subject. `cells` follow `exams`. `recent` is the last-3 average over `recentFrom`,
 * so the page can pass the full history and the average does not depend on the visible date window.
 */
export function heatmapRows(exams: readonly HeatmapExam[], recentFrom: readonly HeatmapExam[] = exams): HeatmapRow[] {
  return subjectParts.map(part => {
    const netOf = (exam: HeatmapExam) => exam.parts.find(p => p.id === part.id)?.net ?? null;
    const cells = exams.map(exam => {
      const net = netOf(exam);
      const ratio = finite(net) ? net / part.questions : null;
      return { examId: exam.id, net, ratio, level: heatmapLevel(ratio) };
    });
    return {
      id: part.id,
      label: part.label,
      questions: part.questions,
      cells,
      recent: lastAverage(recentFrom.map(netOf)),
    };
  });
}
