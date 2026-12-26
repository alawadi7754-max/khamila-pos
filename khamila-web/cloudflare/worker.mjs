/* خميلة على Cloudflare Workers — رابط التطبيق المثبّت:
   https://khamila.khamila.workers.dev
   - الواجهة والبيانات معاً من مشروع Vercel نفسه (نفس dist ونفس /api)،
     فيصل كل نشر جديد إلى التطبيق المثبّت تلقائياً عبر عامل الخدمة،
     دون رفع أصول إلى KV ودون حد نشر يومي معيق على رابط التثبيت.
   - bootstrap: يُختم appVersion بإصدار الواجهة المنشورة حتى لا يظهر
     تنبيه تحديث وهمي. حدّث APP_VERSION مع كل إصدار. */
const ORIGIN = "https://khamila-alawadi7754-3163.vercel.app";
const APP_VERSION = "2026.12.26-2";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const target = ORIGIN + url.pathname + url.search;
    const init = {
      method: request.method,
      headers: request.headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
      redirect: "manual",
    };
    let res;
    try { res = await fetch(target, init); }
    catch { res = await fetch(target, { ...init, duplex: "half" }); }
    const headers = new Headers(res.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");

    if (url.pathname === "/api/action" && res.ok) {
      const text = await res.text();
      try {
        const json = JSON.parse(text);
        if (json?.result && typeof json.result === "object" && "appVersion" in json.result) {
          json.result.appVersion = APP_VERSION;
          return new Response(JSON.stringify(json), { status: res.status, headers });
        }
      } catch { /* ليست JSON — مرّرها كما هي */ }
      return new Response(text, { status: res.status, headers });
    }

    if (!url.pathname.startsWith("/api/")) {
      if (url.pathname === "/" || url.pathname.endsWith(".html") ||
          url.pathname === "/sw.js" || url.pathname === "/manifest.webmanifest") {
        headers.set("cache-control", "no-cache");
      } else if (url.pathname.startsWith("/assets/")) {
        headers.set("cache-control", "public, max-age=31536000, immutable");
      }
    }
    return new Response(res.body, { status: res.status, headers });
  },
};
