import { scopeHref } from "@/lib/yks-scope";
import { ExternalLink } from "lucide-react";
import { safePdfUrl } from "@/lib/pdf-url";
import { questionHref, type TopicQueryParams } from "@/lib/topic-stats";
import { isMissedQuestion, type BreakdownQuestion, type TopicBreakdown } from "@/lib/topic-view";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { dateLabel, formatPercent, number } from "../data";
import { TopicLink } from "./group-state";
import { DrilldownExamLink } from "./topic-navigation";

function outcomeLabel(question: BreakdownQuestion) {
  if (question.correctAnswer === "İPTAL") return "İptal · Doğru sayıldı";
  if (!question.selectedAnswer) return "Boş";
  return question.selectedAnswer === question.correctAnswer ? "Doğru" : "Yanlış";
}
export function TopicDetail({ breakdown, subjectName, params }: { breakdown: TopicBreakdown; subjectName: string; params: TopicQueryParams }) {
  const topic = breakdown.topic;
  if (!topic) return null;
  const missedOnly = params.questions === "missed";
  const exams = missedOnly ? breakdown.exams.flatMap(exam => {
    const questions = exam.questions.filter(isMissedQuestion);
    return questions.length ? [{ ...exam, questions }] : [];
  }) : breakdown.exams;
  const hasMisses = breakdown.exams.some(exam => exam.questions.some(isMissedQuestion));
  const observed = breakdown.exams.filter(exam => exam.metrics.valid > 0);
  const first = observed[0], last = observed.at(-1);
  const delta = first && last && first !== last && first.metrics.success !== null && last.metrics.success !== null ? (last.metrics.success - first.metrics.success) * 100 : null;
  return <Card id="konu-detayi" className="yks-drilldown"><CardHeader>
    <CardTitle><h2 id="konu-detayi-baslik" tabIndex={-1} data-topic-id={topic.id} className="scroll-mt-6">{topic.name}</h2></CardTitle>
    <CardDescription>{subjectName}{topic.groupName ? ` · ${topic.groupName}` : " · Grupsuz konu"}</CardDescription>
    <div className="flex flex-wrap items-center gap-x-3">
      {hasMisses || missedOnly ? <Button asChild variant="outline"><TopicLink params={{ ...params, questions: missedOnly ? undefined : "missed" }}>{missedOnly ? "Tüm soruları göster" : "Kaçırılan soruları göster"}</TopicLink></Button> : null}
      <Button asChild variant="link"><TopicLink params={{ ...params, topic: undefined }}>Konu detayını kapat</TopicLink></Button>
    </div>
  </CardHeader><CardContent>
    {topic.needsReview ? <p className="mb-3 text-muted">Konu adı inceleme bekliyor. Başarı, yazılı etiket üzerinden hesaplanır.</p> : null}
    {missedOnly ? <h3 className="mb-4 text-sm font-semibold">Yanlış ve boş sorular</h3> : <p className="mb-4 text-sm text-muted">{observed.length < 2 ? "Eğilim için bu aralıkta en az iki deneme gerekir." : `İlk denemeden son denemeye başarı farkı ${number(delta, 2, true)} yüzde puan.`}</p>}
    {!exams.length ? <p>{missedOnly ? "Seçilen aralıkta bu konudan yanlış veya boş soru yok." : "Seçilen aralıkta bu konudan soru yok."}</p> : exams.map(exam => <article key={exam.id} className="yks-drilldown-exam"><h3 className="font-semibold"><DrilldownExamLink id={`konu-deneme-${exam.id}`} href={scopeHref(params.scope ?? "tyt", exam.id)} className="hover:text-accent hover:underline">{exam.name}</DrilldownExamLink></h3><p className="mt-1 text-xs text-muted"><time dateTime={exam.examDate}>{dateLabel(exam.examDate)}</time></p><p className="mt-2 text-sm leading-6 text-muted">{missedOnly ? `${exam.metrics.wrong} yanlış · ${exam.metrics.blank} boş` : <>{exam.metrics.valid} geçerli soru · {exam.metrics.correct} doğru · {exam.metrics.wrong} yanlış · {exam.metrics.blank} boş · Başarı {exam.metrics.success === null ? "Soru yok" : formatPercent(exam.metrics.success)} · Net {number(exam.metrics.net)}{exam.metrics.cancelled ? ` · ${exam.metrics.cancelled} iptal soru başarıya katılmaz` : ""}</>}</p><ul className="mt-3 flex flex-wrap gap-2">{exam.questions.map(question => {
      const solution = safePdfUrl(question.solutionUrl);
      return <li key={question.questionNumber} className="yks-question-chip"><DrilldownExamLink id={`konu-soru-${exam.id}-${question.subjectId}-${question.questionNumber}`} href={questionHref(exam.id, question.subjectId, question.questionNumber, params.scope)} prefetch={false}>Soru {question.questionNumber}</DrilldownExamLink><Badge variant="outline" className="ml-2">{outcomeLabel(question)}</Badge><span className="block text-muted">Anahtar {question.correctAnswer} · Cevap {question.selectedAnswer ?? "—"}</span>{solution ? <a href={solution} target="_blank" rel="noopener noreferrer">Çözümü aç<ExternalLink size={14} aria-hidden="true" className="ml-1" /></a> : null}</li>;
    })}</ul></article>)}
  </CardContent></Card>;
}
