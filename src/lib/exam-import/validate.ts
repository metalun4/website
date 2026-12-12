import { AYT_SUBJECTS, AYT_TRACK_SECTIONS, ImportError, SUBJECTS, type AytTrack, type Counts, type ParsedExam, type ParsedQuestion, type Ranking, type SubjectId } from "./types";
import { isCalendarDate, normalizeTopic, solutionUrl, timestampParts } from "./normalize";

function ensure(ok: unknown, message: string): asserts ok { if (!ok) throw new ImportError("VALIDATION", message); }
function hasTwoDecimals(value: number) {
  return Number.isFinite(value) && Math.round(value * 100) / 100 === value;
}

function validOptionalHeader(value: string | null) {
  return value === null || (value.length <= 300 && !/[\u0000\ufffd\p{Cc}]/u.test(value));
}

function counts(row: Counts) {
  ensure([row.question_count, row.correct_count, row.wrong_count, row.blank_count].every(n => Number.isInteger(n) && n >= 0), "Soru sayıları geçersiz.");
  ensure(row.correct_count + row.wrong_count + row.blank_count === row.question_count, "Doğru, yanlış ve boş sayıları toplamı tutmuyor.");
  ensure(row.net === row.correct_count - row.wrong_count / 4, "Net değeri cevap sayılarıyla uyuşmuyor.");
  ensure(row.average_net === null || (hasTwoDecimals(row.average_net) && row.average_net >= -row.question_count / 4 && row.average_net <= row.question_count), "Ortalama net geçersiz.");
}
export function answerCounts(qs: ParsedQuestion[]): Counts {
  const correct_count = qs.filter(q => q.correct_answer === "İPTAL" || q.selected_answer === q.correct_answer).length;
  const blank_count = qs.filter(q => q.correct_answer !== "İPTAL" && q.selected_answer === null).length;
  const wrong_count = qs.length - correct_count - blank_count;
  return { question_count: qs.length, correct_count, wrong_count, blank_count, net: correct_count - wrong_count / 4, average_net: null };
}
const countFields = ["question_count", "correct_count", "wrong_count", "blank_count", "net"] as const;
function reconcile(result: Counts, questions: ParsedQuestion[], message: string) {
  counts(result);
  const actual = answerCounts(questions);
  ensure(countFields.every(k => actual[k] === result[k]), message);
}

function validScore(score: number | null) {
  return score === null || (hasTwoDecimals(score) && score >= 0 && score <= 9999.99);
}

function validateRankings(rankings: Ranking[]) {
  ensure(rankings.length === 4 && new Set(rankings.map(r => r.scope)).size === 4, "Dört farklı sıralama bulunmalı.");
  for (const r of rankings) ensure(["general", "institution", "branch", "class"].includes(r.scope) && Number.isInteger(r.rank) && Number.isInteger(r.participant_count) && r.rank > 0 && r.participant_count >= r.rank, "Sıralama ve katılımcı sayısı tutarsız.");
}

export function validateExam(report: ParsedExam): void {
  const e = report.exam;
  ensure((e.exam_type === "TYT" || e.exam_type === "AYT") && e.name.trim().length > 0 && e.name.length <= 300 && !/[\u0000\ufffd\p{Cc}]/u.test(e.name), "Sınav başlığı okunamadı.");
  ensure(validOptionalHeader(e.institution_name) && validOptionalHeader(e.class_label), "Sınav üst bilgisi geçersiz.");
  ensure(isCalendarDate(e.exam_date), "Sınav tarihi geçersiz.");
  ensure(e.report_generated_at === null || timestampParts(e.report_generated_at), "Rapor oluşturulma tarihi geçersiz.");
  ensure(validScore(e.score), "Puan geçersiz.");
  const unique = new Set<string>();
  for (const q of report.questions) {
    ensure(Number.isInteger(q.question_number), "Soru numarası geçersiz.");
    const key = `${q.subject_id}:${q.question_number}`;
    ensure(!unique.has(key), "Aynı soru birden fazla kez bulundu."); unique.add(key);
    ensure((/^[A-E]$/.test(q.correct_answer) || q.correct_answer === "İPTAL") && (q.selected_answer === null || /^[A-E]$/.test(q.selected_answer)), "Cevap anahtarı eksik veya geçersiz.");
    ensure(normalizeTopic(q.topic_label).length > 0 && q.topic_label.length <= 300 && !/[\u0000\ufffd\p{Cc}]/u.test(q.topic_label), "Bir konu etiketi güvenilir şekilde okunamadı.");
    ensure(q.solution_url === null || solutionUrl(q.solution_url) === q.solution_url, "Soru çözüm bağlantısı geçersiz.");
  }
  reconcile({ question_count: e.total_questions, correct_count: e.total_correct, wrong_count: e.total_wrong, blank_count: e.total_blank, net: e.total_net, average_net: e.average_net }, report.questions, "Rapor toplamları tek tek soru cevaplarıyla uyuşmuyor.");
  if (e.exam_type === "AYT") return validateAyt(report);
  ensure(e.total_questions === 120 && report.questions.length === 120, "TYT raporunda tam 120 soru bulunmalı.");
  ensure(report.ayt_tracks === undefined, "TYT raporunda AYT puan türü geçersiz.");
  for (const q of report.questions) {
    const s = SUBJECTS.find(s => s.id === q.subject_id);
    ensure(s && s.count > 0, "Sorunun doğrudan dersi belirlenemedi.");
    const start = q.subject_id === "tyt_geometry" ? 31 : q.subject_id === "tyt_geography" ? 6 : q.subject_id === "tyt_philosophy" ? 11 : q.subject_id === "tyt_religion" ? 16 : q.subject_id === "tyt_chemistry" ? 8 : q.subject_id === "tyt_biology" ? 15 : 1;
    ensure(q.question_number >= start && q.question_number < start + s.count, "Soru numarası ders aralığının dışında.");
  }
  ensure(report.subjects.length === 13, "13 ders sonucu bulunmalı.");
  const results = new Set<string>();
  for (const r of report.subjects) {
    const s = SUBJECTS.find(s => s.id === r.subject_id);
    ensure(s, "Geçersiz ders sonucu.");
    const aggregate = ["tyt_social", "tyt_math", "tyt_science"].includes(s.id);
    ensure(r.result_scope === "direct" ? s.count > 0 : aggregate && r.result_scope === "aggregate", "Ders sonuç kapsamı geçersiz.");
    const key = `${s.id}:${r.result_scope}`;
    ensure(!results.has(key), "Ders sonucu tekrar ediyor."); results.add(key);
    const ids = new Set<SubjectId>([s.id]);
    if (r.result_scope === "aggregate") for (const child of SUBJECTS) if (child.parent === s.id) ids.add(child.id);
    reconcile(r, report.questions.filter(q => ids.has(q.subject_id)), `${s.name}: ders sonucu soru cevaplarıyla uyuşmuyor.`);
  }
  validateRankings(report.rankings);
}

function validateAyt(report: ParsedExam) {
  ensure(report.exam.score === null && report.rankings.length === 0, "AYT puan ve sıralamaları puan türüne göre ayrılmalı.");
  const tracks = report.ayt_tracks;
  ensure(tracks?.length && tracks.length <= 2, "AYT raporunda SAY veya EA puan türü bulunmalı.");
  const trackIds = new Set<AytTrack>();
  for (const track of tracks) {
    ensure((track.track === "SAY" || track.track === "EA") && !trackIds.has(track.track), "AYT puan türü geçersiz veya tekrarlanmış.");
    ensure(validScore(track.score), "Puan geçersiz.");
    validateRankings(track.rankings);
    trackIds.add(track.track);
  }
  const sections = new Set(tracks.flatMap(track => [...AYT_TRACK_SECTIONS[track.track]]));
  ensure(report.exam.total_questions === 40 * sections.size, "AYT testlerinin soru toplamı geçersiz.");
  const results = new Map(report.subjects.map(r => [`${r.subject_id}:${r.result_scope}`, r]));
  ensure(results.size === report.subjects.length, "Ders sonucu tekrar ediyor.");

  for (const section of sections) {
    const grouped = AYT_SUBJECTS.filter(s => s.parent === section || (s.id === section && s.count !== 0));
    const sectionIds = new Set<SubjectId>(grouped.map(s => s.id));
    const aggregate = results.get(`${section}:aggregate`);
    ensure(aggregate?.question_count === 40, "AYT testinde tam 40 soru bulunmalı.");
    reconcile(aggregate, report.questions.filter(q => sectionIds.has(q.subject_id)), `${section}: test sonucu soru cevaplarıyla uyuşmuyor.`);
    results.delete(`${section}:aggregate`);
    let start = 1;
    for (const subject of grouped) {
      const direct = results.get(`${subject.id}:direct`);
      ensure(direct && (subject.count === null || direct.question_count === subject.count), `${subject.name}: soru sayısı geçersiz.`);
      const questions = report.questions.filter(q => q.subject_id === subject.id);
      reconcile(direct, questions, `${subject.name}: ders sonucu soru cevaplarıyla uyuşmuyor.`);
      ensure(questions.every(q => q.question_number >= start && q.question_number < start + direct.question_count), `${subject.name}: soru numarası ders aralığının dışında.`);
      start += direct.question_count;
      results.delete(`${subject.id}:direct`);
    }
    ensure(start === 41, "AYT testlerinin ders aralıkları geçersiz.");
  }

  ensure(results.size === 0, "Raporun puan türlerine ait olmayan ders sonucu bulundu.");
}
