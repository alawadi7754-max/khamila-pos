#!/usr/bin/env node
/* نشر خميلة بطلب Cloudflare واحد — طريقة الحزمة عبر jsDelivr.
   dist الحالي يُجمّع حزمة JSON واحدة (kvPairs + workerBundle) تُدفع ملفاً
   واحداً إلى GitHub، ثم تنفيذ Cloudflare واحد يجلبها من jsDelivr بعنوان
   commit ثابت، يتحقق من SHA-256 للحزمة والختم قبل أي كتابة، ثم KV bulk
   واحد + نشر Worker + تفعيل النطاق داخل نفس التنفيذ.
   (raw.githubusercontent رجع 403 من داخل التنفيذ سابقاً؛ jsDelivr بديل.)
   الاستخدام:
     node scripts/deploy-cloudflare-bundle.mjs --prepare
     node scripts/deploy-cloudflare-bundle.mjs --execute --url <jsdelivr-url> --sha256 <hex> */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const ACCOUNT_ID = "3d8eafb3e5078e470f8260b1e5a2c2d3";
const NS_ID = "582d7652612e4b47bfbb23287128553e";
const SCRIPT_NAME = "khamila";
const CHUNK = 100000;
const arg = (name) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : ""; };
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
const swStamped = readFileSync(join(ROOT, "dist/sw.js"), "utf8")
  .replace(/khamila-sw-version: .*/, `khamila-sw-version: ${stamp}`);
assets["/sw.js"] = Buffer.from(swStamped);

const manifest = {};
const kvPairs = [];
for (const [path, buf] of Object.entries(assets)) {
  const b64 = buf.toString("base64");
  const chunks = Math.ceil(b64.length / CHUNK);
  manifest[path] = chunks;
  for (let i = 0; i < chunks; i++) kvPairs.push({ key: `${stamp}:${path}#${i}`, value: b64.slice(i * CHUNK, (i + 1) * CHUNK) });
}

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

if (process.argv.includes("--prepare")) {
  const bundle = { stamp, version, kvPairs, workerBundle };
  const text = JSON.stringify(bundle);
  const pushDir = join(ROOT, "cloudflare/.bundle/push");
  mkdirSync(join(pushDir, "deploy"), { recursive: true });
  writeFileSync(join(pushDir, "deploy/khamila-bundle.json"), text);
  writeFileSync(join(ROOT, "cloudflare/.bundle/paths.bin"), "deploy/khamila-bundle.json\0");
  console.log(JSON.stringify({ stamp, version, assets: Object.keys(assets).length,
    kvPairs: kvPairs.length, bundleBytes: Buffer.byteLength(text), sha256: sha(Buffer.from(text)) }));
  process.exit(0);
}

if (process.argv.includes("--execute")) {
  const url = arg("--url");
  const expectedSha = arg("--sha256");
  if (!url || !expectedSha) { console.error("يلزم --url و --sha256"); process.exit(1); }
  const code = `async () => {
    const res = await fetch(${JSON.stringify(url)}, { headers: { "user-agent": "khamila-deploy/1.0" } });
    if (!res.ok) throw new Error("جلب الحزمة فشل HTTP " + res.status + " — لم يُكتب شيء");
    const bytes = new Uint8Array(await res.arrayBuffer());
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((x) => x.toString(16).padStart(2, "0")).join("");
    if (digest !== ${JSON.stringify(expectedSha)})
      throw new Error("بصمة الحزمة لا تطابق المتوقع — لم يُكتب شيء");
    const bundle = JSON.parse(new TextDecoder().decode(bytes));
    if (bundle.stamp !== ${JSON.stringify(stamp)} || bundle.version !== ${JSON.stringify(version)})
      throw new Error("ختم/إصدار الحزمة غير متوقع: " + bundle.stamp + " — لم يُكتب شيء");
    const bulk = await cloudflare.request({ method: "PUT",
      path: "/accounts/" + accountId + "/storage/kv/namespaces/${NS_ID}/bulk", body: bundle.kvPairs });
    if (!bulk.success || (bulk.result?.unsuccessful_keys || []).length)
      throw new Error("فشل KV bulk: " + JSON.stringify(bulk.result || bulk.errors || {}));
    const metadata = { main_module: "worker.js", compatibility_date: "2025-01-01",
      bindings: [{ type: "kv_namespace", name: "ASSETS_KV", namespace_id: "${NS_ID}" }] };
    const form = new FormData();
    form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
    form.append("worker.js", new Blob([bundle.workerBundle], { type: "application/javascript+module" }), "worker.js");
    const put = await cloudflare.request({ method: "PUT",
      path: "/accounts/" + accountId + "/workers/scripts/${SCRIPT_NAME}", body: form });
    if (!put.success) throw new Error("فشل نشر الـWorker: " + JSON.stringify(put.errors || {}));
    const sub = await cloudflare.request({ method: "POST",
      path: "/accounts/" + accountId + "/workers/scripts/${SCRIPT_NAME}/subdomain",
      body: { enabled: true } }).catch((e) => ({ error: String(e).slice(0, 200) }));
    return { stamp: bundle.stamp, version: bundle.version, kvPairs: bundle.kvPairs.length,
      successful: bulk.result?.successful_key_count ?? bundle.kvPairs.length,
      deployed: put.success, subdomain: sub.result ?? sub };
  }`;
  const argBytes = JSON.stringify({ code, account_id: ACCOUNT_ID }).length;
  console.log(`تنفيذ موصّل واحد، وسيط ${(argBytes / 1024).toFixed(1)}KB، الختم ${stamp}`);
  if (argBytes > 128 * 1024) throw new Error("كود التنفيذ تجاوز الحد الآمن — توقف قبل أي نشر");
  const out = execFileSync("/opt/hatch/bin/cloudflare",
    ["execute", "--arguments-json", JSON.stringify({ code, account_id: ACCOUNT_ID })],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  console.log(out);
  process.exit(0);
}

console.error("استخدم --prepare أو --execute --url <url> --sha256 <hex>");
process.exit(1);
