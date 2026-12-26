#!/usr/bin/env node
/* تحويل Worker خميلة إلى تمرير الواجهة و/api من Vercel — تنفيذ واحد.
   بعدها كل نشر Vercel يصل التطبيق المثبّت تلقائياً دون أي خطوة إضافية. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
const worker = readFileSync(new URL("../cloudflare/worker.mjs", import.meta.url), "utf8");
const code = `async () => {
  const metadata = { main_module: "worker.js", compatibility_date: "2025-01-01" };
  const form = new FormData();
  form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
  form.append("worker.js", new Blob([${JSON.stringify(worker)}], { type: "application/javascript+module" }), "worker.js");
  const put = await cloudflare.request({ method: "PUT",
    path: "/accounts/" + accountId + "/workers/scripts/khamila", body: form });
  if (!put.success) throw new Error("فشل نشر الـWorker: " + JSON.stringify(put.errors || {}));
  const sub = await cloudflare.request({ method: "POST",
    path: "/accounts/" + accountId + "/workers/scripts/khamila/subdomain",
    body: { enabled: true } });
  return { worker: put.success, subdomain: sub.success, result: sub.result };
}`;
const out = execFileSync("/opt/hatch/bin/cloudflare",
  ["execute", "--arguments-json", JSON.stringify({ code })],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
console.log(out.slice(0, 4000));
