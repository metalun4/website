import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateExam, movingAverage3, subjectParts, type Exam } from "@/app/yks27/tyt/data";
import { HEATMAP_BINS, answerDistribution, distributionScopes, heatmapLevel, heatmapRows, lastAverage, lostNet, movingAverage3Included, recentComparison, type DistributionExam, type HeatmapExam } from "@/app/yks27/tyt/coach-model";

test("lastAverage averages the last three finite values and skips gaps", () => {
  assert.equal(lastAverage([]), null);
  assert.equal(lastAverage([null, null]), null);
  assert.equal(lastAverage([1, 2, 3, 4]), 3);
  assert.equal(lastAverage([10, null, 20, null, 30]), 20);
  assert.equal(lastAverage([10, null, 20, Number.NaN, 30, null]), 20);
  assert.equal(lastAverage([1, 2, 3, 4], 2), 3.5);
});

test("lastAverage with fewer than the window averages what exists", () => {
  assert.equal(lastAverage([8]), 8);
  assert.equal(lastAverage([null, 4, null, 6]), 5);
  assert.equal(lastAverage([null, 4]), 4);
});

test("heatmapLevel boundaries follow the bins", () => {
  assert.deepEqual(HEATMAP_BINS, [0.2, 0.4, 0.6, 0.8]);
  assert.equal(heatmapLevel(null), null);
  assert.equal(heatmapLevel(-0.5), 0);
  assert.equal(heatmapLevel(0), 0);
  assert.equal(heatmapLevel(0.1999), 0);
  assert.equal(heatmapLevel(0.2), 1);
  assert.equal(heatmapLevel(0.4), 2);
  assert.equal(heatmapLevel(0.6), 3);
  assert.equal(heatmapLevel(0.8), 4);
  assert.equal(heatmapLevel(1), 4);
});

function heatmapExam(id: string, nets: Record<string, number | null>): HeatmapExam {
  return { id, parts: subjectParts.map(part => ({ id: part.id, net: nets[part.id] ?? null })) };
}

test("heatmapRows computes ratio, level and the recent average from recentFrom", () => {
  const exams = [
    heatmapExam("e1", { tyt_turkish: 40, tyt_math: null }),
    heatmapExam("e2", { tyt_turkish: 8, tyt_math: 6 }),
  ];
  const history = [
    heatmapExam("h1", { tyt_turkish: 4 }),
    heatmapExam("h2", { tyt_turkish: 8 }),
    heatmapExam("h3", { tyt_turkish: 12 }),
    ...exams,
  ];
  const rows = heatmapRows(exams, history);
  assert.equal(rows.length, subjectParts.length);
  assert.deepEqual(rows.map(row => row.id), subjectParts.map(part => part.id));

  const turkish = rows[0];
  assert.equal(turkish.label, "Türkçe");
  assert.equal(turkish.questions, 40);
  assert.deepEqual(turkish.cells, [
    { examId: "e1", net: 40, ratio: 1, level: 4 },
    { examId: "e2", net: 8, ratio: 0.2, level: 1 },
  ]);
  // recent uses the last three of the full history (h3, e1, e2), not only the two visible exams
  assert.equal(turkish.recent, (12 + 40 + 8) / 3);

  const math = rows[1];
  assert.deepEqual(math.cells[0], { examId: "e1", net: null, ratio: null, level: null });
  assert.deepEqual(math.cells[1], { examId: "e2", net: 6, ratio: 0.2, level: 1 });
  assert.equal(math.recent, 6);
});

test("heatmapRows defaults recentFrom to the given exams and keeps negative ratios at level 0", () => {
  const exams = [heatmapExam("a", { tyt_physics: -1 }), heatmapExam("b", { tyt_physics: 4 })];
  const physics = heatmapRows(exams).find(row => row.id === "tyt_physics")!;
  assert.equal(physics.cells[0].level, 0);
  assert.equal(physics.cells[0].ratio, -1 / 7);
  assert.equal(physics.recent, 1.5);
  const empty = heatmapRows([]).find(row => row.id === "tyt_physics")!;
  assert.deepEqual(empty.cells, []);
  assert.equal(empty.recent, null);
});

function exam(parts?: Exam["parts"]): Exam {
  return {
    date: "2026-10-02", name: "Example", rank: null, participants: null, average_net: null,
    subjects: [
      { correct: 30, incorrect: 6, average: 27.8 },
      { correct: 17, incorrect: 3, average: 13.17 },
      { correct: 7, incorrect: 0, average: 14.21 },
      { correct: 4, incorrect: 2, average: 5.36 },
    ],
    ...(parts === undefined ? {} : { parts }),
  };
}

test("calculateExam returns every sub-subject part with net and empty answers", () => {
  const calculated = calculateExam(exam([
    { id: "tyt_turkish", correct: 30, incorrect: 6, average: 27.8 },
    { id: "tyt_geometry", correct: 4, incorrect: 2, average: 3.1 },
    { id: "tyt_religion", correct: null, incorrect: null, average: null },
  ]));
  assert.equal(calculated.parts.length, subjectParts.length);
  const turkish = calculated.parts[0];
  assert.deepEqual(turkish, {
    id: "tyt_turkish", label: "Türkçe", section: "turkce", questions: 40,
    correct: 30, incorrect: 6, average: 27.8, net: 30 - 6 * 0.25, empty: 4,
  });
  const geometry = calculated.parts.find(part => part.id === "tyt_geometry")!;
  assert.equal(geometry.section, "matematik");
  assert.equal(geometry.net, 4 - 2 * 0.25);
  assert.equal(geometry.empty, 4);
  const math = calculated.parts.find(part => part.id === "tyt_math")!;
  assert.deepEqual(
    { correct: math.correct, incorrect: math.incorrect, average: math.average, net: math.net, empty: math.empty },
    { correct: null, incorrect: null, average: null, net: null, empty: null },
  );
  const religion = calculated.parts.find(part => part.id === "tyt_religion")!;
  assert.equal(religion.net, null);
  assert.equal(religion.empty, null);
});

test("calculateExam without parts returns all-null parts and keeps existing fields", () => {
  const withoutParts = calculateExam(exam());
  assert.equal(withoutParts.parts.length, subjectParts.length);
  for (const part of withoutParts.parts) {
    assert.equal(part.correct, null);
    assert.equal(part.incorrect, null);
    assert.equal(part.average, null);
    assert.equal(part.net, null);
    assert.equal(part.empty, null);
  }
  assert.equal(withoutParts.net, 30 - 6 * 0.25 + 17 - 3 * 0.25 + 7 + 4 - 2 * 0.25);
  assert.equal(withoutParts.subjects.length, 4);
  assert.equal(withoutParts.average, null);
});

const lostExam = (parts: { id: string; correct: number | null; incorrect: number | null }[]) => ({ parts });

test("lostNet splits lost net into blank and wrong parts that sum to questions minus net", () => {
  const rows = lostNet([lostExam([{ id: "tyt_math", correct: 20, incorrect: 4 }])]);
  const math = rows.find(row => row.id === "tyt_math")!;
  const net = 20 - 4 * 0.25;
  assert.equal(math.questions, 30);
  assert.equal(math.exams, 1);
  assert.equal(math.fromBlank, 6);
  assert.equal(math.fromWrong, 5);
  assert.equal(math.fromBlank! + math.fromWrong!, math.questions - net);
  assert.equal(math.lost, math.questions - net);
});

test("lostNet means skip exams with null counts and count only usable exams", () => {
  const rows = lostNet([
    lostExam([{ id: "tyt_math", correct: 20, incorrect: 4 }]),
    lostExam([{ id: "tyt_math", correct: 10, incorrect: 10 }]),
    lostExam([{ id: "tyt_math", correct: null, incorrect: null }]),
    lostExam([{ id: "tyt_math", correct: 12, incorrect: null }]),
    lostExam([]),
  ]);
  const math = rows.find(row => row.id === "tyt_math")!;
  assert.equal(math.exams, 2);
  assert.equal(math.fromBlank, (6 + 10) / 2);
  assert.equal(math.fromWrong, (5 + 12.5) / 2);
  assert.equal(math.lost, (11 + 22.5) / 2);
  const geometry = rows.find(row => row.id === "tyt_geometry")!;
  assert.deepEqual([geometry.exams, geometry.lost, geometry.fromBlank, geometry.fromWrong], [0, null, null, null]);
});

test("lostNet sorts by lost net descending, nulls last, ties in subjectParts order", () => {
  const rows = lostNet([lostExam([
    { id: "tyt_turkish", correct: 10, incorrect: 0 },
    { id: "tyt_physics", correct: 0, incorrect: 7 },
    { id: "tyt_history", correct: 0, incorrect: 0 },
    { id: "tyt_philosophy", correct: 0, incorrect: 0 },
  ])]);
  assert.deepEqual(rows.slice(0, 4).map(row => row.id), ["tyt_turkish", "tyt_physics", "tyt_history", "tyt_philosophy"]);
  assert.equal(rows[0].lost, 30);
  assert.equal(rows[1].lost, 7 * 1.25);
  assert.equal(rows[2].lost, 5);
  assert.equal(rows.length, subjectParts.length);
  assert.ok(rows.slice(4).every(row => row.lost === null));
  assert.deepEqual(rows.slice(4).map(row => row.id), subjectParts.map(part => part.id).filter(id => !["tyt_turkish", "tyt_physics", "tyt_history", "tyt_philosophy"].includes(id)));
});

test("lostNet include predicate filters exams before averaging", () => {
  const first = lostExam([{ id: "tyt_math", correct: 20, incorrect: 4 }]);
  const second = lostExam([{ id: "tyt_math", correct: 10, incorrect: 10 }]);
  assert.deepEqual(lostNet([first, second], exam => exam === second), lostNet([second]));
  assert.deepEqual(lostNet([first, second]), lostNet([first, second], () => true));
  assert.equal(lostNet([first, second], () => false).every(row => row.lost === null), true);
});

const distributionExam = (id: string, date: string, overrides: Partial<DistributionExam> = {}): DistributionExam => ({
  id,
  name: `Deneme ${id}`,
  date,
  correct: 90,
  incorrect: 20,
  empty: 10,
  subjects: [
    { correct: 30, incorrect: 5, empty: 5 },
    { correct: 12, incorrect: 3, empty: 5 },
    { correct: 25, incorrect: 6, empty: 9 },
    { correct: 15, incorrect: 4, empty: 1 },
  ],
  parts: [
    { id: "tyt_turkish", correct: 30, incorrect: 5, empty: 5 },
    { id: "tyt_math", correct: 20, incorrect: 6, empty: 4 },
    { id: "tyt_geometry", correct: 5, incorrect: 2, empty: 3 },
    { id: "tyt_physics", correct: 4, incorrect: 1, empty: 2 },
  ],
  ...overrides,
});

test("answerDistribution overall uses 120 questions and the exam-level counts", () => {
  const [row] = answerDistribution([distributionExam("e1", "2026-10-02")], "overall");
  assert.deepEqual(row, {
    examId: "e1", name: "Deneme e1", date: "2026-10-02", questions: 120,
    correct: 90, wrong: 20, blank: 10, attempt: 110 / 120,
  });
});

test("answerDistribution section uses the subject questions and subject counts", () => {
  const [row] = answerDistribution([distributionExam("e1", "2026-10-02")], "sosyal");
  assert.deepEqual(
    [row.questions, row.correct, row.wrong, row.blank],
    [20, 12, 3, 5],
  );
  assert.equal(row.attempt, 15 / 20);
  const [math] = answerDistribution([distributionExam("e1", "2026-10-02")], "matematik");
  assert.deepEqual([math.questions, math.correct, math.wrong, math.blank], [40, 25, 6, 9]);
});

test("answerDistribution part uses the part questions and part counts", () => {
  const [row] = answerDistribution([distributionExam("e1", "2026-10-02")], "tyt_math");
  assert.deepEqual(
    { questions: row.questions, correct: row.correct, wrong: row.wrong, blank: row.blank },
    { questions: 30, correct: 20, wrong: 6, blank: 4 },
  );
  assert.equal(row.attempt, 26 / 30);
  const [geometry] = answerDistribution([distributionExam("e1", "2026-10-02")], "tyt_geometry");
  assert.equal(geometry.questions, 10);
  assert.equal(geometry.attempt, 7 / 10);
});

test("answerDistribution keeps exams in input order and yields null rows for missing data", () => {
  const exams = [
    distributionExam("e1", "2026-10-02"),
    distributionExam("e2", "2026-10-09", { parts: [] }),
    distributionExam("e3", "2026-10-16", { correct: null, incorrect: null, empty: null, subjects: [] }),
  ];
  const rows = answerDistribution(exams, "tyt_physics");
  assert.deepEqual(rows.map(row => row.examId), ["e1", "e2", "e3"]);
  assert.equal(rows[0].attempt, 5 / 7);
  assert.deepEqual(
    [rows[1].correct, rows[1].wrong, rows[1].blank, rows[1].attempt],
    [null, null, null, null],
  );
  const overall = answerDistribution(exams, "overall");
  assert.equal(overall[2].attempt, null);
  assert.equal(overall[2].blank, null);
  assert.equal(overall[2].questions, 120);
  const sectionWithoutRow = answerDistribution([distributionExam("e4", "2026-10-23", { subjects: [] })], "fen");
  assert.deepEqual([sectionWithoutRow[0].correct, sectionWithoutRow[0].attempt], [null, null]);
});

test("answerDistribution attempt is (correct + wrong) / questions and ignores blanks", () => {
  const [row] = answerDistribution([distributionExam("e1", "2026-10-02", {
    parts: [{ id: "tyt_religion", correct: 0, incorrect: 0, empty: 5 }],
  })], "tyt_religion");
  assert.equal(row.attempt, 0);
  assert.equal(row.blank, 5);
  const full = answerDistribution([distributionExam("e1", "2026-10-02", {
    parts: [{ id: "tyt_religion", correct: 3, incorrect: 2, empty: 0 }],
  })], "tyt_religion");
  assert.equal(full[0].attempt, 1);
});

test("distributionScopes lists overall, the four sections and every part once each", () => {
  const values = distributionScopes.map(option => option.value);
  assert.equal(values[0], "overall");
  assert.equal(new Set(values).size, values.length);
  assert.equal(values.length, 1 + 4 + subjectParts.length);
  assert.ok(values.includes("matematik") && values.includes("tyt_religion"));
});

test("movingAverage3Included with no exclusions equals movingAverage3 exactly", () => {
  const cases: (number | null)[][] = [
    [],
    [5],
    [1, 2, 3],
    [10, null, 30, 40, 50],
    [1, 2, Number.NaN, 4, 5, 6.5],
    [0.1, 0.2, 0.3, 0.7, 1.1],
  ];
  for (const values of cases) {
    assert.deepEqual(movingAverage3Included(values, values.map(() => true)), movingAverage3(values));
  }
});

test("movingAverage3Included skips an excluded exam and leaves its position null", () => {
  const values = [10, 20, 30, 40, 50];
  const result = movingAverage3Included(values, [true, false, true, true, true]);
  assert.equal(result[1], null, "The excluded exam has no point");
  assert.equal(result[2], null, "Only two included exams precede this point");
  assert.equal(result[3], (10 + 30 + 40) / 3, "The previous two INCLUDED exams are used");
  assert.equal(result[4], (30 + 40 + 50) / 3);
});

test("movingAverage3Included keeps the all-or-nothing gap rule for included exams", () => {
  const result = movingAverage3Included([10, null, 30, 40], [true, true, true, true]);
  assert.deepEqual(result, [null, null, null, null]);
  // The excluded exam at index 1 is skipped, so the gap there does not break the window of included exams.
  const excludedGap = movingAverage3Included([10, null, 30, 40, 50], [true, false, true, true, true]);
  assert.deepEqual(excludedGap, [null, null, null, (10 + 30 + 40) / 3, (30 + 40 + 50) / 3]);
});

test("recentComparison compares the latest with the mean of the three included nets before it", () => {
  const nets = [10, 20, 30, 40, 50];
  const result = recentComparison(nets, [true, false, true, true, true]);
  assert.equal(result.count, 3);
  assert.ok(Math.abs((result.baseline ?? Number.NaN) - (40 + 30 + 10) / 3) < 1e-9);
  assert.ok(Math.abs((result.difference ?? Number.NaN) - (50 - (40 + 30 + 10) / 3)) < 1e-9);
});

test("recentComparison averages fewer than three when there are fewer included nets", () => {
  assert.deepEqual(recentComparison([null, 4, 6], [true, true, true]), { baseline: 4, difference: 2, count: 1 });
  assert.deepEqual(recentComparison([10, 20, 30], [true, true, false]), { baseline: 15, difference: 15, count: 2 });
});

test("recentComparison has no baseline without an earlier included net", () => {
  assert.deepEqual(recentComparison([5], [true]), { baseline: null, difference: null, count: 0 });
  assert.deepEqual(recentComparison([], []), { baseline: null, difference: null, count: 0 });
  assert.deepEqual(recentComparison([5, 6], [false, true]), { baseline: null, difference: null, count: 0 });
});

test("recentComparison still compares an excluded latest exam", () => {
  const result = recentComparison([10, 20, 30], [true, true, false]);
  assert.equal(result.difference, 15, "The latest exam is compared although it is excluded");
});

test("lostNet with the exclusion predicate leaves excluded exams out of the means", () => {
  // Physics has 7 questions: 5 correct, 1 wrong, 1 blank loses 1 + 1.25 = 2.25; 7 wrong loses 8.75.
  const exams = [
    { ...lostExam([{ id: "tyt_physics", correct: 5, incorrect: 1 }]), excluded: false },
    { ...lostExam([{ id: "tyt_physics", correct: 0, incorrect: 7 }]), excluded: true },
  ];
  const physics = (rows: ReturnType<typeof lostNet>) => rows.find(row => row.id === "tyt_physics")!;
  const withExclusion = physics(lostNet(exams, exam => !exam.excluded));
  assert.equal(withExclusion.exams, 1);
  assert.equal(withExclusion.lost, 2.25);
  const everything = physics(lostNet(exams));
  assert.equal(everything.exams, 2);
  assert.equal(everything.lost, 5.5);
});
