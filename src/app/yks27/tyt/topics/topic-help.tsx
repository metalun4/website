export const topicRankingsAnchor = "one-cikan-konular";
export const topicMetricsAnchor = "olcum-tanimlari";

const reportLinkClass = "inline-flex min-h-8 items-center rounded-sm text-xs font-medium text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent max-[767px]:min-h-11 pointer-coarse:min-h-11";

export function TopicReportLinks({ hasRankings }: { hasRankings: boolean }) {
  return <nav aria-label="Rapor ayrıntılarına git" className="flex flex-wrap gap-x-3">
    {hasRankings ? <a href={`#${topicRankingsAnchor}`} className={reportLinkClass}>Öne çıkanlar</a> : null}
    <a href={`#${topicMetricsAnchor}`} className={reportLinkClass}>Ölçüm tanımları</a>
  </nav>;
}

export const topicColumns = [
  ["SS", "Geçerli soru sayısı"],
  ["D", "Doğru"],
  ["Y", "Yanlış"],
  ["B", "Boş"],
  ["Baş. (%)", "Başarı yüzdesi"],
] as const;

export function TopicTableKey({ id }: { id: string }) {
  return <dl id={id} className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5">
    {topicColumns.map(([label, definition]) => <div key={label} className="flex items-baseline gap-1.5">
      <dt className="shrink-0 font-semibold">{label}</dt>
      <dd className="text-muted">{definition}</dd>
    </div>)}
  </dl>;
}
