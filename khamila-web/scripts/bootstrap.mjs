#!/usr/bin/env node
/* نشر خادم Vercel: الحمولة صغيرة (package.json + vercel.json + هذا الملف +
   api/*) والبناء يجلب مصدر khamila-web كاملاً من jsDelivr عند commit مثبّت،
   ثم يستعيد الأصول المجزأة ويبني. حدّث SHA مع كل نشر خادم. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { execSync } from "node:child_process";

const SHA = "a501924cb162638b340f2f9d0d16e3ed3245d294";
const REPO = "alawadi7754-max/khamila-pos";
const tree = await (await fetch(
  `https://api.github.com/repos/${REPO}/git/trees/${SHA}?recursive=1`,
  { headers: { "user-agent": "khamila-bootstrap" } })).json();
const files = (tree.tree || []).filter((f) => f.type === "blob").map((f) => "/" + f.path)
  .filter((n) => n.startsWith("/khamila-web/") && !n.startsWith("/khamila-web/dist/"));
if (!files.length) throw new Error("bootstrap: لا ملفات من GitHub");
for (const name of files) {
  const rel = name.replace("/khamila-web/", "");
  if (rel === "scripts/bootstrap.mjs" || rel === "vercel.json" || rel === "package.json") continue;
  let res = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try { res = await fetch(`https://raw.githubusercontent.com/${REPO}/${SHA}${name}`); }
    catch { res = null; }
    if (res?.ok) break;
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
  if (!res?.ok) throw new Error(`bootstrap: فشل جلب ${name} (${res?.status})`);
  mkdirSync(dirname(rel), { recursive: true });
  writeFileSync(rel, Buffer.from(await res.arrayBuffer()));
}
console.log(`bootstrap: جُلب ${files.length} ملفاً من ${SHA.slice(0, 7)}`);
execSync("node scripts/restore-assets.mjs", { stdio: "inherit" });
