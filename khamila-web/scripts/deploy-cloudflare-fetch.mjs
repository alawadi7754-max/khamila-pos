#!/usr/bin/env node
/* نشر خميلة على Cloudflare بتنفيذ موصّل واحد فقط — طريقة الجلب.
   لازمة عندما تتغير أصول ثنائية كبيرة (فيديو الافتتاحية) فيتجاوز فرق
   deploy-cloudflare-diff.mjs حد وسيط CLI (~128KB): هنا التنفيذ الواحد
   يجلب ملفات dist الجديدة من رابط أساس عام (--base، مثل نسخة Vercel
   المنشورة من نفس dist)، يتحقق من SHA-256 لكل ملف قبل أي كتابة، ثم
   يكتب KV bulk واحداً بالختم الجديد وينشر الـWorker ويفعّل النطاق.
   الاستخدام:
     node scripts/deploy-cloudflare-fetch.mjs --base https://<host> --dry-run
     node scripts/deploy-cloudflare-fetch.mjs --base https://<host>   # نشر فعلي */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const ACCOUNT_ID = "3d8eafb3e5078e470f8260b1e5a2c2d3";
const NS_ID = "582d7652612e4b47bfbb23287128553e";
const SCRIPT_NAME = "khamila";
const CHUNK = 100000;
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : ""; };
const base = arg("--base").replace(/\/$/, "");
if (!base) { console.error("يلزم --base <رابط عام يقدّم نفس dist>"); process.exit(1); }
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
const assets = collect(join(ROOT, "dist"));
const jsPath = Object.keys(assets).find((p) => /^\/assets\/index-[^/]+\.js$/.test(p));
const stamp = `${version}-${sha(assets[jsPath]).slice(0, 8)}`;
const swPath = join(ROOT, "dist/sw.js");
const swStamped = readFileSync(swPath, "utf8").replace(/khamila-sw-version: .*/, `khamila-sw-version: ${stamp}`);
writeFileSync(swPath, swStamped);
assets["/sw.js"] = Buffer.from(swStamped);

const manifest = Object.fromEntries(Object.entries(assets).map(([p, b]) => [p, Math.ceil(b.toString("base64").length / CHUNK)]));
const hashes = Object.fromEntries(Object.entries(assets).map(([p, b]) => [p, sha(b)]));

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

const code = `async () => {
  const BASE = ${JSON.stringify(base)};
  const STAMP = ${JSON.stringify(stamp)};
  const VERSION = ${JSON.stringify(version)};
  const NS = ${JSON.stringify(NS_ID)};
  const MANIFEST = ${JSON.stringify(manifest)};
  const HASHES = ${JSON.stringify(hashes)};
  const WORKER = ${JSON.stringify(workerBundle)};
  const CHUNK = ${CHUNK};
  const bytesToB64 = (bytes) => { let bin = "";
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(bin); };
  const sha256 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((x) => x.toString(16).padStart(2, "0")).join("");
  const kvPairs = [];
  for (const path of Object.keys(MANIFEST)) {
    const res = await fetch(BASE + path, { headers: { "cache-control": "no-cache" } });
    if (!res.ok) throw new Error("جلب الأصل فشل " + path + " HTTP " + res.status + " — لم يُكتب شيء");
    const bytes = new Uint8Array(await res.arrayBuffer());
    if ((await sha256(bytes)) !== HASHES[path])
      throw new Error("بصمة الأصل المجلوب لا تطابق dist: " + path + " — لم يُكتب شيء");
    const b64 = bytesToB64(bytes);
    const chunks = [];
    for (let i = 0; i < b64.length; i += CHUNK) chunks.push(b64.slice(i, i + CHUNK));
    if (chunks.length !== MANIFEST[path]) throw new Error("عدد أجزاء غير متوقع: " + path);
    chunks.forEach((value, i) => kvPairs.push({ key: STAMP + ":" + path + "#" + i, value }));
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
  return { stamp: STAMP, version: VERSION, kvPairs: kvPairs.length,
    successful: bulk.result?.successful_key_count ?? kvPairs.length,
    deployed: put.success, subdomain: sub.result ?? sub };
}`;

console.log(`الإصدار ${version}، الختم ${stamp}، الأصول ${Object.keys(assets).length}، الأساس ${base}`);
console.log(`وسيط التنفيذ: ${(JSON.stringify({ code, account_id: ACCOUNT_ID }).length / 1024).toFixed(1)}KB`);
if (JSON.stringify({ code, account_id: ACCOUNT_ID }).length > 128 * 1024) throw new Error("كود التنفيذ تجاوز الحد الآمن — توقف قبل أي نشر");
if (process.argv.includes("--dry-run")) { console.log("dry-run: لم يُنشر شيء."); process.exit(0); }
console.log("نشر فعلي: تنفيذ موصّل واحد فقط (جلب + تحقق بصمات + KV bulk + Worker + نطاق)…");
const out = execFileSync("/opt/hatch/bin/cloudflare",
  ["execute", "--arguments-json", JSON.stringify({ code, account_id: ACCOUNT_ID })],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
console.log(out);
