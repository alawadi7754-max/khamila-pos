/* عامل خدمة خميلة: هيكل التطبيق وأصوله والافتتاحية تعمل دون اتصال بعد أول فتح،
   والبيانات تصل عبر صندوق المزامنة داخل التطبيق نفسه.
   التحديث التلقائي: كل نشر جديد يغيّر بصمة هذا الملف (سطر الإصدار أدناه
   يُختم وقت النشر)، فيكتشفه المتصفح عند فحص التحديث الدوري في الصفحة،
   ويُفعَّل فوراً (skipWaiting + clients.claim) ثم تعيد الصفحة تحميل نفسها
   مرة واحدة — دون أي تدخل من المستخدم ودون فقد بيانات (الشغل المحلي
   وصندوق المزامنة في IndexedDB لا يمسهما التحديث). */
/* khamila-sw-version: 2026.12.27-12 */
const CACHE = "khamila-shell-v5";
const CORE = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-192.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/install.js",
];
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(CORE.filter((u) => u !== "/"));
      try {
        const home = await fetch("/", { cache: "no-cache" });
        if (home.ok && (home.headers.get("content-type") || "").includes("text/html"))
          await c.put("/", home.clone());
      } catch (_) { /* التخزين وقت التشغيل يكمل الباقي */ }
      /* اكتشاف أصول البناء المُجزّأة (JS/CSS/صور/فيديو الافتتاحية) من الصفحة
         وتخزينها مسبقاً حتى يعمل التطبيق المثبّت دون اتصال من أول تشغيل. */
      try {
        const html = await (await fetch("/", { cache: "no-cache" })).text();
        const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
        await Promise.allSettled(urls.map((u) => c.add(u)));
        /* أصول إضافية (صور وفيديو) مذكورة داخل حزمة JS */
        const js = urls.find((u) => u.endsWith(".js"));
        if (js) {
          const code = await (await fetch(js)).text();
          const media = [...new Set([...code.matchAll(/\/assets\/[A-Za-z0-9_.-]+\.(?:jpg|jpeg|png|webp|mp4|woff2?)/g)].map((m) => m[0]))];
          await Promise.allSettled(media.map((u) => c.add(u)));
        }
      } catch (_) { /* التخزين وقت التشغيل يكمل الباقي */ }
    }).then(() => self.skipWaiting())
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok && (r.headers.get("content-type") || "").includes("text/html")) {
        const copy = r.clone();
        caches.open(CACHE).then((c) => c.put("/", copy));
      }
      return r;
    }).catch(() => caches.match("/")));
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreVary: true }).then((hit) => {
      const network = fetch(e.request).then((r) => {
        /* لا نخزّن الاستجابات الجزئية (206) الخاصة بطلبات نطاق الفيديو */
        if (r.ok && r.status === 200 && url.origin === location.origin) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return r;
      }).catch(() => hit);
      return hit || network;
    })
  );
});
