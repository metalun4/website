import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pdfDecodeControls, withPdfDecodeBudget } from "./decode-budget";
import { repairGlyphs } from "./glyphs";
import { solutionUrl } from "./normalize";
import { ImportError, type ExtractedPdf } from "./types";

export const MAX_PDF_BYTES = 2 * 1024 * 1024;
const MAX_PAGE_TEXT_ITEMS = 20_000;
const MAX_PAGE_TEXT_CHARS = 500_000;
const MAX_PAGE_ANNOTATIONS = 250;

export async function extractPdf(bytes: Uint8Array, options: { timeoutMs?: number } = {}): Promise<ExtractedPdf> {
  if (!bytes.length || bytes.length > MAX_PDF_BYTES) throw new ImportError("SIZE", "PDF en fazla 2 MiB olabilir.");
  if (!Buffer.from(bytes.subarray(0, 1024)).includes(Buffer.from("%PDF-"))) throw new ImportError("FILE", "Geçerli bir PDF dosyası seçin.");
  try {
    return await withPdfDecodeBudget(() => extractPages(bytes, options.timeoutMs ?? 15_000));
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError("PDF", "PDF açılamadı. Dosya bozuk, şifreli veya desteklenmeyen biçimde olabilir.");
  }
}

async function readBoundedTextItems(page: { streamTextContent(): ReadableStream<{ items: unknown[] }> }) {
  const reader = page.streamTextContent().getReader();
  const items: { str: string; transform: number[]; width: number; height: number }[] = [];
  let totalItems = 0;
  let totalChars = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value?.items ?? [];
      totalItems += chunk.length;
      if (totalItems > MAX_PAGE_TEXT_ITEMS) {
        throw new ImportError("LIMIT", "PDF içerik sınırı aşıldı.");
      }
      for (const item of chunk) {
        if (item && typeof item === "object" && "str" in item && typeof item.str === "string") {
          totalChars += item.str.length;
          if (totalChars > MAX_PAGE_TEXT_CHARS) {
            throw new ImportError("LIMIT", "PDF içerik sınırı aşıldı.");
          }
          if (item.str.trim()) {
            items.push(item as { str: string; transform: number[]; width: number; height: number });
          }
        }
      }
    }
    return items;
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function extractPages(bytes: Uint8Array, timeoutMs: number): Promise<ExtractedPdf> {
  const fixed = await repairGlyphs(bytes);
  // Load our guarded fake worker before PDF.js creates its first document.
  const workerPath = join(process.cwd(), "src/lib/exam-import/pdfjs-worker.generated.mjs");
  const worker: { setDecodeControls(controls: typeof pdfDecodeControls): void } = await import(pathToFileURL(workerPath).href);
  worker.setDecodeControls(pdfDecodeControls);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(fixed.bytes), useSystemFonts: false, disableFontFace: true, stopAtErrors: true, verbosity: 0 });
  let expired = false;
  const expire = () => { expired = true; void task.destroy(); };
  const timer = timeoutMs <= 0 ? (expire(), undefined) : setTimeout(expire, timeoutMs);
  try {
    const doc = await task.promise;
    if (doc.numPages !== 2) throw new ImportError("FORMAT", "İki sayfalık bireysel TYT veya AYT raporu gerekli.");
    const pages: ExtractedPdf["pages"] = [];
    for (let n = 1; n <= 2; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const rawItems = await readBoundedTextItems(page);
      const annotations = await page.getAnnotations();
      if (annotations.length > MAX_PAGE_ANNOTATIONS) throw new ImportError("LIMIT", "PDF içerik sınırı aşıldı.");
      const text = rawItems.map(item => {
        const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
        const height = Math.abs(item.height);
        return { text: item.str, x, y: baseline - height, width: item.width, height };
      });
      if (text.length < 30) throw new ImportError("SCANNED", "PDF okunabilir metin içermiyor. OCR desteklenmiyor; metin içeren karneyi yükleyin.");
      const links = annotations.flatMap(a => {
        if (a.subtype !== "Link" || !Array.isArray(a.rect)) return [];
        const rawUrl = typeof a.url === "string" && a.url ? a.url : typeof a.unsafeUrl === "string" && a.unsafeUrl ? a.unsafeUrl : null;
        if (!rawUrl) return [];
        const url = solutionUrl(rawUrl);
        if (!url) throw new ImportError("LINK", "PDF güvenli olmayan bir çözüm bağlantısı içeriyor.");
        const r = [...viewport.convertToViewportPoint(a.rect[0], a.rect[1]), ...viewport.convertToViewportPoint(a.rect[2], a.rect[3])];
        return [{ x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), width: Math.abs(r[2] - r[0]), height: Math.abs(r[3] - r[1]), url }];
      });
      pages.push({ width: viewport.width, height: viewport.height, text, links });
      page.cleanup();
    }
    if (expired) throw new ImportError("TIMEOUT", "PDF işleme süresi aşıldı.");
    return { pages, repairedGlyphs: fixed.repaired };
  } catch (error) {
    if (expired) throw new ImportError("TIMEOUT", "PDF işleme süresi aşıldı.");
    throw error;
  } finally { clearTimeout(timer); await task.destroy(); }
}
