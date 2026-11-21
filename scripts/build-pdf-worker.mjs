import { build } from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pdfjs = require("pdfjs-dist/package.json");
if (pdfjs.version !== "6.4.299") throw new Error("Review the PDF.js decode guard before changing pdfjs-dist.");

// Generate a private copy for text extraction. Fail the build if any expected
// decoder hook moves, so package updates cannot silently drop the limits.
let worker = await readFile(require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"), "utf8");
function replaceOnce(anchor, replacement) {
  const matches = worker.match(anchor);
  if (matches?.length !== 1) throw new Error(`Expected one PDF.js decode guard anchor: ${anchor}`);
  worker = worker.replace(anchor, replacement);
}
replaceOnce(/    const buffer2 = new Uint8Array\(size\);/g,
  "    decodeControls.reserve(size);\n    const buffer2 = new Uint8Array(size);");
replaceOnce(/    const maxLzwDictionarySize = 4096;/g,
  "    decodeControls.reserveLzwDictionary();\n    const maxLzwDictionarySize = 4096;");
replaceOnce(/    this.pixBytes = colors \* bits \+ 7 >> 3;\r?\n    this.rowBytes = columns \* colors \* bits \+ 7 >> 3;/g, `    if (!Number.isSafeInteger(colors) || colors < 1 || !Number.isSafeInteger(columns) || columns < 1 || ![1, 2, 4, 8, 16].includes(bits)) {
      throw new FormatError("Invalid predictor parameters");
    }
    this.pixBytes = Math.ceil(colors * bits / 8);
    this.rowBytes = Math.ceil(columns * colors * bits / 8);
    decodeControls.checkSize(this.rowBytes);`);
replaceOnce(/      const compArray = new Uint8Array\(colors \+ 1\);/g,
  "      decodeControls.reserve(colors + 1);\n      const compArray = new Uint8Array(colors + 1);");
replaceOnce(/      prevRow = new Uint8Array\(rowBytes\);/g,
  "      decodeControls.reserve(rowBytes);\n      prevRow = new Uint8Array(rowBytes);");
replaceOnce(/  async asyncGetBytesFromDecompressionStream\(name\) \{[\s\S]*?\r?\n  \}(?=\r?\n  reset\(\))/g, `  async asyncGetBytesFromDecompressionStream(name) {
    this.stream.reset();
    const bytes = (this.stream.isAsync && await this.stream.asyncGetBytes()) || this.stream.getBytes();
    return { decompressed: decodeControls.decompress(bytes, name), compressed: bytes };
  }`);
replaceOnce(/    const decodedData = BrotliDecode\(new Int8Array\(bytes.buffer, bytes.byteOffset, bytes.length\)\);/g, `    const decodedData = decodeControls.decompress(bytes, "brotli");
    if (!decodedData) throw new FormatError("Invalid Brotli stream");`);
replaceOnce(/export \{ WorkerMessageHandler \};/g, `let decodeControls;
export function setDecodeControls(controls) {
  decodeControls = controls;
}
// Image resources are allowed in reports, but decoding them as text is unsupported.
for (const ImageStream of [JpegStream, JpxStream, Jbig2Stream, CCITTFaxStream]) {
  ImageStream.prototype.decodeImage = () => decodeControls.rejectImage();
}
export { WorkerMessageHandler };`);
await writeFile("src/lib/exam-import/pdfjs-worker.generated.mjs", worker);

await build({
  entryPoints: ["src/lib/exam-import/worker-entry.ts"],
  outfile: "src/lib/exam-import/pdf-worker.generated.mjs",
  bundle: true, platform: "node", format: "esm", target: "node24",
  mainFields: ["main"],
  external: ["pdfjs-dist/*"], minify: true, legalComments: "eof",
});
