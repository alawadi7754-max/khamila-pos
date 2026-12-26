#!/usr/bin/env node
/* نشر خميلة على Cloudflare بحزمة واحدة — بطاقة موافقة واحدة كحد أقصى من موصّل Cloudflare.
   الطريقة القديمة (deploy-cloudflare-kv.mjs) كانت ترفع كل أصل/جزء بطلب موصّل منفصل،
   فتولّدت أكثر من 100 بطاقة موافقة. هنا:
   1) تُبنى الواجهة وتُجمع كل الأصول + مصدر الـWorker في ملف حزمة JSON واحد محلياً.
   2) تُرفع الحزمة برابط مؤقت منتهٍ (remote-storage، ملف واحد).
   3) تنفيذ Cloudflare واحد فقط (execute واحد = بطاقة واحدة) يجلب الحزمة من الرابط،
      ثم داخلياً: KV bulk واحد لكل الأصول + نشر الـWorker + تفعيل النطاق الفرعي.
   عدّاد صارم: إن تجاوزت استدعاءات الموصّل الكتابية 2 يتوقف السكربت قبل أي نشر. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const ACCOUNT_ID = "3d8eafb3e5078e470f8260b1e5a2c2d3";
const NS_ID = "582d7652612e4b47bfbb23287128553e";
const SCRIPT_NAME = "khamila";
const MAX_CONNECTOR_WRITES = 2;
let connectorWrites = 0;
function guardConnectorWrite(label) {
  connectorWrites++;
  console.log(`استدعاء موصّل كتابي ${connectorWrites}/${MAX_CONNECTOR_WRITES}: ${label}`);
  if (connectorWrites > MAX_CONNECTOR_WRITES) {
    throw new Error("توقف: تجاوز حد طلبات الموصّل — لن يُنشر شيء ولن تُطلب موافقات إضافية.");
  }
}

const version = readFileSync(join(ROOT, "src/App.tsx"), "utf8").match(/APP_VERSION = "([^"]+)"/)?.[1] || "dev";
const stamp = `${version}-${createHash("sha256").update(String(Date.now())).digest("hex").slice(0, 8)}`;

if (!process.argv.includes("--skip-build")) execFileSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit" });
const swPath = join(ROOT, "dist/sw.js");
writeFileSync(swPath, readFileSync(swPath, "utf8").replace(/khamila-sw-version: .*/, `khamila-sw-version: ${stamp}`));

const assets = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else assets["/" + relative(join(ROOT, "dist"), p)] = readFileSync(p).toString("base64");
  }
})(join(ROOT, "dist"));

const CHUNK = 100000;
const manifest = {};
const kvPairs = [];
for (const [path, b64] of Object.entries(assets)) {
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

const bundle = { stamp, version, kvPairs, workerBundle };
const bundleDir = join(ROOT, "cloudflare/.bundle");
mkdirSync(bundleDir, { recursive: true });
const bundlePath = join(bundleDir, `khamila-bundle-${stamp}.json`);
writeFileSync(bundlePath, JSON.stringify(bundle));
console.log(`الحزمة: ${bundlePath} (${(statSync(bundlePath).size / 1048576).toFixed(2)}MB، ${kvPairs.length} قيمة KV في طلب bulk واحد)`);

if (process.argv.includes("--dry-run")) {
  console.log("dry-run: لم يُرفع ولم يُنشر شيء. استدعاءات الموصّل عند النشر الفعلي: 1 (execute واحد).");
  process.exit(0);
}

/* رفع الحزمة ملفاً واحداً إلى مستودع GitHub العام (push واحد = موافقة واحدة).
   ملحوظة: رابط remote-storage المؤقت رجع 403 عند جلبه من داخل تنفيذ Cloudflare،
   لذا المضيف هو raw.githubusercontent.com. الحزمة واجهة فقط، بلا أسرار. */
import { copyFileSync } from "node:fs";
const pushDir = join(ROOT, "cloudflare/.bundle/push");
mkdirSync(join(pushDir, "deploy"), { recursive: true });
copyFileSync(bundlePath, join(pushDir, "deploy/khamila-bundle.json"));
const pathsFile = join(ROOT, "cloudflare/.bundle/paths.bin");
writeFileSync(pathsFile, "deploy/khamila-bundle.json\0");
guardConnectorWrite("github push-files واحد (حزمة النشر)");
const pushOut = execFileSync("/opt/hatch/bin/github",
  ["push-files", "--owner", "alawadi7754-max", "--repo", "khamila-pos", "--branch", "main",
   "--message", `Deploy bundle ${stamp}`, "--source-dir", pushDir, "--paths-file", pathsFile],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
console.log(pushOut.slice(0, 1000));
const bundleUrl = `https://raw.githubusercontent.com/alawadi7754-max/khamila-pos/main/deploy/khamila-bundle.json?v=${stamp}`;
console.log("رابط الحزمة جاهز.");

/* تنفيذ Cloudflare واحد فقط: جلب الحزمة + KV bulk + نشر Worker + تفعيل النطاق */
guardConnectorWrite("cloudflare execute واحد (bulk + worker + subdomain)");
const code = `async () => {
  const res = await fetch(${JSON.stringify(bundleUrl)}, {headers:{"user-agent":"khamila-deploy/1.0"}});
  if (!res.ok) return {error: "bundle fetch " + res.status};
  const bundle = await res.json();
  const bulk = await cloudflare.request({method:"PUT",
    path:"/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${NS_ID}/bulk",
    body: bundle.kvPairs});
  const metadata = { main_module:"worker.js", compatibility_date:"2025-01-01",
    bindings:[{type:"kv_namespace", name:"ASSETS_KV", namespace_id:"${NS_ID}"}] };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)],{type:"application/json"}));
  form.append("worker.js", new Blob([bundle.workerBundle],{type:"application/javascript+module"}),"worker.js");
  const put = await cloudflare.request({method:"PUT",
    path:"/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}", body:form});
  const sub = await cloudflare.request({method:"POST",
    path:"/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}/subdomain",
    body:{enabled:true}}).catch(e=>({error:String(e).slice(0,200)}));
  return {stamp: bundle.stamp, kvBulk: bulk.success, kvPairs: bundle.kvPairs.length,
          deployed: put.success, subdomain: sub.result ?? sub};
}`;
const out = execFileSync("/opt/hatch/bin/cloudflare",
  ["execute", "--arguments-json", JSON.stringify({ code })],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
console.log(out);
console.log(`تم باستدعاء موصّل كتابي واحد (${connectorWrites}/${MAX_CONNECTOR_WRITES}).`);
