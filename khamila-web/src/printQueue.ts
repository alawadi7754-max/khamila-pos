/* طابور طباعة خلفي: كبسة زر الطباعة تُسجَّل فوراً (أجزاء من الثانية) وتعود
   الواجهة حرة مباشرة — تقدر تكبس طباعة على عدة فواتير بنفس الثانية فتدخل
   كلها الطابور وتخرج من الطابعة تباعاً بترتيب الكبس، دون أن تظهر أي فاتورة
   أو بياناتها على الشاشة ودون تجميد الواجهة.
   التجهيز (رسم الفاتورة/تحميل صورتها) يبدأ لحظة الكبس وبالتوازي لكل
   الفواتير، والإرسال للطابعة وحده متسلسل حتى لا تختلط الأوراق. */

type Any = any;

export interface PrintJob {
  /** وصف قصير للقياس والسجل فقط — لا يُعرض على الشاشة */
  label: string;
  /** تجهيز يبدأ فور الكبس وبالتوازي مع بقية الطابور */
  prepare?: () => Promise<Any>;
  /** إرسال فعلي للطابعة — يُنفَّذ متسلسلاً بترتيب الكبس */
  run: (prepared: Any) => Promise<void>;
  onDone?: (ms: number) => void;
  onError?: (error: string) => void;
}

export interface PrintTiming {
  label: string;
  /** زمن تسجيل الكبسة في الطابور (عودة الواجهة حرة) */
  enqueueMs: number;
  /** زمن التجهيز من الكبسة حتى جاهزية الإرسال */
  prepareMs: number;
  /** زمن الإرسال الفعلي للطابعة */
  sendMs: number;
  /** من الكبسة حتى خروج الورقة/انتهاء الإرسال، شاملاً الانتظار في الطابور */
  totalMs: number;
  ok: boolean;
}

export interface PrintQueueStatus {
  queued: number;
  printing: boolean;
  failed: { id: number; label: string; error: string }[];
  done: number;
  lastMs: number;
}

interface Entry {
  id: number;
  job: PrintJob;
  prepared: Promise<Any>;
  enqueuedAt: number;
  enqueueMs: number;
}

const now = () =>
  typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();

let seq = 0;
const queue: Entry[] = [];
const failed: { id: number; label: string; error: string; job: PrintJob }[] = [];
const listeners = new Set<() => void>();
let printing = false;
let doneCount = 0;
let lastMs = 0;

export const printTimings: PrintTiming[] = [];

function snapshot(): PrintQueueStatus {
  return {
    queued: queue.length,
    printing,
    failed: failed.map(({ id, label, error }) => ({ id, label, error })),
    done: doneCount,
    lastMs,
  };
}
let current: PrintQueueStatus = snapshot();
function emit() {
  current = snapshot();
  listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } });
}
export function subscribePrintQueue(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function getPrintQueueStatus(): PrintQueueStatus {
  return current;
}

async function processQueue(): Promise<void> {
  if (printing) return;
  printing = true;
  emit();
  try {
    while (queue.length) {
      const entry = queue.shift()!;
      emit();
      const sendStart = now();
      let prepareMs = 0;
      try {
        const prepared = await entry.prepared;
        prepareMs = Math.max(0, sendStart - entry.enqueuedAt);
        await entry.job.run(prepared);
        const totalMs = now() - entry.enqueuedAt;
        lastMs = totalMs;
        doneCount++;
        printTimings.push({
          label: entry.job.label,
          enqueueMs: entry.enqueueMs,
          prepareMs,
          sendMs: now() - sendStart,
          totalMs,
          ok: true,
        });
        entry.job.onDone?.(totalMs);
      } catch (e: Any) {
        const error = String(e?.message || e || "تعذّرت الطباعة");
        failed.push({ id: entry.id, label: entry.job.label, error, job: entry.job });
        printTimings.push({
          label: entry.job.label,
          enqueueMs: entry.enqueueMs,
          prepareMs,
          sendMs: now() - sendStart,
          totalMs: now() - entry.enqueuedAt,
          ok: false,
        });
        entry.job.onError?.(error);
      }
      emit();
    }
  } finally {
    printing = false;
    emit();
  }
}

/** تسجيل طباعة في الطابور والعودة فوراً — لا انتظار ولا عرض للفاتورة. */
export function enqueuePrint(job: PrintJob): { id: number; position: number; enqueueMs: number } {
  const t0 = now();
  const id = ++seq;
  // التجهيز يبدأ الآن وبالتوازي، حتى لو كانت الطابعة مشغولة بفاتورة قبلها
  const prepared: Promise<Any> = job.prepare
    ? Promise.resolve().then(() => job.prepare!())
    : Promise.resolve(undefined);
  prepared.catch(() => { /* الخطأ يُعالج عند دور الإرسال */ });
  queue.push({ id, job, prepared, enqueuedAt: t0, enqueueMs: 0 });
  const position = queue.length + (printing ? 1 : 0);
  const enqueueMs = now() - t0;
  const entry = queue[queue.length - 1];
  if (entry) entry.enqueueMs = enqueueMs;
  emit();
  void processQueue();
  return { id, position, enqueueMs };
}

/** إعادة إرسال ما فشل (انقطع البلوتوث مثلاً) — بنفس ترتيبه الأصلي. */
export function retryFailedPrints(): number {
  const retry = failed.splice(0, failed.length);
  for (const f of retry) enqueuePrint(f.job);
  emit();
  return retry.length;
}
export function clearFailedPrints(): void {
  failed.length = 0;
  emit();
}

if (typeof window !== "undefined") {
  (window as Any).__khPrintTimings = printTimings;
  (window as Any).__khPrintQueue = getPrintQueueStatus;
}
