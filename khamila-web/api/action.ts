/* نقطة نهاية الأكشنز على Vercel: POST /api/action { action, args } -> { result } */
import { Actions } from "../server/actions.js";
import { openSession, serialize } from "../server/runtime.js";

export const config = { maxDuration: 60 };

const READ_ONLY = new Set(["bootstrap", "getState", "getTracking", "markNotificationsRead"]);

export default async function handler(req: any, res: any) {
  /* CORS: الواجهة قد تُستضاف على نطاق آخر (تحديثات فورية) والبيانات هنا.
     المصادقة بكلمة مرور/توكن داخل الجسم، لا كوكيز، فلا اعتماديات متصفح. */
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Access-Control-Max-Age", "86400");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  const { action, args } = req.body || {};
  const def = (Actions as Record<string, any>)[String(action || "")];
  if (!def) {
    res.status(404).json({ error: "عملية غير معروفة" });
    return;
  }
  try {
    const parsed = def.request.parse(args || {});
    const result = await serialize(async () => {
      const session = await openSession();
      try {
        const out = await def.handler(session.ctx, parsed);
        if (!READ_ONLY.has(String(action))) await session.commit();
        return out;
      } catch (e) {
        /* بعض العمليات تكتب قبل أن تفشل (مثل عدّاد محاولات الدخول) — احفظها */
        try { await session.commit(); } catch { /* التخزين غير متاح */ }
        throw e;
      } finally {
        session.close();
      }
    });
    res.status(200).json({ result: result ?? null });
  } catch (e: any) {
    const issues = e?.issues;
    const message = Array.isArray(issues) && issues.length
      ? "بيانات غير مكتملة أو غير صحيحة، راجع الحقول وحاول مرة أخرى"
      : String(e?.message || "حدث خطأ غير متوقع");
    res.status(400).json({ error: message });
  }
}
