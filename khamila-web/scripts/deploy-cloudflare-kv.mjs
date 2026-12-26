#!/usr/bin/env node
/* نشر خميلة على Cloudflare Workers + KV (مجاني):
   الأصول في KV بمفاتيح ممهورة بالإصدار، وWorker صغير يقدّمها ويمرّر
   /api/* لخادم Vercel الحالي فتبقى البيانات كما هي. كل نشر يختم sw.js
   بإصدار جديد فيتحدث التطبيق المثبّت تلقائياً خلال ثوانٍ. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const ACCOUNT_ID = "3d8eafb3e5078e470f8260b1e5a2c2d3";
const NS_ID = "582d7652612e4b47bfbb23287128553e";
const SCRIPT_NAME = "khamila";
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

function cf(code) {
  const out = execFileSync("/opt/hatch/bin/cloudflare", ["execute", "--arguments-json", JSON.stringify({ code })], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const parsed = JSON.parse(out);
  if (parsed.isError) throw new Error(parsed.content?.[0]?.text || out);
  return parsed.content?.[0]?.text;
}

const CHUNK = 100000;
const manifest = {};
for (const [path, b64] of Object.entries(assets)) {
  const chunks = Math.ceil(b64.length / CHUNK);
  manifest[path] = chunks;
  for (let i = 0; i < chunks; i++) {
    const key = `${stamp}:${path}#${i}`;
    const val = b64.slice(i * CHUNK, (i + 1) * CHUNK);
    cf(`async () => { const r = await cloudflare.request({method:'PUT', path:'/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${NS_ID}/values/${encodeURIComponent(key)}', body:${JSON.stringify(val)}, contentType:'text/plain'}); return r.success; }`);
  }
  console.log("KV", path, chunks);
}

const workerSrc = readFileSync(join(ROOT, "cloudflare/worker.mjs"), "utf8")
  .replace("__KHAMILA_VERSION__", version)
  .replace("env.ASSETS.fetch(request)", "serveAsset(url.pathname, env, request)")
  .replace('env.ASSETS.fetch(new URL("/", url))', 'serveAsset("/", env, request)');
const bundle = `const STAMP = ${JSON.stringify(stamp)};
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
  const headers = {"content-type": MIME[ext]||"application/octet-stream", "accept-ranges":"bytes"};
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
  const bundle = ${JSON.stringify(bundle)};
  const metadata = { main_module:"worker.js", compatibility_date:"2025-01-01", bindings:[{type:"kv_namespace", name:"ASSETS_KV", namespace_id:"${NS_ID}"}] };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)],{type:"application/json"}));
  form.append("worker.js", new Blob([bundle],{type:"application/javascript+module"}),"worker.js");
  const put = await cloudflare.request({method:"PUT", path:"/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}", body:form});
  const sub = await cloudflare.request({method:"POST", path:"/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}/subdomain", body:{enabled:true}}).catch(e=>({error:String(e).slice(0,300)}));
  const acct = await cloudflare.request({method:"GET", path:"/accounts/${ACCOUNT_ID}/workers/subdomain"}).catch(e=>({error:String(e).slice(0,300)}));
  return {deployed:put.success, subdomainEnabled:sub.result??sub, accountSubdomain:acct.result??acct};
}`;
console.log("الإصدار", stamp);
console.log(cf(code));
