/* خميلة على Cloudflare Workers — رابط التطبيق المثبّت:
   https://khamila.khamila.workers.dev
   - الواجهة: dist المبني في مستودع GitHub (khamila-web/dist عند commit
     مثبّت) عبر jsDelivr؛ الملفات الثنائية مجزأة base64 في dist/.chunks
     وتُجمَّع هنا. كل نشر: دفع المصدر+dist ثم تحديث DIST_SHA والإصدار
     هنا وتنفيذ واحد — فيصل التحديث للمثبّت تلقائياً عبر عامل الخدمة.
   - البيانات: /api/* تُمرَّر لمشروع Vercel الحالي (نفس قاعدة البيانات).
   - bootstrap: يُختم appVersion بإصدار الواجهة المنشورة. */
const ORIGIN = "https://khamila-alawadi7754-3163.vercel.app";
const APP_VERSION = "2026.12.26-2";
const DIST_SHA = "4afe3ba4eb1d7a0491d984e0425cc1834815a06b";
const DIST = `https://cdn.jsdelivr.net/gh/alawadi7754-max/khamila-pos@${DIST_SHA}/khamila-web/dist`;
const BIN = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  mp4: "video/mp4", m4a: "audio/mp4", ico: "image/x-icon" };

async function serveBinary(pathname, ext) {
  const key = pathname.replace(/^\//, "").replaceAll("/", "__");
  let b64 = "";
  for (let i = 0; ; i++) {
    const res = await fetch(`${DIST}/.chunks/${key}.part${String(i).padStart(3, "0")}`);
    if (!res.ok) break;
    b64 += await res.text();
  }
  if (!b64) return null;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: {
    "content-type": BIN[ext] || "application/octet-stream",
    "cache-control": "public, max-age=31536000, immutable",
  } });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith("/api/")) {
      const init = { method: request.method, headers: request.headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
        redirect: "manual" };
      let res;
      try { res = await fetch(ORIGIN + path + url.search, init); }
      catch { res = await fetch(ORIGIN + path + url.search, { ...init, duplex: "half" }); }
      const headers = new Headers(res.headers);
      headers.delete("content-encoding");
      headers.delete("content-length");
      if (path === "/api/action" && res.ok) {
        const text = await res.text();
        try {
          const json = JSON.parse(text);
          if (json?.result && typeof json.result === "object" && "appVersion" in json.result) {
            json.result.appVersion = APP_VERSION;
            return new Response(JSON.stringify(json), { status: res.status, headers });
          }
        } catch { /* ليست JSON */ }
        return new Response(text, { status: res.status, headers });
      }
      return new Response(res.body, { status: res.status, headers });
    }

    const ext = (path.split(".").pop() || "").toLowerCase();
    if (BIN[ext]) {
      const r = await serveBinary(path, ext);
      if (r) return r;
    }
    const isPage = path === "/" || !path.split("/").pop().includes(".");
    const target = DIST + (isPage ? "/index.html" : path);
    const res = await fetch(target);
    if (!res.ok && !isPage) {
      const idx = await fetch(DIST + "/index.html");
      return new Response(idx.body, { status: 200, headers: {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    }
    const headers = new Headers(res.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    if (isPage || path === "/sw.js" || path === "/manifest.webmanifest")
      headers.set("cache-control", "no-cache");
    else if (path.startsWith("/assets/"))
      headers.set("cache-control", "public, max-age=31536000, immutable");
    return new Response(res.body, { status: res.status, headers });
  },
};
