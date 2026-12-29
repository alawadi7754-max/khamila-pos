#!/usr/bin/env node
/* بذر Cloudflare D1 من نسخة Space (لقطة app.db + blobs) عبر مسار البذر
   لمرة واحدة في Worker. الرمز يُقرأ من /tmp/kh-migrate/seed-token.txt
   ولا يُطبع. الاستخدام:
   node scripts/seed-d1-from-space.mjs <snapshot.db> <blobs-dir> [--final] */
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const [snapshot, blobsDir] = process.argv.slice(2);
const final = process.argv.includes("--final");
if (!snapshot || !blobsDir) throw new Error("usage: seed-d1-from-space.mjs <snapshot.db> <blobs-dir> [--final]");
const token = readFileSync("/tmp/kh-migrate/seed-token.txt", "utf8").trim();
const db = new DatabaseSync(snapshot, { readOnly: true });
const TABLES = [
  "settings", "branches", "users", "sessions", "customers", "measurement_history",
  "stores", "models", "inventory_items", "stock_movements", "invoices", "payments",
  "expenses", "staff", "staff_tx", "suppliers", "purchases", "supplier_payments",
  "closings", "store_settlements", "audit_log", "notification_reads",
  "store_advances", "wholesale_docs",
];
const tables = {};
let total = 0;
for (const t of TABLES) {
  tables[t] = db.prepare(`SELECT * FROM "${t}"`).all()
    .map((row) => Object.fromEntries(Object.entries(row)
      .map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v])));
  total += tables[t].length;
  console.log(t, tables[t].length);
}
/* الصور: مفاتيح blobs كما هي، والبايتات base64 في kh_blobs */
const indexPath = join(blobsDir, "index.sqlite");
tables.kh_blobs = [];
if (existsSync(indexPath)) {
  const idx = new DatabaseSync(indexPath, { readOnly: true });
  for (const row of idx.prepare("SELECT key, content_type, object_id FROM blobs").all()) {
    const objectPath = join(blobsDir, "objects", String(row.object_id).slice(0, 2), String(row.object_id));
    if (!existsSync(objectPath)) { console.log("missing blob object", row.key); continue; }
    tables.kh_blobs.push({
      key: row.key, content_type: row.content_type,
      data: readFileSync(objectPath).toString("base64"),
    });
  }
}
console.log("kh_blobs", tables.kh_blobs.length, "total rows", total);
const res = await fetch("https://khamila.khamila.workers.dev/api/__seed", {
  method: "POST",
  headers: { "content-type": "application/json", "x-kh-seed-token": token },
  body: JSON.stringify({ tables, final }),
  signal: AbortSignal.timeout(60000),
});
const data = await res.json().catch(() => ({}));
console.log("seed response", res.status, JSON.stringify(data));
if (!res.ok) process.exit(1);
