import { number } from "../tyt/data";
import type { AytScope } from "@/lib/yks-scope";
import { aytTrackLabels } from "./data";

export function TrackSummary({ track, net, score, comparison }: {
  track: AytScope;
  net: number | null;
  score: number | null;
  comparison: { label: string; value: string };
}) {
  const metrics: { label: string; value: string; lead?: boolean }[] = [
    { label: "Toplam net", value: number(net), lead: true },
    { label: "Puan", value: number(score) },
    comparison,
  ];
  return <dl aria-label={`${aytTrackLabels[track]} sonucu`} className="grid grid-cols-3 gap-2 tabular-nums">
    {metrics.map(({ label, value, lead }) => <div key={label} className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`mt-1 break-words font-semibold ${lead ? "text-lg text-accent" : "text-sm"}`}>{value}</dd>
    </div>)}
  </dl>;
}
