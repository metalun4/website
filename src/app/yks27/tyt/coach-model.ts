// Pure coaching calculations for the sub-subject heatmap. No React and no server-only imports.
import { answerTotals, subjectParts, subjects, tytBreakdown, type ExamBreakdown, type ExamPartDefinition } from "./data";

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

/**
 * SMA-3 over the included exams only. Excluded positions are skipped entirely: a point exists at an included
 * exam when that exam and the two previous included exams are all finite, and excluded positions are null.
 * With every exam included the result equals `movingAverage3`.
 */
export function movingAverage3Included(values: readonly (number | null)[], included: readonly boolean[]): (number | null)[] {
  const result: (number | null)[] = values.map(() => null);
  const indices = values.flatMap((_, index) => included[index] ? [index] : []);
  for (let k = 2; k < indices.length; k += 1) {
    const first = values[indices[k - 2]];
    const second = values[indices[k - 1]];
    const third = values[indices[k]];
    if (finite(first) && finite(second) && finite(third)) result[indices[k]] = (first + second + third) / 3;
  }
  return result;
}

export type RecentComparison = { baseline: number | null; difference: number | null; count: number };

/**
 * Latest net against the mean of the up to three included, finite nets immediately before it. The latest exam
 * is compared even when it is itself excluded. `count` is how many nets were averaged (0 to 3).
 */
export function recentComparison(nets: readonly (number | null)[], included: readonly boolean[]): RecentComparison {
  if (!nets.length) return { baseline: null, difference: null, count: 0 };
  const latestIndex = nets.length - 1;
  const picked: number[] = [];
  for (let index = latestIndex - 1; index >= 0 && picked.length < 3; index -= 1) {
    const value = nets[index];
    if (included[index] && finite(value)) picked.push(value);
  }
  const count = picked.length;
  const baseline = count ? picked.reduce((total, value) => total + value, 0) / count : null;
  const latest = nets[latestIndex];
  return {
    baseline,
    difference: finite(latest) && baseline !== null ? latest - baseline : null,
    count,
  };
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

export type HeatmapPart = { id: string; net: number | null; questions?: number };
export type HeatmapExam = { id: string; parts: readonly HeatmapPart[] };
export type HeatmapCell = { examId: string; net: number | null; ratio: number | null; level: 0 | 1 | 2 | 3 | 4 | null };
export type HeatmapRow = { id: string; label: string; questions: number; cells: HeatmapCell[]; recent: number | null };

/**
 * One row per direct sub-subject. `cells` follow `exams`. `recent` is the last-3 average over `recentFrom`,
 * so the page can pass the full history and the average does not depend on the visible date window.
 */
export function heatmapRows(exams: readonly HeatmapExam[], recentFrom: readonly HeatmapExam[] = exams, parts: readonly ExamPartDefinition[] = subjectParts): HeatmapRow[] {
  return parts.map(part => {
    const netOf = (exam: HeatmapExam) => exam.parts.find(p => p.id === part.id)?.net ?? null;
    const cells = exams.map(exam => {
      const input = exam.parts.find(item => item.id === part.id);
      const net = input?.net ?? null;
      const questions = input?.questions ?? part.questions;
      const ratio = finite(net) && questions > 0 ? net / questions : null;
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

export type LostNetPart = { id: string; questions?: number; correct: number | null; incorrect: number | null };
export type LostNetExam = { parts: readonly LostNetPart[] };
export type LostNetRow = { id: string; label: string; questions: number; lost: number | null; fromBlank: number | null; fromWrong: number | null; exams: number };

// A wrong answer costs 1 net, plus the 0.25 penalty; a blank costs 1 net.
const WRONG_LOSS = 1.25;

/**
 * Mean net lost per exam for each direct sub-subject: blank + 1.25 x wrong, so fromBlank + fromWrong = questions - net.
 * An exam counts for a part only when its correct and incorrect counts are valid. `include` filters exams first.
 * Rows are sorted by lost net, largest first; null rows go last and ties keep subjectParts order.
 */
export function lostNet<T extends LostNetExam>(exams: readonly T[], include: (exam: T) => boolean = () => true, parts: readonly ExamPartDefinition[] = subjectParts): LostNetRow[] {
  const rows = parts.map((part): LostNetRow => {
    let count = 0;
    let questionTotal = 0;
    let blank = 0;
    let wrong = 0;
    for (const exam of exams) {
      if (!include(exam)) continue;
      const input = exam.parts.find(p => p.id === part.id);
      const incorrect = input?.incorrect ?? null;
      const questions = input?.questions ?? part.questions;
      const totals = answerTotals(input?.correct ?? null, incorrect, questions);
      if (totals.empty === null || incorrect === null || questions === 0) continue;
      count += 1;
      questionTotal += questions;
      blank += totals.empty;
      wrong += WRONG_LOSS * incorrect;
    }
    if (!count) return { id: part.id, label: part.label, questions: part.questions, lost: null, fromBlank: null, fromWrong: null, exams: 0 };
    const fromBlank = blank / count;
    const fromWrong = wrong / count;
    return { id: part.id, label: part.label, questions: questionTotal / count, lost: fromBlank + fromWrong, fromBlank, fromWrong, exams: count };
  });
  return rows.sort((left, right) => {
    if (left.lost === null || right.lost === null) return Number(left.lost === null) - Number(right.lost === null);
    return right.lost - left.lost;
  });
}

export type DistributionPart = { id: string; questions?: number; correct: number | null; incorrect: number | null; empty: number | null };
export type DistributionCounts = { correct: number | null; incorrect: number | null; empty: number | null };
/** One exam as the distribution chart needs it: exam-level, per-section and per-part counts from `calculateExam`. */
export type DistributionExam = DistributionCounts & {
  id: string;
  name: string;
  date: string;
  subjects: readonly DistributionCounts[];
  parts: readonly DistributionPart[];
  /** Left out of the trend averages. The chart fades the bar; the averages in this module are not affected. */
  excluded?: boolean;
  note?: string | null;
};

export type DistributionSectionKey = (typeof subjects)[number]["key"];
export type DistributionPartId = (typeof subjectParts)[number]["id"];
export type DistributionScope = "overall" | DistributionSectionKey | DistributionPartId;
export type DistributionOption = { value: DistributionScope; label: string };
export type DistributionRow = {
  examId: string;
  name: string;
  date: string;
  questions: number;
  correct: number | null;
  wrong: number | null;
  blank: number | null;
  /** (correct + wrong) / questions: the share of questions the student answered. */
  attempt: number | null;
};

/** Scope choices for the distribution select. `overall` is the whole exam; sections and parts are grouped for optgroups. */
export const distributionScopes: readonly DistributionOption[] = [
  { value: "overall", label: "Genel" },
  ...subjects.map(subject => ({ value: subject.key, label: subject.label })),
  ...subjectParts.map(part => ({ value: part.id, label: part.label })),
];

export const distributionScopeGroups = [
  { label: "Dersler", options: subjects.map(subject => ({ value: subject.key, label: subject.label })) },
  { label: "Alt dersler", options: subjectParts.map(part => ({ value: part.id, label: part.label })) },
] as const;

/**
 * Correct / wrong / blank counts for one scope in every exam, in input order. A row is null in its counts
 * when any of correct, incorrect or empty is missing, so an exam with an invalid section stays a gap.
 */
export function answerDistribution(exams: readonly DistributionExam[], scope: string, breakdown: ExamBreakdown = tytBreakdown): DistributionRow[] {
  const sectionIndex = breakdown.subjects.findIndex(subject => subject.key === scope);
  const part = breakdown.parts.find(item => item.id === scope);
  return exams.map(exam => {
    const partCounts = part && exam.parts.find(item => item.id === scope);
    const questions = scope === "overall" ? breakdown.questions : partCounts?.questions ?? part?.questions ?? breakdown.subjects[sectionIndex]?.questions ?? 0;
    const counts: DistributionCounts | undefined = scope === "overall"
      ? exam
      : part
        ? partCounts
        : exam.subjects[sectionIndex];
    const correct = counts?.correct ?? null;
    const wrong = counts?.incorrect ?? null;
    const blank = counts?.empty ?? null;
    const valid = questions > 0 && correct !== null && wrong !== null && blank !== null;
    return {
      examId: exam.id,
      name: exam.name,
      date: exam.date,
      questions,
      correct: valid ? correct : null,
      wrong: valid ? wrong : null,
      blank: valid ? blank : null,
      attempt: valid ? (correct + wrong) / questions : null,
    };
  });
}
