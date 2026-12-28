#!/usr/bin/env node
/* نشر خادم Vercel بحزمة مضغوطة واحدة داخل حمولة النشر نفسها:
   - server-bundle.b64: JSON مضغوط gzip فيه ملفات server/* كما هي في
     المستودع (actions بصيغة sdk-shim) — يُفك هنا وقت البناء.
   - الواجهة: نفس dist الحي المنشور على رابط التطبيق المثبّت
     (khamila.khamila.workers.dev) تُجلب ملفاته الثابتة كما هي إلى
     dist/ حتى يبقى أصل Vercel نسخة كاملة لا واجهة مختلفة.
   أي فشل في الفك أو الجلب يُفشل البناء صراحة بدل نشر ناقص. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";

const bundle = JSON.parse(
  gunzipSync(Buffer.from(readFileSync("server-bundle.b64", "utf8").trim(), "base64")).toString("utf8"),
);
for (const [rel, content] of Object.entries(bundle.files)) {
  if (!rel.startsWith("server/") || rel.includes("..")) throw new Error(`unpack: مسار غير مسموح ${rel}`);
  mkdirSync(dirname(rel), { recursive: true });
  writeFileSync(rel, content, "utf8");
}
console.log(`unpack: فُكّت ${Object.keys(bundle.files).length} ملفات خادم`);

const ORIGIN = "https://khamila.khamila.workers.dev";
async function fetchFile(path) {
  const res = await fetch(ORIGIN + path, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`unpack: فشل جلب ${path} (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error(`unpack: ملف فارغ ${path}`);
  return buf;
}
const wanted = new Set([
  "/index.html", "/sw.js", "/manifest.webmanifest", "/install.js",
  "/icon-192.png", "/icon-512.png", "/icon-maskable-192.png",
  "/icon-maskable-512.png", "/apple-touch-icon.png", "/icon.webp",
]);
const index = await fetchFile("/index.html");
for (const m of index.toString("utf8").matchAll(/(?:src|href)="(\/[^"]+)"/g)) wanted.add(m[1]);
const saved = new Map([["/index.html", index]]);
for (const path of [...wanted]) {
  if (!saved.has(path)) saved.set(path, await fetchFile(path));
  if (path.endsWith(".js")) {
    for (const m of saved.get(path).toString("utf8").matchAll(/assets\/[A-Za-z0-9._-]+/g)) {
      const asset = "/" + m[0];
      if (!saved.has(asset)) saved.set(asset, await fetchFile(asset));
    }
  }
}
for (const [path, buf] of saved) {
  const rel = join("dist", path);
  mkdirSync(dirname(rel), { recursive: true });
  writeFileSync(rel, buf);
}
console.log(`unpack: جُلبت ${saved.size} ملفات واجهة حية إلى dist/`);
