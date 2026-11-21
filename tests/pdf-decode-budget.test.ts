import assert from "node:assert/strict";
import { test } from "node:test";
import { brotliCompressSync, deflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { MAX_STREAM_BYTES, pdfDecodeControls, reserveDecodeBytes, withPdfDecodeBudget } from "../src/lib/exam-import/decode-budget";
import { repairGlyphs } from "../src/lib/exam-import/glyphs";

function leaveDecodeBytes(remaining: number) {
  for (let n = 0; n < 7; n++) reserveDecodeBytes(MAX_STREAM_BYTES);
  reserveDecodeBytes(MAX_STREAM_BYTES - remaining);
}

test("stream allocation limits still fail the import when a parser catches the error", async () => {
  await assert.rejects(withPdfDecodeBudget(async () => {
    assert.throws(() => reserveDecodeBytes(MAX_STREAM_BYTES + 1), { code: "LIMIT" });
  }), { code: "LIMIT" });
});

test("loading a regular PDF uses the same budget as font decoding", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  const bytes = await doc.save();
  await assert.rejects(withPdfDecodeBudget(async () => {
    leaveDecodeBytes(0);
    await repairGlyphs(bytes);
  }), { code: "LIMIT" });
  assert.equal((await withPdfDecodeBudget(() => repairGlyphs(bytes))).repaired, false);
});

test("native decoders respect the remaining output budget", async () => {
  const input = Buffer.from("TYT report");
  for (const [encoding, compressed] of [
    ["deflate", deflateSync(input)],
    ["brotli", brotliCompressSync(input)],
  ] as const) {
    await assert.rejects(withPdfDecodeBudget(async () => {
      leaveDecodeBytes(4);
      pdfDecodeControls.decompress(compressed, encoding);
    }), { code: "LIMIT" });
    const result = await withPdfDecodeBudget(async () => pdfDecodeControls.decompress(compressed, encoding));
    assert.deepEqual(result, input);
  }
});
