/* مدخل Worker خميلة الكامل (2026.12.29-3): الواجهة من dist في GitHub
   كما كانت، و/api/* تُنفَّذ هنا على Cloudflare D1 (الخطة المجانية)
   بنفس أكشنز خميلة حرفياً — نقل التخزين من Vercel Blob المحظور دون
   دفع ودون فقدان: بُذرت D1 من نسخة Space، وبيانات جهاز المالك
   تُصالح تلقائياً عند أول دخول (reconcileLocalState)، وإصدارات Blob
   القديمة باقية كما هي للاسترجاع عند رفع الحظر.
   البناء: scripts/deploy-cloudflare-d1.mjs (esbuild + تنفيذ واحد). */
import { drizzle } from "drizzle-orm/d1";
import { Actions } from "../server/actions.ts";
import * as schema from "../server/schema.ts";
import { MIGRATIONS } from "../server/migrations.ts";
import { handleFrontend } from "./worker.mjs";

/* بصمة SHA-256 لرمز بذر لمرة واحدة يُولَّد وقت النشر ويُحقن هنا؛
   بعد نجاح البذر يُختم في D1 فيموت المسار نهائياً. */
const SEED_TOKEN_HASH = "__KH_SEED_TOKEN_HASH__";

let migrated = null;
async function ensureSchema(db) {
  if (!migrated) {
    migrated = (async () => {
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS kh_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
      ).run();
      await db.prepare(
        "CREATE TABLE IF NOT EXISTS kh_blobs (key TEXT PRIMARY KEY, content_type TEXT NOT NULL, data TEXT NOT NULL)",
      ).run();
      const done = await db.prepare("SELECT name FROM kh_migrations").all();
      const applied = new Set((done.results || []).map((r) => String(r.name)));
      for (const m of MIGRATIONS) {
        if (applied.has(m.name)) continue;
        for (const stmt of m.sql.split("--> statement-breakpoint")) {
          const sql = stmt.trim();
          if (!sql) continue;
          try { await db.prepare(sql).run(); }
          catch (e) {
            if (!/already exists|duplicate column/i.test(String(e?.message || e))) throw e;
          }
        }
        await db.prepare("INSERT OR IGNORE INTO kh_migrations (name, applied_at) VALUES (?, ?)")
          .bind(m.name, new Date().toISOString()).run();
      }
    })().catch((e) => { migrated = null; throw e; });
  }
  return migrated;
}

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk)
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}
function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function inferenceComplete(env, prompt, opts) {
  const apiKey = env.AI_API_KEY || env.OPENAI_API_KEY || "";
  /* مساعد خميلة الجديد على النسخة المنشورة: Workers AI المجاني المربوط
     بالـWorker (binding AI) عند غياب مفتاح خارجي — لا محرك حتمي قديم. */
  if (!apiKey && env.AI?.run) {
    const isText = !!opts.schema?.safeParse?.("x")?.success;
    const jsonNote = isText ? "" :
      "\n\nأعد الإجابة JSON فقط دون أي نص خارجها، بالحقول: answer (نص)، confidence (عالية/متوسطة/منخفضة)، basis (نص)، needsClearer (true/false).";
    const messages = [
      ...(opts.system ? [{ role: "system", content: opts.system }] : []),
      { role: "user", content: prompt + jsonNote },
    ];
    let out;
    const img = (opts.images || [])[0];
    if (img) {
      out = await env.AI.run("@cf/meta/llama-3.2-11b-vision-instruct", {
        messages, image: [...base64ToBytes(img.dataBase64)], max_tokens: 2048,
      });
    } else {
      out = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        { messages, max_tokens: 2048 });
    }
    const text = String(out?.response ?? out?.result?.response ?? "").trim();
    if (!text) throw new Error("AI_EMPTY");
    if (isText) return text;
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("AI_BAD_JSON");
    return opts.schema.parse(JSON.parse(m[0]));
  }
  if (!apiKey) throw new Error("AI_NOT_CONFIGURED");
  const base = (env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const model = env.AI_MODEL || "gpt-4o-mini";
  const isText = !!opts.schema?.safeParse?.("x")?.success;
  const content = [{ type: "text", text: prompt }];
  for (const img of opts.images || []) {
    content.push({ type: "image_url", image_url: { url: `data:${img.mimeType};base64,${img.dataBase64}` } });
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
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || "";
  if (isText) return text;
  return opts.schema.parse(JSON.parse(text));
}

function makeCtx(env) {
  const db = drizzle(env.DB, { schema });
  return {
    db: () => db,
    blobs: {
      async put(key, bytes, opts) {
        await env.DB.prepare(
          "INSERT INTO kh_blobs (key, content_type, data) VALUES (?, ?, ?) "
          + "ON CONFLICT(key) DO UPDATE SET content_type = excluded.content_type, data = excluded.data",
        ).bind(key, opts?.contentType || "application/octet-stream",
          bytesToBase64(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))).run();
      },
      async getUrl(key) { return `/api/blob?key=${encodeURIComponent(key)}`; },
    },
    inference: { complete: (prompt, opts) => inferenceComplete(env, prompt, opts) },
    invalidateQueries() { /* العميل يعيد الجلب بعد كل عملية كما في الأصل */ },
  };
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, GET, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { "content-type": "application/json; charset=utf-8", ...CORS },
});

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* بذر لمرة واحدة: يستبدل محتوى D1 بنسخة Space المرسلة (صفوف + صور)
   داخل batch واحدة ذرية، ثم يختم kh_migrations فيموت المسار. يُستخدم
   مرة للتجربة الحية ببيانات اختبار ثم مرة بالبيانات الحقيقية. */
async function handleSeed(request, env) {
  const token = request.headers.get("x-kh-seed-token") || "";
  if (!SEED_TOKEN_HASH || SEED_TOKEN_HASH.startsWith("__")
      || (await sha256Hex(token)) !== SEED_TOKEN_HASH)
    return json({ error: "غير مصرّح" }, 403);
  await ensureSchema(env.DB);
  const sealed = await env.DB.prepare(
    "SELECT name FROM kh_migrations WHERE name = '__seed_final__'",
  ).first();
  if (sealed) return json({ error: "اكتمل البذر سابقاً وأُغلق المسار" }, 410);
  const body = await request.json().catch(() => null);
  const tables = body?.tables;
  if (!tables || typeof tables !== "object") return json({ error: "حمولة غير صالحة" }, 400);
  const ALLOWED = new Set([
    "settings", "branches", "users", "sessions", "customers", "measurement_history",
    "stores", "models", "inventory_items", "stock_movements", "invoices", "payments",
    "expenses", "staff", "staff_tx", "suppliers", "purchases", "supplier_payments",
    "closings", "store_settlements", "audit_log", "notification_reads",
    "store_advances", "wholesale_docs", "kh_blobs",
  ]);
  const stmts = [];
  for (const name of ALLOWED) stmts.push(env.DB.prepare(`DELETE FROM "${name}"`));
  let rows = 0;
  for (const [name, list] of Object.entries(tables)) {
    if (!ALLOWED.has(name) || !Array.isArray(list)) continue;
    for (const row of list) {
      const cols = Object.keys(row).filter((c) => /^[a-z_]+$/.test(c));
      if (!cols.length) continue;
      stmts.push(env.DB.prepare(
        `INSERT INTO "${name}" (${cols.map((c) => `"${c}"`).join(",")}) `
        + `VALUES (${cols.map(() => "?").join(",")})`,
      ).bind(...cols.map((c) => row[c] ?? null)));
      rows++;
    }
  }
  if (body.final) {
    stmts.push(env.DB.prepare(
      "INSERT OR IGNORE INTO kh_migrations (name, applied_at) VALUES ('__seed_final__', ?)",
    ).bind(new Date().toISOString()));
  }
  /* D1 batch ذرية: إما تصل النسخة كاملة أو لا يتغير شيء */
  await env.DB.batch(stmts);
  return json({ ok: true, rows, final: !!body.final });
}

/* مسارات سلة العامة (2026.12.30-3): كل متجر يربط سلة بنفسه من بوابته
   برمز دخوله وبموافقته هو — الرجوع بعد تصريح سلة يصل هنا، وإشعارات
   الطلبات الموقّعة تصل هنا فتُسجَّل فواتيرها في خانة متجرها تلقائياً.
   التوقيع الخاطئ يُرفض داخل الأكشن نفسه قبل أي تسجيل. */
function sallaPage(title, body, ok) {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  return new Response(
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${esc(title)} — خميلة KHAMILA</title></head>`
    + `<body style="font-family:system-ui,sans-serif;background:#06231B;color:#F7F3EA;`
    + `display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:20px;box-sizing:border-box">`
    + `<main style="max-width:480px;width:100%;background:#0B3327;border:1px solid #C9A45C55;border-radius:20px;padding:28px;text-align:center">`
    + `<div style="font-size:34px">${ok ? "✓" : "!"}</div>`
    + `<h1 style="font-size:22px;margin:10px 0">${esc(title)}</h1>`
    + `<p style="line-height:1.9;color:#D8E6DC">${esc(body)}</p>`
    + `<a href="/" style="display:inline-block;margin-top:14px;background:#C9A45C;color:#06231B;`
    + `font-weight:700;text-decoration:none;padding:12px 26px;border-radius:999px">العودة إلى خميلة</a>`
    + `</main></body></html>`,
    { status: ok ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

async function handleSalla(request, env) {
  const url = new URL(request.url);
  if (!env.DB) return json({ error: "قاعدة البيانات غير مربوطة بعد" }, 503);
  await ensureSchema(env.DB);
  const ctx = makeCtx(env);
  if (url.pathname === "/salla/callback") {
    const code = url.searchParams.get("code") || "";
    const state = url.searchParams.get("state") || "";
    const denied = url.searchParams.get("error") || "";
    if (denied || !code || !state)
      return sallaPage("لم يكتمل ربط سلة",
        "لم تصل موافقة سلة أو أُلغي التصريح. ارجعي إلى بوابة متجرك في خميلة واضغطي «ربط متجرك في سلة» من جديد.", false);
    try {
      const def = Actions.sallaOAuthCallback;
      const result = await def.handler(ctx, def.request.parse({ code, state }));
      const syncNote = result?.syncError
        ? " الربط تم، وأول مزامنة للطلبات ستكتمل من زر «مزامنة الآن» في بوابتك."
        : " طلباتك الجديدة في سلة ستُسجَّل فواتيرها في خميلة تلقائياً في خانة متجرك.";
      return sallaPage("تم ربط متجرك في سلة ✓",
        `ربطنا متجر «${result?.merchantName || result?.storeName || ""}» بخانة متجرك في خميلة بموافقتك.${syncNote}`, true);
    } catch (e) {
      return sallaPage("لم يكتمل ربط سلة",
        `${String(e?.message || "حدث خطأ غير متوقع")} — ارجعي إلى بوابة متجرك وحاولي الربط من جديد.`, false);
    }
  }
  if (url.pathname === "/salla/webhook") {
    if (request.method !== "POST") return json({ error: "طريقة غير مدعومة" }, 405);
    const rawBody = await request.text().catch(() => "");
    let payload = null;
    try { payload = JSON.parse(rawBody); } catch { /* يُرفض أسفل */ }
    if (!payload || typeof payload !== "object")
      return json({ error: "حمولة إشعار غير صالحة — رُفض الإشعار" }, 400);
    const signature = request.headers.get("x-salla-signature")
      || request.headers.get("x-salla-webhook-signature") || "";
    const authorization = request.headers.get("authorization") || "";
    try {
      const def = Actions.sallaWebhook;
      const result = await def.handler(ctx,
        def.request.parse({ payload, signature, rawBody, authorization }));
      return json({ ok: true, result: result ?? null });
    } catch (e) {
      /* توقيع خاطئ أو سر غير مضبوط: رفض صريح 401 ولا يُسجَّل شيء */
      return json({ error: String(e?.message || "رُفض الإشعار") }, 401);
    }
  }
  return json({ error: "مسار سلة غير معروف" }, 404);
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (!env.DB) return json({ error: "قاعدة البيانات غير مربوطة بعد" }, 503);
  try {
    if (url.pathname === "/api/__seed" && request.method === "POST")
      return await handleSeed(request, env);
    await ensureSchema(env.DB);
    if (url.pathname === "/api/blob") {
      const key = url.searchParams.get("key") || "";
      if (!key) return new Response(null, { status: 400, headers: CORS });
      const row = await env.DB.prepare(
        "SELECT content_type, data FROM kh_blobs WHERE key = ?",
      ).bind(key).first();
      if (!row) return new Response(null, { status: 404, headers: CORS });
      return new Response(base64ToBytes(String(row.data)), {
        headers: {
          "content-type": String(row.content_type || "application/octet-stream"),
          "cache-control": "private, max-age=86400",
          "x-content-type-options": "nosniff",
          ...CORS,
        },
      });
    }
    if (url.pathname !== "/api/action" || request.method !== "POST")
      return json({ error: "عملية غير معروفة" }, 404);
    const body = await request.json().catch(() => ({}));
    const def = Actions[String(body.action || "")];
    if (!def) return json({ error: "عملية غير معروفة" }, 404);
    const parsed = def.request.parse(body.args || {});
    const result = await def.handler(makeCtx(env), parsed);
    return json({ result: result ?? null });
  } catch (e) {
    const issues = e?.issues;
    const message = Array.isArray(issues) && issues.length
      ? "بيانات غير مكتملة أو غير صحيحة، راجع الحقول وحاول مرة أخرى"
      : String(e?.message || "حدث خطأ غير متوقع");
    return json({ error: message }, 400);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/salla/")) return handleSalla(request, env);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env);
    return handleFrontend(request);
  },
};
