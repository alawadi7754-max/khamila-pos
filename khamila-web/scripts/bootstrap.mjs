#!/usr/bin/env node
/* نشر خادم Vercel: الحمولة صغيرة (package.json + vercel.json + هذا الملف +
   api/*) والبناء يجلب مصدر khamila-web كاملاً من jsDelivr عند commit مثبّت،
   ثم يستعيد الأصول المجزأة ويبني. حدّث SHA مع كل نشر خادم. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { execSync } from "node:child_process";

const SHA = "91d7bef25579cf058ce01baf31d2d441bc24f329";
const REPO = "alawadi7754-max/khamila-pos";
const list = await (await fetch(
  `https://data.jsdelivr.com/v1/packages/gh/${REPO}@${SHA}?structure=flat`)).json();
const files = (list.files || []).map((f) => f.name)
  .filter((n) => n.startsWith("/khamila-web/") && !n.startsWith("/khamila-web/dist/"));
if (!files.length) throw new Error("bootstrap: لا ملفات من jsDelivr");
for (const name of files) {
  const rel = name.replace("/khamila-web/", "");
  if (rel === "scripts/bootstrap.mjs" || rel === "vercel.json" || rel === "package.json") continue;
  const res = await fetch(`https://cdn.jsdelivr.net/gh/${REPO}@${SHA}${name}`);
  if (!res.ok) throw new Error(`bootstrap: فشل جلب ${name} (${res.status})`);
  mkdirSync(dirname(rel), { recursive: true });
  writeFileSync(rel, Buffer.from(await res.arrayBuffer()));
}
console.log(`bootstrap: جُلب ${files.length} ملفاً من ${SHA.slice(0, 7)}`);
execSync("node scripts/restore-assets.mjs", { stdio: "inherit" });
