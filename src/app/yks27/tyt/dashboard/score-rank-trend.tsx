"use client";

import { useState } from "react";
import Chart from "../chart";
import { SegmentedControl } from "../segmented-control";

export type ScoreRankExam = {
  id: string;
  name: string;
  date: string;
  score: number | null;
  estimates: { year: number; rank: number }[];
  muted?: boolean;
  note?: string | null;
};

const preferredYear = 2026;

/** TYT score per exam beside the ÖSYM estimated ranking for one year. The ranking axis is inverted: higher is better. */
export function ScoreRankTrend({ exams, admin }: { exams: readonly ScoreRankExam[]; admin: boolean }) {
  const years = [...new Set(exams.flatMap(exam => exam.estimates.map(estimate => estimate.year)))].sort((a, b) => a - b);
  const [choice, setChoice] = useState<number | null>(null);
  const defaultYear = years.includes(preferredYear) ? preferredYear : (years.at(-1) ?? null);
  const year = choice !== null && years.includes(choice) ? choice : defaultYear;
  const scoreSeries = [{ label: "TYT puanı", color: "var(--chart-primary)", values: exams.map(exam => exam.score) }];
  const rankSeries = [{
    label: "Tahmini sıralama",
    color: "var(--chart-primary)",
    values: exams.map(exam => exam.estimates.find(estimate => estimate.year === year)?.rank ?? null),
  }];

  return <section aria-labelledby="score-rank-heading" className="mb-7">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 id="score-rank-heading" className="text-lg font-semibold">Puan ve sıralama</h2>
      {year === null ? null : <SegmentedControl
        label="Yıl"
        value={String(year)}
        options={years.map(option => ({ value: String(option), label: String(option) }))}
        onChange={value => setChoice(Number(value))}
      />}
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      <Chart
        exams={exams}
        title="TYT puanı"
        description="Her denemenin TYT puanı."
        series={scoreSeries}
      />
      <div className="min-w-0">
        {year === null ? <article aria-labelledby="rank-estimate-heading" className="min-w-0 rounded-[9px] border border-border bg-surface px-[18px] pt-[22px] pb-4 max-[520px]:px-2.5">
          <h3 id="rank-estimate-heading" className="text-sm font-semibold">ÖSYM tahmini sıralama</h3>
          <p role="status" className="mt-2 text-xs leading-5 text-muted">{admin ? "Henüz ÖSYM tahmini yok. Eski denemeler için karneleri yönetim sayfasından yeniden yükle." : "Henüz ÖSYM tahmini yok."}</p>
        </article> : <>
          <Chart
            exams={exams}
            title="ÖSYM tahmini sıralama"
            description={`Kurumun ÖSYM ${year} sonuçlarına göre tahmini sıralaman. Eksen ters çevrildi: yukarısı daha iyi sıralamadır.`}
            series={rankSeries}
            invert
            decimals={0}
          />
        </>}
      </div>
    </div>
  </section>;
}
