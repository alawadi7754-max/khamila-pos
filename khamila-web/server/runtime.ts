/* محرك تشغيل الويب: ينفّذ نفس أكشنز خميلة المنسوخة حرفياً (server/actions.ts)
   على قاعدة SQLite بنفس المخطط والترحيلات.
   التخزين الدائم بأولوية:
   1) Turso/libSQL عند توفر TURSO_DATABASE_URL (+ TURSO_AUTH_TOKEN) — الأفضل.
   2) ملف SQLite مشفّر AES-256-GCM على Vercel Blob عند توفر BLOB_READ_WRITE_TOKEN
      (الموجود أصلاً في مشروع Vercel الحالي) — يُنزَّل ويُرفع مع كل عملية كتابة.
   3) ملف محلي ./khamila-local.db للتطوير فقط. */
import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as schema from "./schema.js";
import { MIGRATIONS } from "./migrations.js";
import type { Ctx } from "./sdk-shim.js";

/* قاعدة البيانات تُحفظ بإصدارات: كل كتابة ملف جديد باسم فريد، والقراءة تأخذ
   الأحدث دائماً. الاستبدال على الاسم نفسه كان يُقرأ أحياناً من ذاكرة CDN
   قديمة فتختفي جلسة الدخول أو مصممة حُفظت للتو («انتهت الجلسة» /
   «المصممة غير موجودة»). الاسم القديم khamila-db.enc يبقى مرشحاً للقراءة
   حتى أول كتابة بالإصدار الجديد فلا تضيع البيانات الحالية. */
const DB_BLOB_PATH = "khamila-db.enc";
const DB_BLOB_PREFIX = "khamila-db-";
let queue: Promise<unknown> = Promise.resolve();
export function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

function blobToken() {
  return process.env.BLOB_READ_WRITE_TOKEN || "";
}
function deriveKey() {
  return createHash("sha256").update(blobToken() + "|khamila-db-v1", "utf8").digest();
}
function encryptDb(buf: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(), iv);
  const data = Buffer.concat([cipher.update(buf), cipher.final()]);
  return Buffer.from(JSON.stringify({
    v: 1, iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64"),
  }), "utf8");
}
function decryptDb(buf: Buffer): Buffer {
  const env = JSON.parse(buf.toString("utf8"));
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(), Buffer.from(env.iv, "base64"));
  decipher.setAuthTag(Buffer.from(env.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(env.data, "base64")), decipher.final()]);
}

async function listDbVersions() {
  const { list } = await import("@vercel/blob");
  // كل الصفحات: حدّ 100 وحده قد يخفي الأحدث إذا تراكمت الإصدارات
  const all: Awaited<ReturnType<typeof list>>["blobs"] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = await list({ prefix: "khamila-db", limit: 1000, cursor });
    all.push(...res.blobs);
    if (!res.hasMore || !res.cursor) break;
    cursor = res.cursor;
  }
  return all
    .filter((b) => b.pathname === DB_BLOB_PATH || (b.pathname.startsWith(DB_BLOB_PREFIX) && b.pathname.endsWith(".enc")))
    .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
      || b.pathname.localeCompare(a.pathname));
}

/* آخر قائمة إصدارات قرأناها في هذه النسخة الدافئة: التنظيف بعد الرفع
   يستخدمها بدل list() إضافية — عمليات التخزين المتقدمة محدودة شهرياً
   على الخطة المجانية (2000) وتجاوزها يحظر المتجر كله. */
let lastKnownVersions: Array<{ url: string; pathname: string; uploadedAt: Date | string }> = [];

/* جلب إصدار واحد بأقل عمليات ممكنة: الرابط العام أولاً، وعند الفشل
   فقط رابط التنزيل ثم قراءة موثّقة برمز التخزين. مهلة صارمة لكل
   محاولة. حظر المتجر (تجاوز حدود الخطة المجانية) يُكشف فوراً من نص
   الرد فلا نهدر محاولات على بقية الإصدارات. */
async function fetchDbVersion(version: { url: string; downloadUrl?: string }): Promise<Buffer> {
  const token = blobToken();
  const attempts: Array<{ url: string; headers?: Record<string, string> }> = [
    { url: version.url },
    ...(version.downloadUrl && version.downloadUrl !== version.url ? [{ url: version.downloadUrl }] : []),
    ...(token ? [{ url: version.url, headers: { authorization: `Bearer ${token}` } }] : []),
  ];
  const statuses: string[] = [];
  for (const attempt of attempts) {
    try {
      const res = await fetch(attempt.url, {
        cache: "no-store",
        headers: attempt.headers,
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      if (res.status === 403) {
        const body = await res.text().catch(() => "");
        if (/store is blocked/i.test(body)) {
          throw new Error("STORE_BLOCKED");
        }
      }
      statuses.push(String(res.status));
    } catch (e: any) {
      if (e?.message === "STORE_BLOCKED") throw e;
      statuses.push(e?.name === "TimeoutError" ? "timeout" : "network");
    }
  }
  throw new Error(statuses.join("/"));
}

async function downloadDbFile(path: string): Promise<boolean> {
  const versions = await listDbVersions();
  lastKnownVersions = versions;
  if (!versions.length) return false;
  /* الأحدث أولاً، وإن تعذّر جلبه أو فكّ تشفيره (حذفه تنظيف متزامن،
     أو تلف، أو رفض مؤقت) نرجع للإصدار الذي قبله بدل إسقاط التطبيق
     كله — البيانات محفوظة في أكثر من إصدار لهذا السبب. لا نبدأ بقاعدة
     فارغة أبداً ما دامت هناك إصدارات موجودة. */
  const failures: string[] = [];
  for (const version of versions.slice(0, 25)) {
    try {
      const plain = decryptDb(await fetchDbVersion(version));
      if (!plain.subarray(0, 16).toString("utf8").startsWith("SQLite format 3")) {
        failures.push("not-sqlite");
        continue;
      }
      writeFileSync(path, plain);
      return true;
    } catch (e: any) {
      if (e?.message === "STORE_BLOCKED") {
        throw new Error(
          "تخزين قاعدة البيانات محظور مؤقتاً من مزوّد الاستضافة لتجاوز حدود الخطة المجانية — "
          + "البيانات محفوظة كما هي ولم تُفقد، والدخول يعود عند رفع الحظر أو نقل التخزين",
        );
      }
      failures.push(String(e?.message || e).slice(0, 60));
    }
  }
  const newest = versions[0];
  let host = "";
  try { host = new URL(newest?.url || "").host; } catch { /* رابط غير صالح */ }
  throw new Error(
    `تعذّر تحميل قاعدة البيانات من التخزين (إصدارات: ${versions.length}، المضيف: ${host}، `
    + `أحدث إصدار: ${newest?.pathname || "-"} بحجم ${newest?.size ?? "-"} بتاريخ ${newest ? new Date(newest.uploadedAt).toISOString() : "-"}، `
    + `آخر الأخطاء: ${failures.slice(0, 2).join("؛ ")})`,
  );
}
async function uploadDbFile(path: string) {
  const { put, del } = await import("@vercel/blob");
  const name = `${DB_BLOB_PREFIX}${Date.now()}-${randomBytes(4).toString("hex")}.enc`;
  const uploaded = await put(name, encryptDb(readFileSync(path)), {
    access: "public", addRandomSuffix: false, allowOverwrite: false,
    contentType: "application/octet-stream", cacheControlMaxAge: 0,
  });
  /* تحقق أن الإصدار الجديد قابل للقراءة فعلاً قبل اعتبار الحفظ تاماً
     وقبل حذف أي إصدار أقدم — إن تعذّرت قراءته يفشل الحفظ صراحة فيبقى
     طلب العميل في صندوق المزامنة، ولا تُمسّ الإصدارات السابقة. */
  let verified = false;
  for (let i = 0; i < 2 && !verified; i++) {
    try {
      decryptDb(await fetchDbVersion({ url: uploaded.url, downloadUrl: uploaded.downloadUrl }));
      verified = true;
    } catch (e: any) {
      if (e?.message === "STORE_BLOCKED") throw e;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  if (!verified) throw new Error("تعذّر التحقق من حفظ قاعدة البيانات في التخزين — لم يُحذف أي إصدار سابق");
  /* تنظيف الإصدارات القديمة من القائمة المعروفة أصلاً (بلا list جديدة):
     إبقاء أحدث 5، وعدم حذف إصدار أحدث من 15 دقيقة حتى لا يختفي إصدار
     يقرأه طلب متزامن الآن (أفضل جهد) */
  try {
    const cutoff = Date.now() - 15 * 60_000;
    const stale = lastKnownVersions.slice(4).filter((b) => new Date(b.uploadedAt).getTime() < cutoff);
    if (stale.length) await del(stale.map((b) => b.url));
  } catch { /* التنظيف لا يعطّل الحفظ */ }
}

async function applyMigrations(client: Client) {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS kh_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  await client.execute(
    "CREATE TABLE IF NOT EXISTS kh_blobs (key TEXT PRIMARY KEY, content_type TEXT NOT NULL, data TEXT NOT NULL)",
  );
  const done = await client.execute("SELECT name FROM kh_migrations");
  const applied = new Set(done.rows.map((r) => String(r.name)));
  for (const m of MIGRATIONS) {
    if (applied.has(m.name)) continue;
    for (const stmt of m.sql.split("--> statement-breakpoint")) {
      const sql = stmt.trim();
      if (!sql) continue;
      try {
        await client.execute(sql);
      } catch (e: any) {
        const msg = String(e?.message || e);
        if (!/already exists|duplicate column/i.test(msg)) throw e;
      }
    }
    await client.execute({
      sql: "INSERT OR IGNORE INTO kh_migrations (name, applied_at) VALUES (?, ?)",
      args: [m.name, new Date().toISOString()],
    });
  }
}

export interface DbSession {
  ctx: Ctx;
  client: Client;
  commit: () => Promise<void>;
  close: () => void;
}

export async function openSession(): Promise<DbSession> {
  const tursoUrl = process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || "";
  let client: Client;
  let filePath = "";
  let blobBacked = false;

  if (tursoUrl) {
    client = createClient({ url: tursoUrl, authToken: process.env.TURSO_AUTH_TOKEN || undefined });
  } else if (blobToken()) {
    blobBacked = true;
    filePath = join(tmpdir(), `khamila-${process.pid}-${Date.now()}.db`);
    await downloadDbFile(filePath);
    client = createClient({ url: `file:${filePath}` });
  } else {
    filePath = process.env.KHAMILA_LOCAL_DB || join(process.cwd(), "khamila-local.db");
    client = createClient({ url: `file:${filePath}` });
  }

  await applyMigrations(client);
  const db = drizzle(client, { schema });
  // بصمة الملف بعد الترحيلات: commit يرفع فقط إن تغيّرت البيانات فعلاً،
  // فأسئلة المساعد والقراءات لا تعيد رفع القاعدة كاملة كل مرة.
  const hashFile = () => { try { return createHash("sha256").update(readFileSync(filePath)).digest("hex"); } catch { return ""; } };
  let initialHash = blobBacked && filePath ? hashFile() : "";

  const ctx: Ctx = {
    db: () => db,
    blobs: {
      async put(key, bytes, opts) {
        await client.execute({
          sql: "INSERT INTO kh_blobs (key, content_type, data) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET content_type = excluded.content_type, data = excluded.data",
          args: [key, opts?.contentType || "application/octet-stream", Buffer.from(bytes).toString("base64")],
        });
      },
      async getUrl(key) {
        return `/api/blob?key=${encodeURIComponent(key)}`;
      },
    },
    inference: {
      async complete(prompt, opts) {
        return inferenceComplete(prompt, opts);
      },
    },
    invalidateQueries() {
      /* على الويب يعيد العميل الجلب بعد كل عملية كما في الأصل */
    },
  };

  return {
    ctx,
    client,
    async commit() {
      if (blobBacked && filePath && existsSync(filePath)) {
        try { await client.execute("PRAGMA wal_checkpoint(TRUNCATE)"); } catch { /* لا WAL */ }
        if (initialHash && hashFile() === initialHash) return;
        await uploadDbFile(filePath);
        initialHash = hashFile();
      }
    },
    close() {
      try { client.close(); } catch { /* مغلق */ }
      if (blobBacked && filePath) {
        for (const suffix of ["", "-wal", "-shm", "-journal"]) {
          try { unlinkSync(filePath + suffix); } catch { /* غير موجود */ }
        }
      }
    },
  };
}

/* مساعد KH AI: يعمل عند ضبط AI_API_KEY (واجهة متوافقة مع OpenAI).
   دون مفتاح يرمي خطأ فتظهر الإجابات الاحتياطية من البيانات الحقيقية
   المكتوبة أصلاً داخل الأكشنز — لا إجابات مخترعة. */
async function inferenceComplete(prompt: string, opts: {
  schema: any; system?: string; images?: any[]; timeout_secs?: number;
}): Promise<any> {
  const apiKey = process.env.AI_API_KEY || process.env.OPENAI_API_KEY || "";
  if (!apiKey) throw new Error("AI_NOT_CONFIGURED");
  const base = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "gpt-4o-mini";
  const isText = !!opts.schema?.safeParse?.("x")?.success;
  const content: any[] = [{ type: "text", text: prompt }];
  for (const img of opts.images || []) {
    content.push({
      type: "image_url",
      image_url: { url: `data:${img.mimeType};base64,${img.dataBase64}` },
    });
  }
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout((opts.timeout_secs || 60) * 1000),
    body: JSON.stringify({
      model,
      messages: [
        ...(opts.system ? [{ role: "system", content: opts.system }] : []),
        { role: "user", content },
      ],
      ...(isText ? {} : { response_format: { type: "json_object" } }),
    }),
  });
  if (!res.ok) throw new Error(`AI_HTTP_${res.status}`);
  const data: any = await res.json();
  const text = data?.choices?.[0]?.message?.content || "";
  if (isText) return text;
  return opts.schema.parse(JSON.parse(text));
}
