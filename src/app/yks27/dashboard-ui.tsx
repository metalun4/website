import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from "@/components/ui/table";
import type { Query } from "@/lib/yks-navigation";
import { scopeHref, type YksScope } from "@/lib/yks-scope";
import { ScopeSwitch } from "./scope-switch";
import { dateLabel, number, type calculateExam, type ExamSection } from "./tyt/data";

type DashboardExam = ReturnType<typeof calculateExam> & { id: string };

export function DashboardHeader({ title, scope, section, query, latest }: {
  title: string;
  scope: YksScope;
  section: "/yks27" | "dashboard";
  query?: Query;
  latest?: DashboardExam;
}) {
  return (
    <header className="mb-5">
      <div className="yks-dashboard-heading">
        <h1 id="yks-content" tabIndex={-1}>{title}</h1>
        <ScopeSwitch scope={scope} section={section} query={query} />
      </div>
      {latest && (
        <div className="yks-latest">
          <p>
            <span className="text-muted">Son deneme · <time dateTime={latest.date}>{dateLabel(latest.date)}</time></span>
            <span className="font-medium">{latest.name}</span>
          </p>
          <Link href={scopeHref(scope, latest.id)} className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
            Son denemeyi incele <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      )}
    </header>
  );
}

export function netChange(value: number | null) {
  return {
    value: value === null ? "—" : number(value, 2, true),
    tone: value === null || value === 0 ? undefined : value > 0 ? "correct" : "incorrect",
  };
}

export function SubjectSnapshot({ latest, subjects, scope }: {
  latest: DashboardExam;
  subjects: readonly ExamSection[];
  scope: YksScope;
}) {
  return (
    <section aria-labelledby="subject-heading" className="yks-snapshot">
      <h2 id="subject-heading">Son denemede derslerin</h2>
      <Table className="yks-karne" aria-labelledby="subject-heading">
        <colgroup><col /><col className="w-1/4" /><col span={3} className="w-[14%]" /></colgroup>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Ders</TableHead>
            <TableHead scope="col">Net / Soru</TableHead>
            <TableHead scope="col" aria-label="Doğru">D</TableHead>
            <TableHead scope="col" aria-label="Yanlış">Y</TableHead>
            <TableHead scope="col" aria-label="Boş">B</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {subjects.map((subject, index) => {
            const result = latest.subjects[index];
            return (
              <TableRow key={subject.key}>
                <TableHead scope="row">{subject.label}</TableHead>
                <TableCell className="font-medium">{number(result.net)} <span className="text-muted">/ {subject.questions}</span></TableCell>
                <TableCell data-outcome="correct">{number(result.correct, 0)}</TableCell>
                <TableCell data-outcome="incorrect">{number(result.incorrect, 0)}</TableCell>
                <TableCell>{number(result.empty, 0)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-border px-4 py-1 text-accent">
        <Link href={`${scopeHref(scope, latest.id)}#konu-analizi`} className="inline-flex min-h-11 items-center hover:underline">Soru analizi</Link>
        <Link href={scopeHref(scope, "topics")} className="inline-flex min-h-11 items-center hover:underline">Konu başarısı</Link>
      </div>
    </section>
  );
}
