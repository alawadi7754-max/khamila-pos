/* خميلة على Cloudflare Workers — رابط التطبيق المثبّت:
   https://khamila.khamila.workers.dev
   - الواجهة: dist المبني في مستودع GitHub (khamila-web/dist عند commit
     مثبّت) عبر jsDelivr؛ الملفات الثنائية مجزأة base64 في dist/.chunks
     وتُجمَّع هنا. كل نشر: دفع المصدر+dist ثم تحديث DIST_SHA والإصدار
     هنا وتنفيذ واحد — فيصل التحديث للمثبّت تلقائياً عبر عامل الخدمة.
   - البيانات: /api/* تُمرَّر لمشروع Vercel الحالي (نفس قاعدة البيانات).
   - bootstrap: يُختم appVersion بإصدار الواجهة المنشورة. */
const ORIGIN = "https://khamila-alawadi7754-3163.vercel.app";
const APP_VERSION = "2026.12.27-10";
const DIST_SHA = "413fa52f9efd8fd91cf9cba030d5a1e728628abc";
const DIST = `https://cdn.jsdelivr.net/gh/alawadi7754-max/khamila-pos@${DIST_SHA}/khamila-web/dist`;
const BIN = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
  mp4: "video/mp4", m4a: "audio/mp4", ico: "image/x-icon" };
/* jsDelivr يقدّم .html كنص عادي — نفرض النوع الصحيح دائماً حسب الامتداد */
const MIME = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8", webmanifest: "application/manifest+json; charset=utf-8",
  svg: "image/svg+xml", txt: "text/plain; charset=utf-8", xml: "application/xml",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", map: "application/json", ...BIN };

async function serveBinary(pathname, ext, request) {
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
  const headers = {
    "content-type": BIN[ext] || "application/octet-stream",
    "cache-control": "public, max-age=31536000, immutable",
    "accept-ranges": "bytes",
  };
  /* دعم Range: الفيديو/الصوت على الجوال يطلب أجزاء (206) لا الملف كاملاً */
  const range = request?.headers.get("range");
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (m && (m[1] !== "" || m[2] !== "")) {
    let start, end;
    if (m[1] === "") { start = Math.max(0, bytes.length - Number(m[2])); end = bytes.length - 1; }
    else { start = Number(m[1]); end = m[2] === "" ? bytes.length - 1 : Math.min(Number(m[2]), bytes.length - 1); }
    if (start > end || start >= bytes.length)
      return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${bytes.length}` } });
    const part = bytes.subarray(start, end + 1);
    return new Response(part, { status: 206, headers: { ...headers,
      "content-range": `bytes ${start}-${end}/${bytes.length}`,
      "content-length": String(part.length) } });
  }
  return new Response(bytes, { headers: { ...headers, "content-length": String(bytes.length) } });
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
      const r = await serveBinary(path, ext, request);
      if (r) return r;
    }
    const isPage = path === "/" || !path.split("/").pop().includes(".");
    const target = DIST + (isPage ? "/index.html" : path);
    /* كسر كاش Cloudflare لملفات الإصدار حتى يصل التحديث للمثبّت فوراً */
    const bust = isPage || path === "/sw.js" || path === "/manifest.webmanifest";
    const res = await fetch(bust ? `${target}?v=${APP_VERSION}` : target);
    if (!res.ok && !isPage) {
      const idx = await fetch(DIST + "/index.html");
      return new Response(idx.body, { status: 200, headers: {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
    }
    const headers = new Headers(res.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    headers.set("content-type", isPage ? MIME.html : (MIME[ext] || "application/octet-stream"));
    if (isPage || path === "/sw.js" || path === "/manifest.webmanifest")
      headers.set("cache-control", "no-cache");
    else if (path.startsWith("/assets/"))
      headers.set("cache-control", "public, max-age=31536000, immutable");
    return new Response(res.body, { status: res.status, headers });
  },
};
