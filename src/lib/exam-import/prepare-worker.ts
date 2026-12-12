import { Worker, type WorkerOptions } from "node:worker_threads";
import { join } from "node:path";
import { ImportError, type ParsedExam } from "./types";

const MAX_CONCURRENT_WORKERS = 2;
const MAX_QUEUED_WORKERS = 4;
let activeWorkers = 0;
const waitQueue: (() => void)[] = [];

export async function withPdfWorkerSlot<T>(run: () => Promise<T>): Promise<T> {
  if (activeWorkers >= MAX_CONCURRENT_WORKERS) {
    if (waitQueue.length >= MAX_QUEUED_WORKERS) {
      throw new ImportError("LIMIT", "Şu anda çok fazla PDF işleniyor. Kısa süre sonra yeniden deneyin.");
    }
    await new Promise<void>(resolve => { waitQueue.push(resolve); });
  }
  activeWorkers++;
  try {
    return await run();
  } finally {
    activeWorkers--;
    waitQueue.shift()?.();
  }
}

export function prepareReport(bytes: Uint8Array): Promise<ParsedExam> {
  return withPdfWorkerSlot(() => new Promise((resolve, reject) => {
    const copy = new Uint8Array(bytes);
    const filename = join(process.cwd(), "src/lib/exam-import/pdf-worker.generated.mjs");
    // Skip Turbopack's worker rewrite so Node loads the already bundled file
    // and can resolve the private PDF.js module at runtime.
    const worker: Worker = Reflect.construct(Worker, [filename, {
      execArgv: [], workerData: { bytes: copy.buffer }, transferList: [copy.buffer],
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
    } satisfies WorkerOptions]);
    let finished = false;
    const finish = (error?: Error, report?: ParsedExam) => {
      if (finished) return;
      finished = true; clearTimeout(timer);
      void worker.terminate().finally(() => { if (error) reject(error); else resolve(report!); });
    };
    const timer = setTimeout(() => finish(new ImportError("TIMEOUT", "PDF işleme süresi aşıldı. Daha küçük, metin içeren bir rapor yükleyin.")), 20_000);
    worker.once("message", (result: { report?: ParsedExam; error?: { code: string; message: string } }) => {
      if (result.error) finish(new ImportError(result.error.code, result.error.message));
      else if (result.report) finish(undefined, result.report);
      else finish(new ImportError("PDF", "PDF işlemi tamamlanamadı."));
    });
    worker.once("error", () => finish(new ImportError("LIMIT", "PDF işlenemedi veya kaynak sınırını aştı.")));
    worker.once("exit", () => { if (!finished) finish(new ImportError("PDF", "PDF işlemi tamamlanamadı.")); });
  }));
}
