// Shared chart calculations. Imported results come from normalized subject rows.
// Net, empty answers, and exam totals are derived from stored answer counts.
export const subjects = [
  { key: "turkce", label: "Türkçe", color: "var(--chart-primary)", questions: 40 },
  { key: "sosyal", label: "Sosyal", color: "var(--chart-secondary)", questions: 20 },
  { key: "matematik", label: "Matematik", color: "var(--chart-tertiary)", questions: 40 },
  { key: "fen", label: "Fen", color: "var(--chart-quaternary)", questions: 20 },
] as const;

/** Direct sub-subject results, in display order. `section` is the key of the 4-section `subjects` entry it belongs to. */
export const subjectParts = [
  { id: "tyt_turkish", label: "Türkçe", questions: 40, section: "turkce" },
  { id: "tyt_math", label: "Matematik", questions: 30, section: "matematik" },
  { id: "tyt_geometry", label: "Geometri", questions: 10, section: "matematik" },
  { id: "tyt_physics", label: "Fizik", questions: 7, section: "fen" },
  { id: "tyt_chemistry", label: "Kimya", questions: 7, section: "fen" },
  { id: "tyt_biology", label: "Biyoloji", questions: 6, section: "fen" },
  { id: "tyt_history", label: "Tarih", questions: 5, section: "sosyal" },
  { id: "tyt_geography", label: "Coğrafya", questions: 5, section: "sosyal" },
  { id: "tyt_philosophy", label: "Felsefe", questions: 5, section: "sosyal" },
  { id: "tyt_religion", label: "Din Kültürü", questions: 5, section: "sosyal" },
] as const;

type SubjectResult = { average: number | null; correct: number | null; incorrect: number | null };
export type ExamPart = { id: string; questions?: number; correct: number | null; incorrect: number | null; average: number | null };
export type ExamSection = { key: string; label: string; color: string; questions: number };
export type ExamPartDefinition = { id: string; label: string; questions: number; section: string };
export type ExamBreakdown = {
  questions: number;
  subjects: readonly ExamSection[];
  parts: readonly ExamPartDefinition[];
};

export const tytBreakdown = { questions: 120, subjects, parts: subjectParts } satisfies ExamBreakdown;
export type Exam = {
  score?: number | null;
  date: string;
  name: string;
  rank: number | null;
  participants: number | null;
  average_net: number | null;
  subjects: SubjectResult[];
  parts?: ExamPart[];
  /** Coach note for the exam. Missing or null when the exam has none. */
  note?: string | null;
  /** True when the exam is left out of the trend averages. Missing or false otherwise. */
  excluded?: boolean;
};

export function answerTotals(correct: number | null, incorrect: number | null, questions: number) {
  if (correct === null || incorrect === null || !Number.isInteger(correct) || !Number.isInteger(incorrect) || correct < 0 || incorrect < 0 || correct + incorrect > questions) {
    return { net: null, empty: null };
  }
  return { net: correct - incorrect * 0.25, empty: questions - correct - incorrect };
}


function sum(values: (number | null)[]) {
  return values.some(value => value === null) ? null : values.reduce<number>((total, value) => total + (value ?? 0), 0);
}

export function ratio(a: number | null, b: number | null) {
  return a === null || b === null || b === 0 ? null : a / b;
}

export function accuracy(correct: number | null, incorrect: number | null) {
  return ratio(correct, sum([correct, incorrect]));
}

export function dps(correct: number | null, incorrect: number | null, questions: number) {
  const a = accuracy(correct, incorrect);
  const attempt = ratio(sum([correct, incorrect]), questions);
  return a === null || attempt === null ? null : ratio(200 * a * attempt, a + attempt);
}

const percent = (value: number | null) => value === null ? null : value * 100;
export const difference = (a: number | null, b: number | null) => a === null || b === null ? null : a - b;

export function calculateExam(exam: Exam, breakdown: ExamBreakdown = tytBreakdown) {
  const results = breakdown.subjects.map(({ questions }, i) => {
    const s = exam.subjects[i] ?? { correct: null, incorrect: null, average: null };
    return { ...s, ...answerTotals(s.correct, s.incorrect, questions) };
  });
  const net = sum(results.map(s => s.net));
  const empty = sum(results.map(s => s.empty));
  const average = exam.average_net;
  const correct = sum(results.map(s => s.correct));
  const incorrect = sum(results.map(s => s.incorrect));
  const ranking = ratio(exam.rank, exam.participants);
  const parts = breakdown.parts.map(part => {
    const input = exam.parts?.find(p => p.id === part.id);
    const partCorrect = input?.correct ?? null;
    const partIncorrect = input?.incorrect ?? null;
    const questions = input?.questions ?? part.questions;
    return {
      id: part.id,
      label: part.label,
      section: part.section,
      questions,
      correct: partCorrect,
      incorrect: partIncorrect,
      average: input?.average ?? null,
      ...answerTotals(partCorrect, partIncorrect, questions),
    };
  });
  return {
    ...exam, net, empty, correct, incorrect, average,
    outperformed: ranking === null ? null : (1 - ranking) * 100,
    relative: difference(net, average),
    index: percent(ratio(net, average)),
    accuracy: percent(accuracy(correct, incorrect)),
    dps: dps(correct, incorrect, breakdown.questions),
    subjects: results.map((s, i) => ({
      ...s,
      relative: difference(s.net, s.average),
      index: percent(ratio(s.net, s.average)),
      accuracy: percent(accuracy(s.correct, s.incorrect)),
      dps: dps(s.correct, s.incorrect, breakdown.subjects[i].questions),
    })),
    parts,
  };
}

const formatters = new Map<string, Intl.NumberFormat>();

function numberFormatter(decimals: number, signed: boolean) {
  const key = `${decimals}:${signed ? 1 : 0}`;
  let cached = formatters.get(key);
  if (!cached) {
    cached = new Intl.NumberFormat("tr-TR", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      signDisplay: signed ? "exceptZero" : "auto",
    });
    formatters.set(key, cached);
  }
  return cached;
}

export function number(value: number | null, decimals = 2, signed = false) {
  return value === null ? "Veri yok" : numberFormatter(decimals, signed).format(value);
}

const percentFormatter = new Intl.NumberFormat("tr-TR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatPercent = (ratio: number) => percentFormatter.format(ratio);
const dateFormatter = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
export const dateLabel = (date: string) => dateFormatter.format(new Date(`${date}T00:00:00Z`));

const finite = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);

/** SMA-3. A point exists only when that result and the previous two are finite; missing values stay missing. */
export function movingAverage3(values: readonly (number | null)[]): (number | null)[] {
  return values.map((_, index) => {
    if (index < 2) return null;
    const first = values[index - 2];
    const second = values[index - 1];
    const third = values[index];
    if (!finite(first) || !finite(second) || !finite(third)) return null;
    return (first + second + third) / 3;
  });
}

/** Applies the shared 5 / 10 / all window after a full-history calculation. */
export function visibleSlice<T>(values: readonly T[], range: string): T[] {
  return range === "5" || range === "10" ? values.slice(-Number(range)) : values.slice();
}

/** Fixed domains stay exact when they contain the data. Otherwise the overflowing side grows so points are not clipped. */
export function chartYDomain(samples: readonly (number | null)[], fixed?: readonly [number, number], reference?: number): [number, number] {
  let low = Infinity;
  let high = -Infinity;
  const consider = (value: number | null | undefined) => {
    if (!finite(value)) return;
    if (value < low) low = value;
    if (value > high) high = value;
  };
  for (const sample of samples) consider(sample);
  consider(reference);
  if (!finite(low) || !finite(high)) return fixed ? [fixed[0], fixed[1]] : [0, 1];
  if (fixed && low >= fixed[0] && high <= fixed[1]) return [fixed[0], fixed[1]];
  const pad = Math.max((high - low) * 0.12, 1);
  if (!fixed) return [low - pad, high + pad];
  return [low < fixed[0] ? low - pad : fixed[0], high > fixed[1] ? high + pad : fixed[1]];
}
