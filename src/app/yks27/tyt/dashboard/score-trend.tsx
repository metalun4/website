import Chart from "../chart";

export type ScoreExam = {
  id: string;
  name: string;
  date: string;
  score: number | null;
  href?: string;
  muted?: boolean;
  note?: string | null;
};

/** Score per exam across the visible range. */
export function ScoreTrend({ exams, label = "TYT puanı" }: { exams: readonly ScoreExam[]; label?: string }) {
  const scoreSeries = [{ label, color: "var(--chart-primary)", values: exams.map(exam => exam.score) }];

  return <section aria-labelledby="score-heading" className="mb-7">
    <h2 id="score-heading" className="mb-3 text-lg font-semibold">Puan gelişimi</h2>
    <Chart
      exams={exams}
      title={label}
      description={`Her denemenin ${label}.`}
      series={scoreSeries}
    />
  </section>;
}
