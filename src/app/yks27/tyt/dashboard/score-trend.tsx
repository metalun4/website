import Chart from "../chart";

export type ScoreExam = {
  id: string;
  name: string;
  date: string;
  score: number | null;
  muted?: boolean;
  note?: string | null;
};

/** TYT score per exam across the visible range. */
export function ScoreTrend({ exams }: { exams: readonly ScoreExam[] }) {
  const scoreSeries = [{ label: "TYT puanı", color: "var(--chart-primary)", values: exams.map(exam => exam.score) }];

  return <section aria-labelledby="score-heading" className="mb-7">
    <h2 id="score-heading" className="mb-3 text-lg font-semibold">Puan gelişimi</h2>
    <Chart
      exams={exams}
      title="TYT puanı"
      description="Her denemenin TYT puanı."
      series={scoreSeries}
    />
  </section>;
}
