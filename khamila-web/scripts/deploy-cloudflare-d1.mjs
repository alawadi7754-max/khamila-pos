#!/usr/bin/env node
/* نشر خميلة على Cloudflare D1 بتنفيذ موصّل واحد:
   - يبني حزمة Worker (واجهة + أكشنز على D1) بـ esbuild مع مدقق خفيف.
   - يحقن بصمة رمز بذر لمرة واحدة (الرمز نفسه في /tmp فقط، لا في المستودع).
   - تنفيذ واحد: إنشاء قاعدة D1 «khamila» إن لم توجد، رفع Worker مربوطاً
     بها، وتفعيل نطاق workers.dev. الحزمة مضغوطة gzip داخل التنفيذ
     وتُفك هناك — الحجم تحت حد وسيط CLI.
   الاستخدام: node scripts/deploy-cloudflare-d1.mjs [--dry-run] */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";

const dryRun = process.argv.includes("--dry-run");
const root = new URL("..", import.meta.url).pathname;
const seedToken = randomBytes(32).toString("hex");
const seedHash = createHash("sha256").update(seedToken).digest("hex");

const entrySrc = readFileSync(`${root}cloudflare/worker-entry.mjs`, "utf8");
if (!entrySrc.includes("__KH_SEED_TOKEN_HASH__"))
  throw new Error("worker-entry بلا مكان بصمة رمز البذر");
const tmpEntry = `${root}cloudflare/.worker-entry.tmp.mjs`;
writeFileSync(tmpEntry, entrySrc.replace("__KH_SEED_TOKEN_HASH__", seedHash));
const bundlePath = "/tmp/kh-migrate/worker-bundle-deploy.js";
mkdirSync("/tmp/kh-migrate", { recursive: true });
try {
  execFileSync(`${root}node_modules/.bin/esbuild`, [
    tmpEntry, "--bundle", "--format=esm", "--platform=neutral", "--minify",
    "--alias:@hatch/space-sdk=./cloudflare/sdk-shim-lite.mjs",
    `--outfile=${bundlePath}`,
  ], { cwd: root, stdio: "inherit" });
} finally {
  rmSync(tmpEntry, { force: true });
}
const bundle = readFileSync(bundlePath);
const gzB64 = gzipSync(bundle, { level: 9 }).toString("base64");
console.log(`bundle ${bundle.length} bytes, gzip+b64 ${gzB64.length} chars`);
if (gzB64.length > 115000) throw new Error("الحزمة فوق حد وسيط النشر — توقف دون نشر");
writeFileSync("/tmp/kh-migrate/seed-token.txt", seedToken, { mode: 0o600 });
if (dryRun) { console.log("dry-run: لم يُنشر شيء"); process.exit(0); }

const code = `async () => {
  const gz = Uint8Array.from(atob(${JSON.stringify(gzB64)}), (c) => c.charCodeAt(0));
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
  const workerCode = await new Response(stream).text();
  let dbId = null;
  const list = await cloudflare.request({ method: "GET",
    path: "/accounts/" + accountId + "/d1/database", query: { per_page: 100 } });
  const existing = (list.result || []).find((d) => d.name === "khamila");
  if (existing) dbId = existing.uuid;
  else {
    const created = await cloudflare.request({ method: "POST",
      path: "/accounts/" + accountId + "/d1/database", body: { name: "khamila" } });
    if (!created.success) throw new Error("إنشاء D1 فشل: " + JSON.stringify(created.errors || {}));
    dbId = created.result.uuid;
  }
  const metadata = { main_module: "worker.js", compatibility_date: "2025-01-01",
    bindings: [{ type: "d1", name: "DB", id: dbId }, { type: "ai", name: "AI" }] };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([workerCode], { type: "application/javascript+module" }), "worker.js");
  const put = await cloudflare.request({ method: "PUT",
    path: "/accounts/" + accountId + "/workers/scripts/khamila", body: form });
  if (!put.success) throw new Error("نشر Worker فشل: " + JSON.stringify(put.errors || {}));
  const sub = await cloudflare.request({ method: "POST",
    path: "/accounts/" + accountId + "/workers/scripts/khamila/subdomain",
    body: { enabled: true } });
  return { dbId, worker: put.success, subdomain: sub.success, workerBytes: workerCode.length };
}`;
console.log(`execute arg ${code.length} chars`);
const out = execFileSync("/opt/hatch/bin/cloudflare",
  ["execute", "--arguments-json", JSON.stringify({ code })],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
console.log(out.slice(0, 3000));
