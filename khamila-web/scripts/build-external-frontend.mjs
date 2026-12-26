#!/usr/bin/env node
/* بناء واجهة خميلة لاستضافة خارجية (GitHub Pages/Netlify/أي static) مع بقاء
   البيانات على API الحالي في Vercel. طبقة نقل فقط: نفس الشاشات والمميزات.
   الاستخدام: node scripts/build-external-frontend.mjs
   ينتج dist/ جاهزاً للنشر على جذر نطاق (user site) ويختم إصدار sw.js
   حتى يحدّث التطبيق المثبّت نفسه تلقائياً عند كل نشر. */
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const API_BASE = process.env.KH_API_BASE || "https://khamila-alawadi7754-3163.vercel.app";
execSync("npm run build", {
  stdio: "inherit",
  env: { ...process.env, VITE_KH_API_BASE: API_BASE },
});
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const swPath = new URL("../dist/sw.js", import.meta.url).pathname;
let sw = readFileSync(swPath, "utf8");
sw = sw.replace(/khamila-sw-version: .*/, `khamila-sw-version: ${stamp}`);
/* صور /api/blob نسبية في البيانات: عامل الخدمة يمرّرها لخادم البيانات */
sw = sw.replace(
  'if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return;',
  `if (e.request.method !== "GET") return;
  if (url.pathname.startsWith("/api/")) {
    e.respondWith(fetch("${API_BASE}" + url.pathname + url.search).catch(() => caches.match(e.request)));
    return;
  }`
);
writeFileSync(swPath, sw);
writeFileSync(new URL("../dist/.nojekyll", import.meta.url).pathname, "");
console.log(`external frontend ready: dist/ api=${API_BASE} sw=${stamp}`);
