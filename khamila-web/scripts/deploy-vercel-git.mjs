#!/usr/bin/env node
/* نشر خميلة على Vercel من GitHub بطلب موصّل واحد:
   المصدر في alawadi7754-max/khamila-pos تحت khamila-web/ (ملفات كبيرة
   مجزأة .chunks تُستعاد وقت البناء). الاستخدام:
   node scripts/deploy-vercel-git.mjs <commit-sha> */
import { execFileSync } from "node:child_process";
const sha = process.argv[2];
if (!sha) { console.error("يلزم commit sha"); process.exit(1); }
const args = {
  teamId: "team_N6IGw4MuCaAnUfNyaHG6wJyi",
  requestBody: {
    name: "khamila",
    project: "prj_mjVleUU3WryDjQH8yqa3l20hEat0",
    target: "production",
    gitSource: { type: "github", org: "alawadi7754-max", repo: "khamila-pos", ref: "main", sha },
    projectSettings: { rootDirectory: "khamila-web", framework: "vite" },
  },
};
const out = execFileSync("/opt/hatch/bin/vercel",
  ["call-tool", "--name", "create_deployment", "--arguments-json", JSON.stringify(args)],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
console.log(out.slice(0, 4000));
