import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { extractPdf } from "../src/lib/exam-import/extract";
import { parsePdf } from "../src/lib/exam-import/parse";
import type { AytTrack, ExtractedPage, ExtractedPdf } from "../src/lib/exam-import/types";

// This fixture uses the source table geometry with synthetic names, answers, and URLs.
const literature = [
  ["EDEBİYAT", "Edebiyat (EDE-SOS)", 1, 24],
  ["TARİH", "Tarih (EDE-SOS)", 25, 34],
  ["COĞRAFYA", "Coğrafya (EDE-SOS)", 35, 40],
] as const;
const math = [["MATEMATİK", "Matematik (AYT-MAT)", 1, 26], ["GEOMETRİ", "Geometri (AYT-MAT)", 27, 40]] as const;
const science = [
  ["FİZİK", "Fizik (AYT-FEN)", 1, 14],
  ["KİMYA", "Kimya (AYT-FEN)", 15, 27],
  ["BİYOLOJİ", "Biyoloji (AYT-FEN)", 28, 40],
] as const;
const excluded = [
  ["", "Tarih (SOS-2)", 1, 11], ["", "Coğrafya (SOS-2)", 12, 22],
  ["", "Felsefe (SOS-2)", 23, 34], ["", "Din Kültürü (SOS-2)", 35, 40],
] as const;

function fixture(track?: AytTrack): ExtractedPdf {
  const page = (): ExtractedPage => ({ width: 595, height: 842, text: [], links: [] });
  const pages = [page(), page()];
  const [summary, analysis] = pages;
  function row(page: ExtractedPage, baseline: number, entries: [number, string][]) {
    for (const [x, text] of entries) if (text) page.text.push({ text, x, y: baseline - 8, width: text.length * 4, height: 8 });
  }
  function tableRow(baseline: number, entries: string[]) {
    row(summary, baseline, entries.map((text, index) => [[125, 340, 385, 435, 477, 509, 545][index], text]));
  }
  const tests = [
    ...(track === "SAY" ? [] : [{ subjects: literature, total: "AYT-EDEBİYAT-SOSYAL" }]),
    { subjects: math, total: "AYT-MATEMATİK" },
    ...(track === "EA" ? [] : [{ subjects: science, total: "AYT-FEN BİLİMLERİ" }]),
  ];
  const questionCount = 40 * tests.length;
  row(summary, 23, [[22, "Örnek Kurum"]]);
  row(summary, 89, [[22, "Sınav Adı Örnek AYT-3 Kitapçık A"]]);
  row(summary, 113, [[22, "Sınav Tarihi 13.11.2026 Sınıf ÖRNEK"]]);
  row(summary, 135, [[200, "DERS ANALİZİ"]]);
  tableRow(149, ["DERS", "SORU", "DOĞRU", "YANLIŞ", "BOŞ", "NET", "ORT"]);
  let y = 162;
  for (const { subjects, total } of tests) {
    for (const [name, , first, last] of subjects) {
      const count = String(last - first + 1);
      tableRow(y, [name, count, "", "", count, "0,00", "1,00"]);
      y += 13;
    }
    tableRow(y, [total, "40", "", "", "40", "0,00", "3,00"]);
    y += 13;
  }
  tableRow(y, ["TOPLAM", String(questionCount), "", "", String(questionCount), "0,00", "9,00"]);
  row(summary, 320, [[200, "PUAN VE SIRALAMALAR"]]);
  const positions = [43, 125, 175, 228, 283, 325, 375];
  function rankRow(baseline: number, entries: string[]) {
    row(summary, baseline, entries.map((text, index) => [positions[index], text]));
  }
  rankRow(334, ["PUAN TÜRÜ", "PUAN", "GENEL", "KURUM", "SUBE", "SİNİF", "OSYM26"]);
  rankRow(347, ["SAY", "154,87", "1753", "44", "44", "1", "969.667"]);
  rankRow(360, ["EA", "174,29", "1548", "37", "37", "1", "1.134.295"]);
  rankRow(373, ["SÖZ", "148,89", "1282", "23", "23", "1"]);
  row(summary, 386, [[40, "KATILIMCI SAYILARI"], [175, "2831"], [228, "82"], [283, "82"], [325, "1"]]);
  row(summary, 401, [[200, "SON 1 SINAVIN SONUÇLARI"]]);
  rankRow(410, ["EA", "999,99", "1", "1", "1", "1"]);
  row(summary, 840, [[350, "22.11.2026 00:55:40"]]);

  row(analysis, 43, [[200, "KONU ANALİZİ"]]);
  const blocks = [...(track === "SAY" ? [] : literature), ...(!track ? excluded : []), ...math, ...(track === "EA" ? [] : science)];
  const rows = blocks.flatMap(([, heading, first, last]) => [
    { heading, number: null },
    ...Array.from({ length: last - first + 1 }, (_, offset) => ({ heading, number: first + offset })),
  ]);
  const split = track ? [0, 30, 59, rows.length] : [0, 55, 114, rows.length];
  for (let lane = 0; lane < 3; lane++) {
    const x = 185 * lane;
    row(analysis, 71, [[31 + x, "No"], [80 + x, "Konu"], [137 + x, "DC"], [154 + x, "ÖC"], [171 + x, "SO"], [190 + x, "ÇZM"]]);
    for (const [index, item] of rows.slice(split[lane], split[lane + 1]).entries()) {
      const baseline = 84 + index * 12;
      if (item.number === null) {
        row(analysis, baseline, [[29 + x, item.heading]]);
        continue;
      }
      const section = item.heading.split("(")[1].slice(0, -1);
      const label = item.heading.startsWith("Geometri") ? "Trigonometrik Fonksiyonlar" : "Örnek Konu";
      // The lengthy Geometry label preserves its text box alignment in the topic cell.
      row(analysis, baseline, [[32 + x, String(item.number)], [45 + x, label], [140 + x, "A"]]);
      analysis.text.at(-2)!.width = Math.min(analysis.text.at(-2)!.width, 85);
      analysis.links.push({ x: 194 + x, y: baseline - 7, width: 8, height: 8, url: `https://example.com/${section}/${item.number}` });
    }
  }
  row(analysis, 840, [[350, "22.11.2026 00:55:40"]]);
  return { pages, repairedGlyphs: false };
}

test("reads one shared AYT with separate scores and ranks and excludes all SOS-2 links", () => {
  const source = fixture();
  assert.equal(source.pages[1].links.length, 160);
  const report = parsePdf(source);
  assert.equal(report.exam.exam_type, "AYT");
  assert.equal(report.exam.score, null);
  assert.deepEqual(report.rankings, []);
  assert.deepEqual(report.ayt_tracks?.map(track => [track.track, track.score, track.rankings[0].rank]), [["SAY", 154.87, 1753], ["EA", 174.29, 1548]]);
  assert.equal(report.questions.length, 120);
  assert.equal(report.exam.total_blank, 120);
  assert.equal(report.questions.filter(q => q.solution_url).length, 120);
  assert.equal(report.questions.some(q => q.solution_url?.includes("SOS-2")), false);
  assert.equal(report.questions.find(q => q.subject_id === "ayt_math" && q.question_number === 26)?.solution_url, "https://example.com/AYT-MAT/26");
  assert.equal(report.questions.find(q => q.subject_id === "ayt_geometry" && q.question_number === 27)?.topic_label, "Trigonometrik Fonksiyonlar");
  assert.equal(report.questions.at(-1)?.solution_url, "https://example.com/AYT-FEN/40");
});

for (const track of ["SAY", "EA"] as const) {
  test(`a full blank ${track} track counts every question when the other test is absent`, () => {
    const report = parsePdf(fixture(track));
    assert.deepEqual(report.ayt_tracks?.map(result => result.track), [track]);
    assert.deepEqual([report.exam.total_questions, report.exam.total_blank, report.questions.length], [80, 80, 80]);
    assert.ok(report.questions.every(question => question.selected_answer === null));
  });
}

test("rejects missing or incorrectly attributed question sections and inconsistent rankings", () => {
  const wrongSection = fixture();
  wrongSection.pages[1].text.find(b => b.text === "Tarih (EDE-SOS)")!.text = "Tarih (SOS-2)";
  assert.throws(() => parsePdf(wrongSection), /SOS-2 soru aralığı/);
  const missingRank = fixture();
  missingRank.pages[0].text = missingRank.pages[0].text.filter(b => b.text !== "SAY");
  assert.throws(() => parsePdf(missingRank), /SAY sıralama/);
  const strayLink = fixture();
  strayLink.pages[1].links[0].y += 500;
  assert.throws(() => parsePdf(strayLink), /Çözüm bağlantılarının tümü/);
  const combined = fixture();
  combined.pages[0].text.find(b => b.text.includes("Sınav Adı"))!.text = "Sınav Adı Birleştirilmiş TYT AYT Kitapçık A";
  assert.throws(() => parsePdf(combined), /bireysel TYT veya AYT/);
});

const originalPdf = process.env.YKS_AYT_PDF_FIXTURE;
test("original AYT PDF reconciles every retained link and published totals", { skip: !originalPdf }, async () => {
  const bytes = await readFile(originalPdf!);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "cf208d00b12b796d2c067aea7c53467b82ffb0667d8594660e434a924dde4a01", "The fixture matches the verified source report");
  const layout = await extractPdf(bytes);
  const report = parsePdf(layout);
  assert.equal(layout.pages[1].links.length, 160);
  assert.equal(report.questions.filter(q => q.solution_url).length, 120);
  assert.equal(report.exam.exam_date, "2026-11-13");
  assert.deepEqual([report.exam.total_questions, report.exam.total_correct, report.exam.total_wrong, report.exam.total_blank, report.exam.total_net, report.exam.average_net], [120, 25, 15, 80, 21.25, 26.58]);
  assert.deepEqual(report.ayt_tracks?.map(track => [track.track, track.score, track.rankings[0].rank, track.rankings[0].participant_count]), [["SAY", 154.87, 1753, 2831], ["EA", 174.29, 1548, 2831]]);
  assert.equal(report.questions.find(q => q.subject_id === "ayt_literature" && q.question_number === 2)?.topic_label, "Paragrafın Ana Düşüncesi");
  assert.deepEqual(report.questions.at(-1) && { ...report.questions.at(-1), solution_url: undefined }, {
    question_number: 40, subject_id: "ayt_biology", topic_label: "İnsanda Sindirim Sistemi", correct_answer: "D", selected_answer: null, solution_url: undefined,
  });
});
