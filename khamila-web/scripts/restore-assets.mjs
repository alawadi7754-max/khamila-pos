/* يعيد تجميع الملفات الكبيرة المرفوعة مجزأة (.chunks) قبل البناء؛ بلا مجلد = لا شيء. */
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
if (existsSync(".chunks")) {
  const groups = {};
  for (const f of readdirSync(".chunks")) {
    const m = f.match(/^(.*)\.part\d+$/);
    if (m) (groups[m[1]] ??= []).push(f);
  }
  for (const [key, parts] of Object.entries(groups)) {
    const rel = key.replaceAll("__", "/");
    const b64 = parts.sort().map((f) => readFileSync(".chunks/" + f, "utf8")).join("");
    mkdirSync(dirname(rel), { recursive: true });
    writeFileSync(rel, Buffer.from(b64, "base64"));
    console.log("restored", rel);
  }
}
