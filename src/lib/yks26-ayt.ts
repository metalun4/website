import { answerTotals } from "@/app/yks27/tyt/data";

// AYT answer counts from the supplied YKS 2026 result. Mathematics is shared by both tracks.
const mathematics = answerTotals(11, 1, 40).net!;
const physics = answerTotals(1, 4, 14).net!;
const chemistry = answerTotals(1, 0, 13).net!;
const biology = answerTotals(3, 5, 13).net!;
const literature = answerTotals(6, 3, 24).net!;
const history = answerTotals(3, 1, 10).net!;
const geography = answerTotals(3, 2, 6).net!;

export const yks26AytNet = {
  say: mathematics + physics + chemistry + biology,
  ea: mathematics + literature + history + geography,
};
