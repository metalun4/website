import { scaleLinear, scalePoint } from "d3-scale";
import { curveMonotoneX, line as lineGenerator } from "d3-shape";
import { chartYDomain, dateLabel, number } from "./data";

export type Series = {
  label: string;
  color: string;
  values: readonly (number | null)[];
  emphasis?: "primary" | "secondary";
  curve?: "linear" | "monotone";
};

/** `muted` exams are left out of the trend averages and drawn faded. `note` is the coach note shown on hover and in the table. */
export type ChartExam = { id: string; name: string; date: string; muted?: boolean; note?: string | null };

/** Shortens a coach note for a tooltip. Counts characters, not UTF-16 units, so Turkish text is never split. */
export function clipNote(note: string, max = 120) {
  const characters = Array.from(note);
  return characters.length > max ? `${characters.slice(0, max - 1).join("")}…` : note;
}

export type ChartTick = { value: number; y: number; label: string; grid: boolean };
export type ChartPoint = { examId: string; cx: number; cy: number };
export type ChartSeriesDraw = {
  label: string;
  color: string;
  dash?: string;
  width: number;
  radius: number;
  d: string | null;
  points: ChartPoint[];
};
export type ChartColumn = {
  id: string;
  name: string;
  dateText: string;
  x: number;
  start: number;
  end: number;
  axisLabel: string | null;
  axisAnchor: "start" | "middle" | "end";
  summary: string;
};
export type ChartModel = {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  hasPoint: boolean;
  ticks: ChartTick[];
  referenceY: number | null;
  series: ChartSeriesDraw[];
  columns: ChartColumn[];
};

const linePatterns = [undefined, "7 4", "2 4", "10 3 2 3"];
const finite = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value);

export function chartValue(value: number | null | undefined, unit = "", decimals = 2) {
  return finite(value) ? `${number(value, decimals)}${unit}` : "Veri yok";
}

/** Pads and rounds the axis unless a fixed domain already contains the data. */
export function chartScaleDomain(samples: readonly (number | null)[], fixed?: readonly [number, number], reference?: number): [number, number] {
  const [y0, y1] = chartYDomain(samples, fixed, reference);
  if (fixed && y0 === fixed[0] && y1 === fixed[1]) return [y0, y1];
  const [low, high] = scaleLinear().domain([y0, y1]).nice(4).domain();
  return [low, high];
}

/**
 * Domain for inverted rankings. A rank starts at 1, so the lower bound never goes below 1: a padded or nice lower bound
 * that would be 0 or negative falls back to the smallest value floored to a round step.
 */
export function rankScaleDomain(samples: readonly (number | null)[], fixed?: readonly [number, number], reference?: number): [number, number] {
  const [low, high] = chartScaleDomain(samples, fixed, reference);
  if (fixed && low === fixed[0] && high === fixed[1]) return [low, high];
  if (low >= 1) return [low, high];
  const values = [...samples, reference].filter(finite);
  if (!values.length) return [1, Math.max(2, high)];
  const dataMin = Math.min(...values);
  const step = 10 ** Math.floor(Math.log10(Math.max(1, high - dataMin)));
  return [Math.max(1, Math.floor(dataMin / step) * step), high];
}

export function seriesPaint(series: Series, index: number) {
  if (series.emphasis === "primary") return { dash: undefined, width: 3.2, radius: 4.2 };
  if (series.emphasis === "secondary") return { dash: "7 4", width: 2.4, radius: 3.6 };
  return { dash: linePatterns[index % linePatterns.length], width: 2.6, radius: 3.8 };
}

function textWidth(label: string) {
  return Math.ceil(label.length * 11 * 0.62);
}

function axisAnchor(x: number, label: string, width: number): "start" | "middle" | "end" {
  const half = textWidth(label) / 2;
  if (x - half < 2) return "start";
  if (x + half > width - 2) return "end";
  return "middle";
}

export function chartModel({ exams, series, width, unit = "", domain, reference, invert = false, decimals = 2 }: {
  exams: readonly ChartExam[];
  series: readonly Series[];
  width: number;
  unit?: string;
  domain?: readonly [number, number];
  reference?: number;
  /** Smaller values are drawn higher, for rankings where a lower number is better. */
  invert?: boolean;
  decimals?: number;
}): ChartModel {
  const top = 16;
  const right = 16;
  const bottom = 34;
  const height = width < 520 ? 196 : Math.min(360, Math.round(width * 0.32));
  const inset = 8;
  const samples = series.flatMap(item => item.values);
  const hasPoint = samples.some(finite);
  const [y0, y1] = invert ? rankScaleDomain(samples, domain, reference) : chartScaleDomain(samples, domain, reference);
  const yScale = scaleLinear().domain([y0, y1]).range(invert ? [top + inset, height - bottom - inset] : [height - bottom - inset, top + inset]);
  const y = (value: number) => yScale(value);
  let tickValues = yScale.ticks(4);
  if (finite(reference)) {
    const referenceY = y(reference);
    tickValues = tickValues.filter(value => Math.abs(y(value) - referenceY) > 16);
    tickValues.push(reference);
    tickValues.sort((a, b) => a - b);
  }
  const ticks = tickValues.map(value => ({
    value,
    y: y(value),
    label: chartValue(value, unit, decimals),
    grid: !finite(reference) || Math.abs(value - reference) > 1e-6,
  }));
  const labelWidth = ticks.reduce((max, tick) => Math.max(max, textWidth(tick.label)), 0);
  const left = Math.min(Math.max(52, labelWidth + 12), Math.max(52, (width - right) * 0.46));
  const showYear = new Set(exams.map(exam => exam.date.slice(0, 4))).size > 1;
  const labelBudget = showYear ? 96 : 72;
  const plotWidth = Math.max(1, width - left - right);
  const labelStep = Math.max(1, Math.ceil(exams.length / Math.max(2, Math.floor(plotWidth / labelBudget))));
  const xScale = scalePoint<number>()
    .domain(exams.map((_, index) => index))
    .range([left, Math.max(left + 1, width - right)])
    .padding(0.5);
  const x = (index: number) => xScale(index) ?? left;
  const paintOrder = series.map((_, index) => index).sort((a, b) => (series[a].emphasis === "secondary" ? 0 : 1) - (series[b].emphasis === "secondary" ? 0 : 1));
  const drawn = paintOrder.map(index => {
    const item = series[index];
    const paint = seriesPaint(item, index);
    const values = exams.map((_, point) => finite(item.values[point]) ? item.values[point] : null);
    const generator = lineGenerator<number | null>().defined(finite).x((_, point) => x(point)).y(value => y(value as number));
    const path = (item.curve === "monotone" ? generator.curve(curveMonotoneX) : generator)(values);
    return {
      label: item.label,
      color: item.color,
      dash: paint.dash,
      width: paint.width,
      radius: paint.radius,
      d: path,
      points: values.flatMap((value, point) => finite(value) && exams[point] ? [{ examId: exams[point].id, cx: x(point), cy: y(value) }] : []),
    };
  });
  const columns = exams.map((exam, index) => {
    const start = index === 0 ? left : (x(index - 1) + x(index)) / 2;
    const end = index === exams.length - 1 ? width - right : (x(index) + x(index + 1)) / 2;
    const showLabel = exams.length === 1 || (index % labelStep === 0 && index < exams.length - Math.ceil(labelStep / 2)) || index === exams.length - 1;
    const fullDate = dateLabel(exam.date);
    const axisLabel = showLabel ? (showYear ? fullDate : fullDate.slice(0, 5)) : null;
    const flags = `${exam.muted ? ". Trendden hariç" : ""}${exam.note ? `. Not: ${clipNote(exam.note)}` : ""}`;
    const summary = `${exam.name}, ${fullDate}. ${series.map(item => `${item.label}: ${chartValue(item.values[index], unit, decimals)}`).join(". ")}${flags}`;
    return {
      id: exam.id,
      name: exam.name,
      dateText: fullDate,
      x: x(index),
      start,
      end,
      axisLabel,
      axisAnchor: axisLabel ? axisAnchor(x(index), axisLabel, width) : "middle" as const,
      summary,
    };
  });
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    hasPoint,
    ticks,
    referenceY: finite(reference) ? y(reference) : null,
    series: drawn,
    columns,
  };
}
