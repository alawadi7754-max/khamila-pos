#!/usr/bin/env node
/* نشر خميلة على Cloudflare بطلب موصّل واحد فقط — طريقة الفرق المضغوط المعتمدة.
   يقرأ التنفيذ الواحد الأصول الحالية من KV، يطبّق فرق نسخ/إدراج مضغوطاً على
   الملفات المتغيرة فقط مع تحقق SHA-256 قبل أي كتابة، ثم يكتب KV bulk واحداً
   بإصدار جديد وينشر الـWorker ويفعّل النطاق — كل ذلك داخل نفس التنفيذ.
   ممنوع النشر لكل ملف (سبّب أكثر من 100 بطاقة موافقة سابقاً).
   الاستخدام:
     node scripts/deploy-cloudflare-diff.mjs --old-dist /tmp/kh-old-dist \
       --old-stamp 2026.12.24-3-69d371ea --dry-run   # قياس الفرق فقط
     node scripts/deploy-cloudflare-diff.mjs --old-dist /tmp/kh-old-dist \
       --old-stamp 2026.12.24-3-69d371ea --mock      # محاكاة محلية كاملة
     node scripts/deploy-cloudflare-diff.mjs --old-dist /tmp/kh-old-dist \
       --old-stamp 2026.12.24-3-69d371ea             # نشر فعلي: تنفيذ واحد */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = new URL("..", import.meta.url).pathname;
const ACCOUNT_ID = "3d8eafb3e5078e470f8260b1e5a2c2d3";
const NS_ID = "582d7652612e4b47bfbb23287128553e";
const SCRIPT_NAME = "khamila";
const CHUNK = 100000;

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : "";
};
const oldDist = arg("--old-dist");
const oldStamp = arg("--old-stamp");
if (!oldDist || !oldStamp) {
  console.error("يلزم --old-dist و --old-stamp (نسخة dist المنشورة حالياً وختمها في KV)");
  process.exit(1);
}

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const version = readFileSync(join(ROOT, "src/App.tsx"), "utf8").match(/APP_VERSION = "([^"]+)"/)?.[1] || "dev";

function collect(dir) {
  const out = {};
  (function walk(d) {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out["/" + relative(dir, p)] = readFileSync(p);
    }
  })(dir);
  return out;
}

const oldAssets = collect(oldDist);
const newAssets = collect(join(ROOT, "dist"));
const newJsPath = Object.keys(newAssets).find((p) => /^\/assets\/index-[^/]+\.js$/.test(p));
const stamp = `${version}-${sha(newAssets[newJsPath]).slice(0, 8)}`;

// ختم sw.js بالإصدار الجديد حتى يكتشف التطبيق المثبّت التحديث فوراً
const swPath = join(ROOT, "dist/sw.js");
const swStamped = readFileSync(swPath, "utf8").replace(/khamila-sw-version: .*/, `khamila-sw-version: ${stamp}`);
writeFileSync(swPath, swStamped);
newAssets["/sw.js"] = Buffer.from(swStamped);

/* فرق نسخ/إدراج: فهرس هاش متدحرج لنوافذ 24 بايت في القديم، ومطابقة جشعة
   لأطول مقطع مشترك — الفرق الناتج صغير لأن أغلب الحزمة لم يتغير. */
function diffOps(oldBuf, newBuf) {
  const W = 10, MIN = 10;
  if (!oldBuf?.length) return [[1, newBuf.toString("base64")]];
  let pow = 1; for (let k = 0; k < W - 1; k++) pow = Math.imul(pow, 31);
  const index = new Map();
  let h = 0;
  for (let i = 0; i < oldBuf.length; i++) {
    h = (Math.imul(h, 31) + oldBuf[i]) >>> 0;
    if (i >= W - 1) {
      const key = h;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(i - W + 1);
      h = (h - Math.imul(oldBuf[i - W + 1], pow)) >>> 0;
    }
  }
  const ops = [];
  let insertStart = 0, i = 0;
  h = 0;
  const hashAt = (buf, pos) => {
    let x = 0;
    for (let j = 0; j < W; j++) x = (Math.imul(x, 31) + buf[pos + j]) >>> 0;
    return x;
  };
  while (i + W <= newBuf.length) {
    const cands = index.get(hashAt(newBuf, i));
    let bestPos = -1, bestLen = 0;
    if (cands) {
      // أقرب مرشح لموضعنا الحالي أولاً (المحاذاة شبه ثابتة بين البناءين)
      let lo = 0, hi = cands.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cands[mid] < i) lo = mid + 1; else hi = mid; }
      const sorted = cands.slice(Math.max(0, lo - 3), lo + 3);
      for (const pos of sorted) {
        let len = 0;
        while (pos + len < oldBuf.length && i + len < newBuf.length && oldBuf[pos + len] === newBuf[i + len]) len++;
        if (len > bestLen) { bestLen = len; bestPos = pos; }
      }
    }
    if (bestLen >= MIN) {
      if (i > insertStart) ops.push([1, newBuf.subarray(insertStart, i).toString("base64")]);
      ops.push([0, bestPos, bestLen]);
      i += bestLen;
      insertStart = i;
    } else i++;
  }
  if (insertStart < newBuf.length) ops.push([1, newBuf.subarray(insertStart).toString("base64")]);
  return ops;
}
function applyOps(oldBuf, ops) {
  const parts = ops.map((op) => op[0] === 0 ? oldBuf.subarray(op[1], op[1] + op[2]) : Buffer.from(op[1], "base64"));
  return Buffer.concat(parts);
}

const oldJsPath = Object.keys(oldAssets).find((p) => /^\/assets\/index-[^/]+\.js$/.test(p));
const oldCssPath = Object.keys(oldAssets).find((p) => /^\/assets\/index-[^/]+\.css$/.test(p));
const files = {};
for (const [path, buf] of Object.entries(newAssets)) {
  let from = oldAssets[path] ? path : null;
  if (!from && /^\/assets\/index-[^/]+\.js$/.test(path)) from = oldJsPath;
  if (!from && /^\/assets\/index-[^/]+\.css$/.test(path)) from = oldCssPath;
  if (from && oldAssets[from].equals(buf) && from === path) continue; // لم يتغير: يُنسخ من KV كما هو
  const ops = diffOps(from ? oldAssets[from] : Buffer.alloc(0), buf);
  if (!applyOps(from ? oldAssets[from] : Buffer.alloc(0), ops).equals(buf))
    throw new Error(`فرق غير سليم للملف ${path} — توقف قبل أي نشر`);
  files[path] = { from, ops, oldSha: from ? sha(oldAssets[from]) : "", newSha: sha(buf) };
}
const removed = Object.keys(oldAssets).filter((p) => !newAssets[p] && p !== oldJsPath && p !== oldCssPath);
if (removed.length) console.log("ملفات زالت من البناء (لن تُنسخ للإصدار الجديد):", removed);

const manifestOf = (assets) => Object.fromEntries(
  Object.entries(assets).map(([p, b]) => [p, Math.ceil(b.toString("base64").length / CHUNK)]));
const manifest = manifestOf(newAssets);
const oldManifest = manifestOf(oldAssets);

const workerSrc = readFileSync(join(ROOT, "cloudflare/worker.mjs"), "utf8")
  .replace("__KHAMILA_VERSION__", version)
  .replace("env.ASSETS.fetch(request)", "serveAsset(url.pathname, env, request)")
  .replace('env.ASSETS.fetch(new URL("/", url))', 'serveAsset("/", env, request)');
const workerBundle = `const STAMP = ${JSON.stringify(stamp)};
const MANIFEST = ${JSON.stringify(manifest)};
const MIME = {html:"text/html; charset=utf-8",js:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8",json:"application/json",webmanifest:"application/manifest+json",png:"image/png",jpg:"image/jpeg",webp:"image/webp",mp4:"video/mp4",m4a:"audio/mp4",svg:"image/svg+xml",ico:"image/x-icon",woff2:"font/woff2"};
async function serveAsset(path, env, request) {
  if (path === "/") path = "/index.html";
  const chunks = MANIFEST[path];
  if (!chunks) return new Response("not found", {status:404});
  const parts = await Promise.all(Array.from({length:chunks}, (_,i)=>env.ASSETS_KV.get(STAMP+":"+path+"#"+i)));
  if (parts.some(p=>p===null)) return new Response("asset missing", {status:502});
  const bin = atob(parts.join(""));
  const bytes = new Uint8Array(bin.length);
  for (let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
  const ext = path.split(".").pop();
  const headers = {"content-type": MIME[ext]||"application/octet-stream", "accept-ranges":"bytes", "cache-control": (path==="/index.html"||path==="/sw.js"||path==="/manifest.webmanifest") ? "no-cache" : "public, max-age=31536000, immutable"};
  const range = request?.headers?.get?.("range");
  if (range && (ext==="mp4"||ext==="m4a")) {
    const m = /bytes=(\\d+)-(\\d*)/.exec(range);
    if (m) { const s=Number(m[1]); const e=m[2]?Math.min(Number(m[2]),bytes.length-1):bytes.length-1;
      return new Response(bytes.subarray(s,e+1),{status:206,headers:{...headers,"content-range":"bytes "+s+"-"+e+"/"+bytes.length}}); }
  }
  return new Response(bytes,{status:200,headers});
}
${workerSrc}`;

const payloadB64 = gzipSync(Buffer.from(JSON.stringify(
  { files, worker: workerBundle, manifest, oldManifest })), { level: 9 }).toString("base64");

const code = `async () => {
  const OLD_STAMP = ${JSON.stringify(oldStamp)};
  const NEW_STAMP = ${JSON.stringify(stamp)};
  const VERSION = ${JSON.stringify(version)};
  const NS = ${JSON.stringify(NS_ID)};
  const PAYLOAD_B64 = ${JSON.stringify(payloadB64)};
  const CHUNK = ${CHUNK};
  const b64ToBytes = (b64) => { const bin = atob(b64); const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return b; };
  const bytesToB64 = (bytes) => { let bin = "";
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(bin); };
  const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  const gz = b64ToBytes(PAYLOAD_B64);
  const payload = JSON.parse(await new Response(
    new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
  const OLD_MANIFEST = payload.oldManifest;
  const MANIFEST = payload.manifest;
  const WORKER = payload.worker;
  const oldKeys = [];
  for (const [path, chunks] of Object.entries(OLD_MANIFEST))
    for (let i = 0; i < chunks; i++) oldKeys.push(OLD_STAMP + ":" + path + "#" + i);
  const res = await cloudflare.request({ method: "POST",
    path: "/accounts/" + accountId + "/storage/kv/namespaces/" + NS + "/bulk/get",
    body: { keys: oldKeys, type: "text" } });
  const values = res?.result?.values ?? res?.result ?? res?.values ?? {};
  const getVal = (k) => { const v = values[k];
    return typeof v === "string" ? v : (v && typeof v.value === "string" ? v.value : null); };
  const oldB64 = {};
  for (const [path, chunks] of Object.entries(OLD_MANIFEST)) {
    const parts = [];
    for (let i = 0; i < chunks; i++) {
      const v = getVal(OLD_STAMP + ":" + path + "#" + i);
      if (v === null) throw new Error("أصل حالي مفقود من KV: " + path + "#" + i + " — لم يُكتب شيء");
      parts.push(v);
    }
    oldB64[path] = parts;
  }
  const newB64 = {};
  for (const [path, f] of Object.entries(payload.files)) {
    const oldBytes = f.from ? b64ToBytes(oldB64[f.from].join("")) : new Uint8Array(0);
    if (f.from && (await sha256(oldBytes)) !== f.oldSha)
      throw new Error("بصمة الأصل الحالي لا تطابق المتوقع: " + f.from + " — لم يُكتب شيء");
    const parts = f.ops.map((op) => op[0] === 0 ? oldBytes.subarray(op[1], op[1] + op[2]) : b64ToBytes(op[1]));
    const total = parts.reduce((a, p) => a + p.length, 0);
    const bytes = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { bytes.set(p, off); off += p.length; }
    if ((await sha256(bytes)) !== f.newSha)
      throw new Error("بصمة الملف الجديد لا تطابق المتوقع: " + path + " — لم يُكتب شيء");
    const b64 = bytesToB64(bytes);
    newB64[path] = [];
    for (let i = 0; i < b64.length; i += CHUNK) newB64[path].push(b64.slice(i, i + CHUNK));
    if (newB64[path].length !== MANIFEST[path])
      throw new Error("عدد أجزاء غير متوقع: " + path + " — لم يُكتب شيء");
  }
  const kvPairs = [];
  for (const path of Object.keys(MANIFEST)) {
    const chunks = newB64[path] || oldB64[path];
    if (!chunks) throw new Error("لا مصدر للأصل: " + path + " — لم يُكتب شيء");
    chunks.forEach((value, i) => kvPairs.push({ key: NEW_STAMP + ":" + path + "#" + i, value }));
  }
  const bulk = await cloudflare.request({ method: "PUT",
    path: "/accounts/" + accountId + "/storage/kv/namespaces/" + NS + "/bulk", body: kvPairs });
  if (!bulk.success || (bulk.result?.unsuccessful_keys || []).length)
    throw new Error("فشل KV bulk: " + JSON.stringify(bulk.result || bulk.errors || {}));
  const metadata = { main_module: "worker.js", compatibility_date: "2025-01-01",
    bindings: [{ type: "kv_namespace", name: "ASSETS_KV", namespace_id: NS }] };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([WORKER], { type: "application/javascript+module" }), "worker.js");
  const put = await cloudflare.request({ method: "PUT",
    path: "/accounts/" + accountId + "/workers/scripts/" + ${JSON.stringify(SCRIPT_NAME)}, body: form });
  if (!put.success) throw new Error("فشل نشر الـWorker: " + JSON.stringify(put.errors || {}));
  const sub = await cloudflare.request({ method: "POST",
    path: "/accounts/" + accountId + "/workers/scripts/" + ${JSON.stringify(SCRIPT_NAME)} + "/subdomain",
    body: { enabled: true } }).catch((e) => ({ error: String(e).slice(0, 200) }));
  return { stamp: NEW_STAMP, version: VERSION, kvPairs: kvPairs.length,
    successful: bulk.result?.successful_key_count ?? kvPairs.length,
    deployed: put.success, subdomain: sub.result ?? sub };
}`;

console.log(`الإصدار ${version}، الختم الجديد ${stamp}، القديم ${oldStamp}`);
console.log("ملفات متغيرة:", Object.keys(files).join("، ") || "لا شيء");
console.log(`حمولة الفرق المضغوطة: ${(payloadB64.length / 1024).toFixed(1)}KB، وسيط التنفيذ: ${(JSON.stringify({ code, account_id: ACCOUNT_ID }).length / 1024).toFixed(1)}KB`);
if (JSON.stringify({ code, account_id: ACCOUNT_ID }).length > 128 * 1024) throw new Error("كود التنفيذ تجاوز الحد الآمن — توقف قبل أي نشر");

if (process.argv.includes("--dry-run")) {
  console.log("dry-run: لم يُنشر شيء. النشر الفعلي = تنفيذ موصّل واحد فقط.");
  process.exit(0);
}

if (process.argv.includes("--mock")) {
  const kv = new Map();
  for (const [path, buf] of Object.entries(oldAssets)) {
    const b64 = buf.toString("base64");
    for (let i = 0, j = 0; i < b64.length; i += CHUNK, j++)
      kv.set(`${oldStamp}:${path}#${j}`, b64.slice(i, i + CHUNK));
  }
  let workerDeployed = "";
  const cloudflare = {
    async request({ method, path, body }) {
      if (path.endsWith("/bulk/get")) {
        const values = {};
        for (const k of body.keys) values[k] = kv.get(k) ?? null;
        return { success: true, result: { values } };
      }
      if (path.endsWith("/bulk") && method === "PUT") {
        for (const { key, value } of body) kv.set(key, value);
        return { success: true, result: { successful_key_count: body.length, unsuccessful_keys: [] } };
      }
      if (path.includes("/workers/scripts/") && method === "PUT") {
        workerDeployed = await body.get("worker.js").text();
        return { success: true, result: {} };
      }
      if (path.endsWith("/subdomain")) return { success: true, result: { enabled: true } };
      throw new Error("طلب غير متوقع في المحاكاة: " + method + " " + path);
    },
  };
  const run = new Function("cloudflare", "accountId", `return (${code})()`);
  const result = await run(cloudflare, ACCOUNT_ID);
  // تحقق: كل أصل جديد في KV المحاكاة يطابق dist بايتاً ببايت
  for (const [path, buf] of Object.entries(newAssets)) {
    const chunks = manifest[path];
    const joined = Array.from({ length: chunks }, (_, i) => kv.get(`${stamp}:${path}#${i}`)).join("");
    if (!Buffer.from(joined, "base64").equals(buf)) throw new Error("محاكاة: أصل غير مطابق " + path);
  }
  if (!workerDeployed.includes(stamp) || !workerDeployed.includes(version))
    throw new Error("محاكاة: الـWorker بلا ختم/إصدار جديد");
  console.log("محاكاة ناجحة:", JSON.stringify(result));
  console.log("كل الأصول مطابقة، والـWorker مختوم — جاهز للنشر بتنفيذ واحد.");
  process.exit(0);
}

console.log("نشر فعلي: تنفيذ موصّل واحد فقط (قراءة KV + فرق + bulk + Worker + نطاق)…");
const out = execFileSync("/opt/hatch/bin/cloudflare",
  ["execute", "--arguments-json", JSON.stringify({ code, account_id: ACCOUNT_ID })],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
console.log(out);
