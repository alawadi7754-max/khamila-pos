/* تقديم الصور المرفوعة (موديلات/شعارات/إيصالات) بمفتاحها غير القابل للتخمين. */
import { openSession, serialize } from "../server/runtime.js";

export const config = { maxDuration: 30 };

export default async function handler(req: any, res: any) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  const key = String(req.query?.key || "");
  if (!key) { res.status(400).end(); return; }
  try {
    const row = await serialize(async () => {
      const session = await openSession();
      try {
        const r = await session.client.execute({
          sql: "SELECT content_type, data FROM kh_blobs WHERE key = ?",
          args: [key],
        });
        return r.rows[0] || null;
      } finally {
        session.close();
      }
    });
    if (!row) { res.status(404).end(); return; }
    const buf = Buffer.from(String(row.data), "base64");
    res.setHeader("content-type", String(row.content_type || "application/octet-stream"));
    res.setHeader("cache-control", "private, max-age=86400");
    res.setHeader("x-content-type-options", "nosniff");
    res.status(200).send(buf);
  } catch {
    res.status(500).end();
  }
}
