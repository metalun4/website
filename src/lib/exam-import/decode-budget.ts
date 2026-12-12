import { AsyncLocalStorage } from "node:async_hooks";
import { brotliDecompressSync, inflateSync } from "node:zlib";
import { ImportError } from "./types";

export const MAX_STREAM_BYTES = 8 * 1024 * 1024;
export const LZW_DICTIONARY_BYTES = 24 * 1024;
const MAX_DECODE_ALLOCATIONS = 64 * 1024 * 1024;
type Budget = { remaining: number; error?: ImportError };
const current = new AsyncLocalStorage<Budget>();

export function withPdfDecodeBudget<T>(parse: () => Promise<T>): Promise<T> {
  const budget: Budget = { remaining: MAX_DECODE_ALLOCATIONS };
  return current.run(budget, async () => {
    try {
      return await parse();
    } finally {
      // Both parsers can catch low-level decoding errors and try to recover.
      if (budget.error) throw budget.error;
    }
  });
}

function activeBudget() {
  const budget = current.getStore();
  if (!budget) throw new Error("PDF decoding requires an active budget.");
  if (budget.error) throw budget.error;
  return budget;
}

function rejectDecode(code: "LIMIT" | "FORMAT", message: string): never {
  const budget = activeBudget();
  budget.error = new ImportError(code, message);
  throw budget.error;
}

function rejectLimit(): never {
  return rejectDecode("LIMIT", "PDF akış boyutu sınırı aşıldı.");
}

function checkSize(bytes: number) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > MAX_STREAM_BYTES) rejectLimit();
}

export function reserveDecodeBytes(bytes: number) {
  checkSize(bytes);
  const budget = activeBudget();
  if (bytes > budget.remaining) rejectLimit();
  budget.remaining -= bytes;
}

export const pdfDecodeControls = {
  checkSize,
  reserve: reserveDecodeBytes,
  reserveLzwDictionary() {
    reserveDecodeBytes(LZW_DICTIONARY_BYTES);
  },
  decompress(bytes: Uint8Array, encoding: "deflate" | "brotli") {
    const budget = activeBudget();
    // zlib can hold output chunks and the concatenated result simultaneously.
    const limit = Math.min(MAX_STREAM_BYTES, Math.floor(budget.remaining / 2));
    if (limit === 0) rejectLimit();
    let decoded: Buffer;
    try {
      const decompress = encoding === "brotli" ? brotliDecompressSync : inflateSync;
      decoded = decompress(bytes, { maxOutputLength: limit });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") rejectLimit();
      // Charge a bounded estimate for malformed streams that fall back to JS decoding without wiping out the budget on small checksum quirks.
      const fallbackCharge = Math.min(2 * limit, Math.max(bytes.byteLength * 4, 64 * 1024));
      budget.remaining = Math.max(0, budget.remaining - fallbackCharge);
      return null;
    }
    reserveDecodeBytes(decoded.byteLength);
    reserveDecodeBytes(decoded.byteLength);
    return decoded;
  },
  rejectImage(): never {
    return rejectDecode("FORMAT", "PDF görüntü akışı metin olarak işlenemiyor.");
  },
};
