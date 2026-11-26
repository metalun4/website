import { turkishDate, turkishNumber } from "./normalize";
import { AYT_SUBJECTS, AYT_TRACK_SECTIONS, ImportError, SUBJECTS, type AytTrack, type Counts, type ExtractedPdf, type LinkBox, type ParsedExam, type ParsedQuestion, type SubjectId, type SubjectResult, type TextBox } from "./types";
import { validateExam } from "./validate";

function fail(message: string): never { throw new ImportError("LAYOUT", message); }
const fold = (s: string) => s.normalize("NFKC").toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
type Line = { y: number; boxes: TextBox[]; text: string };
function joined(boxes: TextBox[]) {
  let value = "", right = -Infinity;
  for (const b of [...boxes].sort((a, b) => a.x - b.x)) {
    value += value && b.x - right > 1.2 ? ` ${b.text}` : b.text;
    right = b.x + b.width;
  }
  return value.replace(/\s+/g, " ").trim();
}
export function lines(text: TextBox[]): Line[] {
  const result: Line[] = [];
  for (const b of [...text].sort((a, b) => (a.y + a.height) - (b.y + b.height) || a.x - b.x)) {
    const baseline = b.y + b.height;
    const last = result.at(-1);
    if (last && Math.abs(last.y - baseline) <= 2) last.boxes.push(b);
    else result.push({ y: baseline, boxes: [b], text: "" });
  }
  return result.map(l => ({ ...l, text: joined(l.boxes) }));
}
const heading = (rows: Line[], value: string) => rows.findIndex(r => fold(r.text) === value);
function centers(row: Line, labels: string[]): number[] {
  return labels.map(label => {
    const b = row.boxes.find(b => fold(b.text) === label);
    if (!b) fail("Tablo sütun başlıkları tanınamadı.");
    return b.x + b.width / 2;
  });
}
function cells(row: Line, positions: number[]): string[] {
  return positions.map((x, i) => joined(row.boxes.filter(b => {
    const center = b.x + b.width / 2;
    return center >= (i ? (positions[i - 1] + x) / 2 : -Infinity) && center < (i + 1 < positions.length ? (x + positions[i + 1]) / 2 : Infinity);
  })));
}
const rowSubjects: Record<string, [SubjectId, "direct" | "aggregate"]> = {
  "tyt-turkce": ["tyt_turkish", "direct"], "tarih": ["tyt_history", "direct"], "cografya": ["tyt_geography", "direct"], "felsefe": ["tyt_philosophy", "direct"], "din kulturu": ["tyt_religion", "direct"],
  "tyt-sosyal bilimler": ["tyt_social", "aggregate"], "matematik": ["tyt_math", "direct"], "geometri": ["tyt_geometry", "direct"], "tyt-matematik": ["tyt_math", "aggregate"],
  "fizik": ["tyt_physics", "direct"], "kimya": ["tyt_chemistry", "direct"], "biyoloji": ["tyt_biology", "direct"], "tyt-fen bilimleri": ["tyt_science", "aggregate"],
};
const aytRowSubjects: typeof rowSubjects = {
  "edebiyat": ["ayt_literature", "direct"], "tarih": ["ayt_history", "direct"], "cografya": ["ayt_geography", "direct"],
  "ayt-edebiyat-sosyal": ["ayt_literature_social", "aggregate"],
  "matematik": ["ayt_math", "direct"], "geometri": ["ayt_geometry", "direct"], "ayt-matematik": ["ayt_math", "aggregate"],
  "fizik": ["ayt_physics", "direct"], "kimya": ["ayt_chemistry", "direct"], "biyoloji": ["ayt_biology", "direct"], "ayt-fen bilimleri": ["ayt_science", "aggregate"],
};
const aytQuestionSubjects = new Map<string, SubjectId>([
  ["edebiyat (ede-sos)", "ayt_literature"], ["tarih (ede-sos)", "ayt_history"], ["cografya (ede-sos)", "ayt_geography"],
  ["matematik (ayt-mat)", "ayt_math"], ["geometri (ayt-mat)", "ayt_geometry"],
  ["fizik (ayt-fen)", "ayt_physics"], ["kimya (ayt-fen)", "ayt_chemistry"], ["biyoloji (ayt-fen)", "ayt_biology"],
]);
const excludedAytRanges = new Map<string, readonly [number, number]>([
  ["tarih (sos-2)", [1, 11]], ["cografya (sos-2)", [12, 22]], ["felsefe (sos-2)", [23, 34]], ["din kulturu (sos-2)", [35, 40]],
]);
const allSubjects = [...SUBJECTS, ...AYT_SUBJECTS];
function readCounts(c: string[]): Counts {
  if (c.length !== 7 || !c[1] || !c[5]) fail("Ders tablosunun zorunlu sayıları eksik.");
  // Empty count cells are printed zeros in this verified table layout. The
  // independent answer reconciliation below must also agree before import.
  return { question_count: turkishNumber(c[1]), correct_count: c[2] ? turkishNumber(c[2]) : 0, wrong_count: c[3] ? turkishNumber(c[3]) : 0, blank_count: c[4] ? turkishNumber(c[4]) : 0, net: turkishNumber(c[5]), average_net: c[6] ? turkishNumber(c[6]) : null };
}
export function parsePdf(pdf: ExtractedPdf): ParsedExam {
  if (pdf.pages.length !== 2) fail("Bireysel iki sayfalık TYT veya AYT karnesi gerekli.");
  const [first, second] = pdf.pages;
  const p1 = lines(first.text);
  const ders = heading(p1, "ders analizi"), ranking = heading(p1, "puan ve siralamalar");
  const history = p1.findIndex(r => /^son \d+ sinavin sonuclari$/.test(fold(r.text)));
  if (ders < 0 || ranking <= ders || (history >= 0 && history <= ranking)) fail("Raporun ders ve sıralama bölümleri tanınamadı.");
  // Everything after the history heading is excluded, even a matching exam.
  const header = p1.slice(0, ders);
  const nameRow = header.find(r => r.text.includes("Sınav Adı"));
  const dateRow = header.find(r => r.text.includes("Sınav Tarihi"));
  const name = nameRow?.text.match(/Sınav Adı\s+(.+?)\s+Kitapçık/)?.[1]?.trim();
  const date = dateRow?.text.match(/Sınav Tarihi\s+(\d{1,2}\.\d{1,2}\.\d{4})/)?.[1];
  if (!name || !date) fail("Sınavın kendi başlığı ve tarihi okunamadı.");
  const foldedName = fold(name);
  const isTyt = foldedName.includes("tyt"), isAyt = foldedName.includes("ayt");
  if (isTyt === isAyt || /birlestirilmis/.test(foldedName)) fail("Yalnızca bireysel TYT veya AYT raporları içe aktarılabilir.");
  const examDate = turkishDate(date);
  const classLabel = dateRow?.text.match(/Sınıf\s+(.+)$/)?.[1]?.trim() ?? null;
  const generated = p1.filter(r => r.y > first.height * .9).map(r => r.text).join(" ").match(/(\d{1,2}\.\d{1,2}\.\d{4})\s+(\d{2}:\d{2}:\d{2})/);
  if (generated && !/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(generated[2])) fail("Rapor oluşturulma saati geçersiz.");
  const reportGeneratedAt = generated ? `${turkishDate(generated[1])}T${generated[2]}` : null;
  const statRows = p1.slice(ders + 1, ranking);
  const statHeader = statRows.find(r => fold(r.text).startsWith("ders soru"));
  if (!statHeader) fail("Ders tablosu başlıkları eksik.");
  const xs = centers(statHeader, ["ders", "soru", "dogru", "yanlis", "bos", "net", "ort"]);
  const subjects: SubjectResult[] = []; let total: Counts | undefined;
  for (const row of statRows.filter(r => r.y > statHeader.y + 2)) {
    const c = cells(row, xs), label = fold(c[0]);
    if (label === "toplam") { if (total) fail("Toplam satırı tekrar ediyor."); total = readCounts(c); continue; }
    const knownRows = isAyt ? aytRowSubjects : rowSubjects;
    const s = Object.hasOwn(knownRows, label) ? knownRows[label] : undefined;
    if (!s) fail("Desteklenmeyen veya okunamayan bir ders satırı bulundu.");
    subjects.push({ subject_id: s[0], result_scope: s[1], ...readCounts(c) });
  }
  if (!total) fail("Raporun kendi toplam satırı eksik.");
  const rankEnd = history < 0 ? p1.findIndex(r => r.y > first.height * .9) : history;
  const rankRows = p1.slice(ranking + 1, rankEnd < 0 ? undefined : rankEnd);
  const rh = rankRows.find(r => r.boxes.some(b => fold(b.text) === "genel"));
  if (!rh) fail("Sıralama tablosu eksik.");
  const rankX = centers(rh, ["puan turu", "puan", "genel", "kurum", "sube", "sinif"]);
  // Keep an explicit right boundary: ÖSYM estimate columns are not rankings.
  const osym = rh.boxes.filter(b => fold(b.text).startsWith("osym")).sort((a, b) => a.x - b.x)[0];
  if (!osym) fail("Sıralama sütun sınırı belirlenemedi.");
  const bounded = (row: Line) => ({ ...row, boxes: row.boxes.filter(b => b.x + b.width / 2 < (rankX[5] + osym.x + osym.width / 2) / 2) });
  const pr = rankRows.find(r => fold(r.text).startsWith("katilimci sayilari"));
  if (!pr) fail("Katılımcı satırı eksik.");
  const participants = cells(bounded(pr), rankX);
  const scopes = ["general", "institution", "branch", "class"] as const;
  function scoreAndRankings(label: "TYT" | AytTrack) {
    const rows = rankRows.map(r => cells(bounded(r), rankX))
      .filter(c => label === "TYT" ? /^TYT\b/.test(c[0]) : c[0] === label);
    if (rows.length !== 1) fail(`${label} sıralama satırı eksik veya tekrarlanmış.`);
    const values = rows[0];
    return { score: values[1] ? turkishNumber(values[1]) : null, rankings: scopes.map((scope, i) => ({ scope, rank: turkishNumber(values[i + 2]), participant_count: turkishNumber(participants[i + 2]) })) };
  }
  const tytScore = isTyt ? scoreAndRankings("TYT") : null;
  const aytTracks = isAyt ? (Object.keys(AYT_TRACK_SECTIONS) as AytTrack[])
    .filter(track => AYT_TRACK_SECTIONS[track].every(id => subjects.some(s => s.subject_id === id && s.result_scope === "aggregate")))
    .map(track => ({ track, ...scoreAndRankings(track) })) : null;

  const p2 = lines(second.text);
  if (heading(p2, "konu analizi") < 0) fail("Konu analizi sayfası eksik.");
  const qh = p2.find(r => r.boxes.filter(b => fold(b.text) === "dc").length === 3);
  if (!qh) fail("Üç sütunlu soru analizi başlıkları okunamadı.");
  const starts = qh.boxes.filter(b => fold(b.text) === "no").sort((a, b) => a.x - b.x).map(b => b.x - 5);
  if (starts.length !== 3) fail("Soru analizi sütunları belirlenemedi.");
  const questions: ParsedQuestion[] = [];
  const matchedLinks = new Set<LinkBox>();
  const excluded = new Set<number>();
  const aytHeadings = new Set<string>();
  let subject: SubjectId | undefined;
  let excludedRange: readonly [number, number] | undefined;
  for (let lane = 0; lane < 3; lane++) {
    const left = starts[lane], right = starts[lane + 1] ?? second.width;
    // AYT lanes share column order and may end later than TYT, as with FEN #40.
    if (isTyt) subject = undefined;
    const boxes = second.text.filter(b => b.x >= left && b.x < right && b.y + b.height > qh.y + 2 && b.y < second.height * (isAyt ? .94 : .9));
    const localHeader = { ...qh, boxes: qh.boxes.filter(b => b.x >= left && b.x < right) };
    const [dc, oc, so, solution] = centers(localHeader, ["dc", "oc", "so", "czm"]);
    const dcLeft = dc - (oc - dc) / 2;
    const localRows = lines(boxes);
    for (const row of localRows) {
      const label = fold(row.text);
      const headingSubject = isAyt
        ? aytQuestionSubjects.get(label)
        : SUBJECTS.find(s => s.count > 0 && fold(s.name) === label)?.id;
      const headingExcluded = isAyt ? excludedAytRanges.get(label) : undefined;
      if (headingSubject || headingExcluded) {
        if (isAyt && aytHeadings.has(label)) fail("Soru analizi ders başlığı tekrar ediyor.");
        aytHeadings.add(label);
        subject = headingSubject;
        excludedRange = headingExcluded;
        continue;
      }
      const leftText = joined(row.boxes.filter(b => b.x + b.width / 2 < dcLeft));
      // Some reports replace the entire row with a centered cancellation label.
      // Only an explicit marker qualifies; a missing answer key is an error.
      const cancelled = /^(\d{1,2})\s+iptal$/.test(label);
      const m = (cancelled ? row.text : leftText).match(/^(\d{1,2})\s+(.+)$/);
      if (!m || (!subject && !excludedRange)) fail("Soru satırı veya ders başlığı güvenilir şekilde okunamadı.");
      const values = cells({ ...row, boxes: row.boxes.filter(b => b.x + b.width / 2 >= dcLeft) }, [dc, oc, so, solution]);
      if (!cancelled && !/^[A-E]$/.test(values[0])) fail(`${allSubjects.find(s => s.id === subject)?.name ?? "SOS-2"} ${m[1]}: cevap anahtarı eksik veya geçersiz.`);
      if (values[1] && !/^[A-E]$/.test(values[1])) fail("Öğrenci cevabı okunamadı.");
      const correct = (cancelled ? "İPTAL" : values[0]) as ParsedQuestion["correct_answer"], selected = (values[1] || null) as ParsedQuestion["selected_answer"];
      const expectedStatus = selected === null ? "" : selected === correct ? "+" : "-";
      if (!cancelled && values[2].replace(/−/g, "-") !== expectedStatus) fail("Soru cevabı ile raporun doğru/yanlış işareti uyuşmuyor.");
      const matches = second.links.filter(a => a.x + a.width / 2 > (so + solution) / 2 && a.x + a.width / 2 < right && Math.abs(a.y + a.height / 2 - (row.y - Math.max(...row.boxes.map(b => b.height)) / 2)) < 5);
      if (matches.length > 1) fail("Bir soruya birden fazla çözüm bağlantısı denk geliyor.");
      if (matches[0]) {
        if (matchedLinks.has(matches[0])) fail("Bir çözüm bağlantısı birden fazla soruya denk geliyor.");
        matchedLinks.add(matches[0]);
      }
      const questionNumber = Number(m[1]);
      if (excludedRange) {
        if (questionNumber < excludedRange[0] || questionNumber > excludedRange[1] || excluded.has(questionNumber)) fail("SOS-2 soru aralığı geçersiz.");
        excluded.add(questionNumber);
      } else if (subject) {
        questions.push({ question_number: questionNumber, subject_id: subject, topic_label: m[2].trim(), correct_answer: correct, selected_answer: selected, solution_url: matches[0]?.url ?? null });
      }
    }
  }
  const institution = header[0] && !/(ad soyad|numara|sinav|kitapcik|sinif)/.test(fold(header[0].text)) ? header[0].text : null;
  const report: ParsedExam = {
    exam: { exam_type: isAyt ? "AYT" : "TYT", name, exam_date: examDate, institution_name: institution, class_label: classLabel, score: tytScore?.score ?? null, total_questions: total.question_count, total_correct: total.correct_count, total_wrong: total.wrong_count, total_blank: total.blank_count, total_net: total.net, average_net: total.average_net, report_generated_at: reportGeneratedAt, source_pdf_path: null },
    subjects, rankings: tytScore?.rankings ?? [], ...(aytTracks ? { ayt_tracks: aytTracks } : {}), questions, warnings: [],
  };
  if ([...aytHeadings].some(label => label.endsWith("(sos-2)")) && excluded.size !== 40) fail("SOS-2 bölümünün soru aralıkları eksik.");
  if (matchedLinks.size !== second.links.length) fail("Çözüm bağlantılarının tümü tek bir soru satırıyla eşleştirilemedi.");
  if (!questions.some(q => q.solution_url)) report.warnings.push("Bu PDF çözüm bağlantısı içermiyor.");
  for (const q of questions.filter(q => q.correct_answer === "İPTAL")) report.warnings.push(`${allSubjects.find(s => s.id === q.subject_id)?.name} ${q.question_number}: İPTAL (rapor toplamlarında doğru kabul edilmiştir).`);
  validateExam(report);
  return report;
}
