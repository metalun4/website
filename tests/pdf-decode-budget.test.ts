import assert from "node:assert/strict";
import { test } from "node:test";
import { brotliCompressSync, deflateSync } from "node:zlib";
import { PDFArray, PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";
import { MAX_STREAM_BYTES, pdfDecodeControls, reserveDecodeBytes, withPdfDecodeBudget } from "../src/lib/exam-import/decode-budget";
import { extractPdf } from "../src/lib/exam-import/extract";
import { repairGlyphs } from "../src/lib/exam-import/glyphs";
import { withPdfWorkerSlot } from "../src/lib/exam-import/prepare-worker";
import { safePdfUrl } from "../src/lib/pdf-url";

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

test("small malformed native streams do not drain the 64 MiB decode budget", async () => {
  await withPdfDecodeBudget(async () => {
    const malformed = Buffer.from([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x99]);
    for (let i = 0; i < 6; i++) {
      assert.equal(pdfDecodeControls.decompress(malformed, "deflate"), null);
    }
    const valid = pdfDecodeControls.decompress(deflateSync(Buffer.from("ok")), "deflate");
    assert.deepEqual(valid, Buffer.from("ok"));
  });
});

test("repairGlyphs ignores beginbfrange and cross-line <0000> entries in ToUnicode CMaps", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  const cmap = [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "2 beginbfchar",
    "<0003> <0020>",
    "<0000> <FFFD>",
    "endbfchar",
    "1 beginbfrange",
    "<0010> <0012> <0000>",
    "endbfrange",
    "endcmap",
    "end end",
  ].join("\n");
  const fontDict = doc.context.obj({
    Type: PDFName.of("Font"),
    Subtype: PDFName.of("Type0"),
    ToUnicode: doc.context.register(doc.context.flateStream(cmap)),
  });
  doc.context.register(fontDict);
  const bytes = await doc.save();
  const result = await withPdfDecodeBudget(() => repairGlyphs(bytes));
  assert.equal(result.repaired, false);
});

test("extractPdf rejects javascript: link annotations with LINK and surfaces TIMEOUT on expiry", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < 2; p++) {
    const page = doc.addPage([600, 800]);
    for (let line = 0; line < 35; line++) {
      page.drawText(`Row ${line}`, { x: 40, y: 750 - line * 16, size: 10, font });
    }
    if (p === 1) {
      const link = doc.context.obj({
        Type: PDFName.of("Annot"),
        Subtype: PDFName.of("Link"),
        Rect: [40, 700, 120, 720],
        A: { S: PDFName.of("URI"), URI: PDFString.of("javascript:alert(1)") },
      });
      page.node.set(PDFName.of("Annots"), PDFArray.withContext(doc.context));
      (page.node.get(PDFName.of("Annots")) as PDFArray).push(doc.context.register(link));
    }
  }
  const bytes = await doc.save();
  await assert.rejects(() => extractPdf(bytes), { code: "LINK" });

  const slowDoc = await PDFDocument.create();
  const slowFont = await slowDoc.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < 2; p++) {
    const page = slowDoc.addPage([600, 800]);
    for (let line = 0; line < 200; line++) {
      page.drawText(`Line ${line} text`, { x: 40, y: 780 - (line % 40) * 16, size: 10, font: slowFont });
    }
  }
  const slowBytes = await slowDoc.save();
  await assert.rejects(() => extractPdf(slowBytes, { timeoutMs: 0 }), { code: "TIMEOUT" });
});

test("withPdfWorkerSlot caps active concurrency and rejects excess queue pressure", async () => {
  let active = 0;
  let peak = 0;
  const gates: (() => void)[] = [];
  const hold = () => withPdfWorkerSlot(async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise<void>(resolve => { gates.push(resolve); });
    active--;
  });

  const admitted = Array.from({ length: 6 }, () => hold());
  await assert.rejects(() => hold(), { code: "LIMIT" });
  assert.equal(peak, 2);
  while (gates.length || active > 0) {
    gates.shift()?.();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  await Promise.all(admitted);
  assert.equal(peak, 2);
});

test("safePdfUrl enforces the 2048-character cap after URL percent-encoding", () => {
  const utf8Path = "ş".repeat(400);
  const longEncoded = `https://example.test/${utf8Path}`;
  assert.ok(longEncoded.length <= 2048);
  assert.ok(new URL(longEncoded).href.length > 2048);
  assert.equal(safePdfUrl(longEncoded), null);
  const ok = safePdfUrl("https://example.test/çözüm");
  assert.ok(ok);
  assert.equal(safePdfUrl(ok), ok);
});
