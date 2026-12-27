/* طبقة نقل الويب فقط: نفس واجهة createActionClient لكن عبر POST /api/action على Vercel.
   كل منطق api.ts (صندوق دون اتصال/المزامنة/التطبيق المحلي) منسوخ حرفياً دون تغيير. */
export function createActionClient<T extends Record<string, any>>(): T {
  return new Proxy({} as T, {
    get(_t, prop) {
      const action = String(prop);
      return async (args: Record<string, unknown> = {}) => {
        if (action === "uploadImage") args = await shrinkImage(args);
        const apiBase = String((import.meta as any).env?.VITE_KH_API_BASE || "").replace(/\/$/, "");
        const res = await fetch(`${apiBase}/api/action`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action, args }),
          signal: AbortSignal.timeout(30000),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || "تعذّر الاتصال بالخادم، حاول مرة أخرى");
        return data?.result;
      };
    },
  });
}
export type ApiRequest<T = any> = T;
export type ApiResponse<T = any> = T;

/* دوال Vercel تحدّ جسم الطلب بنحو 4.5MB؛ الصور الأكبر تُصغَّر في طبقة النقل
   فقط إلى 1600px JPEG (كافية للعرض والطباعة) دون أي تغيير في الشاشات. */
async function shrinkImage(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const b64 = String((args as any).dataBase64 || "");
  if (b64.length < 3_400_000 || typeof document === "undefined") return args;
  try {
    const mime = String((args as any).mimeType || "image/jpeg");
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("img"));
      img.src = `data:${mime};base64,${b64}`;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL("image/jpeg", 0.85).split(",")[1] || b64;
    return { ...args, dataBase64: out, mimeType: "image/jpeg" };
  } catch {
    return args;
  }
}
