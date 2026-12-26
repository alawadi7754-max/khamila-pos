#!/usr/bin/env node
/* نشر خميلة على Cloudflare Workers بأمر واحد:
     node scripts/deploy-cloudflare.mjs
   يبني الواجهة، يختم إصدار عامل الخدمة (فيكتشف التطبيق المثبّت التحديث
   تلقائياً خلال ثوانٍ)، ثم يرفع Worker واحداً يضم الأصول ويمرّر /api
   لخادم البيانات الحالي — بلا حد نشر يومي وبلا أي دفع.
   يتطلب ربط Cloudflare بصلاحية Workers Scripts Write. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = new URL("..", import.meta.url).pathname;
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "3d8eafb3e5078e470f8260b1e5a2c2d3";
const SCRIPT_NAME = process.env.KHAMILA_WORKER_NAME || "khamila";
const dryRun = process.argv.includes("--dry-run");

const appTsx = readFileSync(join(ROOT, "src/App.tsx"), "utf8");
const version = appTsx.match(/APP_VERSION = "([^"]+)"/)?.[1] || "dev";
const stamp = `${version}-${createHash("sha256").update(String(Date.now())).digest("hex").slice(0, 8)}`;

if (!process.argv.includes("--skip-build")) {
  execFileSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit" });
}

/* ختم إصدار عامل الخدمة داخل dist حتى يتغير ملفه مع كل نشر */
const swPath = join(ROOT, "dist/sw.js");
writeFileSync(swPath, readFileSync(swPath, "utf8").replace(/khamila-sw-version: .*/, `khamila-sw-version: ${stamp}`));

const MIME = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", webmanifest: "application/manifest+json", png: "image/png", jpg: "image/jpeg", webp: "image/webp", mp4: "video/mp4", m4a: "audio/mp4", svg: "image/svg+xml", ico: "image/x-icon", woff2: "font/woff2" };
const assets = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else assets["/" + relative(join(ROOT, "dist"), p)] = readFileSync(p).toString("base64");
  }
})(join(ROOT, "dist"));

const workerSrc = readFileSync(join(ROOT, "cloudflare/worker.mjs"), "utf8")
  .replace("__KHAMILA_VERSION__", version)
  .replace("env.ASSETS.fetch(request)", "serveAsset(url.pathname, request)")
  .replace("env.ASSETS.fetch(new URL(\"/\", url))", "serveAsset(\"/\", request)");

const bundle = `const ASSETS = ${JSON.stringify(assets)};
const MIME = ${JSON.stringify(MIME)};
function serveAsset(path, request) {
  if (path === "/") path = "/index.html";
  const b64 = ASSETS[path];
  if (!b64) return new Response("not found", { status: 404 });
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ext = path.split(".").pop();
  const headers = { "content-type": MIME[ext] || "application/octet-stream" };
  const range = request?.headers?.get?.("range");
  if (range && (ext === "mp4" || ext === "m4a")) {
    const m = /bytes=(\\d+)-(\\d*)/.exec(range);
    if (m) {
      const start = Number(m[1]);
      const end = m[2] ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1;
      return new Response(bytes.subarray(start, end + 1), { status: 206, headers: { ...headers, "content-range": \`bytes \${start}-\${end}/\${bytes.length}\`, "accept-ranges": "bytes" } });
    }
  }
  return new Response(bytes, { status: 200, headers: { ...headers, "accept-ranges": "bytes" } });
}
${workerSrc}`;

const gz = gzipSync(bundle).length;
console.log(`الإصدار ${stamp} — ${Object.keys(assets).length} ملفاً، حجم Worker مضغوطاً ${(gz / 1048576).toFixed(2)}MB (حد المجاني 3MB)`);
if (gz > 3 * 1024 * 1024) { console.error("تجاوز حد حجم Worker المجاني"); process.exit(1); }
writeFileSync(join(ROOT, "cloudflare/worker.bundle.mjs"), bundle);
if (dryRun) { console.log("dry-run: كُتب cloudflare/worker.bundle.mjs ولم يُنشر شيء"); process.exit(0); }

/* الحزمة ~4MB لا تمر كوسيط سطر أوامر (E2BIG): تُرفع مؤقتاً برابط معتمد
   ويجلبها كود النشر، أو تُمرَّر مباشرة إن صغرت عن حد الوسيط. */
const bundleUrl = process.env.KHAMILA_BUNDLE_URL || "";
const code = `async () => {
  const bundle = ${bundleUrl ? `await (await fetch(${JSON.stringify(bundleUrl)})).text()` : JSON.stringify(bundle)};
  const metadata = { main_module: "worker.js", compatibility_date: "2025-01-01" };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([bundle], { type: "application/javascript+module" }), "worker.js");
  const put = await cloudflare.request({ method: "PUT", path: "/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}", body: form });
  const sub = await cloudflare.request({ method: "POST", path: "/accounts/${ACCOUNT_ID}/workers/scripts/${SCRIPT_NAME}/subdomain", body: { enabled: true } }).catch((e) => ({ error: String(e).slice(0, 300) }));
  const acct = await cloudflare.request({ method: "GET", path: "/accounts/${ACCOUNT_ID}/workers/subdomain" }).catch((e) => ({ error: String(e).slice(0, 300) }));
  return { deployed: put.success, subdomainEnabled: sub.result ?? sub, accountSubdomain: acct.result ?? acct };
}`;
const out = execFileSync("/opt/hatch/bin/cloudflare", ["execute", "--arguments-json", JSON.stringify({ code })], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
console.log(out);
