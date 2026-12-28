/* محرك الخلفية — نسخة الويب.
   ما يفعله هذا الملف فعلياً على جهاز المستخدم:
   - فحص حقيقي لقدرات الجهاز (إذن الإشعارات، عامل الخدمة، Push،
     التنبيه المجدول عند النظام، المزامنة الخلفية، التخزين الدائم).
   - طلب إذن الإشعارات والتخزين الدائم، وإرسال إشعار تجريبي حقيقي،
     وجدولة تنبيه تجريبي: عند النظام إن دعم الجهاز Notification
     Triggers أو وُجد غلاف أصلي، وإلا مؤقّت داخل الصفحة يُصرَّح
     بأنه يموت عند إغلاق التطبيق.
   ما لا يفعله ولا يدّعيه: التنبيه الدقيق (Exact Alarm) واستثناء
   البطارية والأذان المجدول والتطبيق مغلق تماماً وبعد إعادة تشغيل
   الجهاز قدرات نسخة أصلية (أندرويد/iOS/ويندوز) فقط، لا يملكها
   المتصفح. الغلاف الأصلي عند صدوره يتصل من هنا عبر عقد الجسر:
   - أندرويد/iOS/ويندوز (WebView): window.KhamilaNative بطرق
     requestPermissions() وscheduleExactAlarm({id, at, title, body, sound})
     وrequestBatteryExemption()، أو رسائل JSON عبر
     webkit.messageHandlers.khamila / chrome.webview بصيغة
     { type: "khamila:request-permissions" | "khamila:schedule-exact-alarm"
       | "khamila:request-battery-exemption", ...payload }.
   حتى يصدر ملف التثبيت الأصلي ويُجرَّب على جهاز حقيقي، تبقى تلك
   القدرات «للنسخة الأصلية» في الواجهة ولا تُعرض كمفعّلة. */
import { installEnv, isStandaloneApp, type InstallPlatform } from "./install";
import { notificationPermission, requestNotificationPermission } from "./notify";

export interface NativeBridgeInfo {
  present: boolean;
  platform: string;
  channel: "object" | "webkit" | "webview" | "none";
}

interface KhamilaNativeObject {
  platform?: string;
  requestPermissions?: () => Promise<unknown> | unknown;
  scheduleExactAlarm?: (payload: {
    id: string; at: number; title: string; body: string; sound?: string;
  }) => Promise<unknown> | unknown;
  requestBatteryExemption?: () => Promise<unknown> | unknown;
}

function nativeObject(): KhamilaNativeObject | null {
  if (typeof window === "undefined") return null;
  const obj = (window as unknown as { KhamilaNative?: KhamilaNativeObject }).KhamilaNative;
  return obj && typeof obj === "object" ? obj : null;
}

export function nativeBridge(): NativeBridgeInfo {
  if (typeof window === "undefined") return { present: false, platform: "", channel: "none" };
  const obj = nativeObject();
  if (obj) return { present: true, platform: String(obj.platform || ""), channel: "object" };
  const wk = (window as unknown as {
    webkit?: { messageHandlers?: { khamila?: { postMessage: (m: unknown) => void } } };
  }).webkit?.messageHandlers?.khamila;
  if (wk) return { present: true, platform: "ios", channel: "webkit" };
  const wv = (window as unknown as {
    chrome?: { webview?: { postMessage: (m: unknown) => void } };
  }).chrome?.webview;
  if (wv) return { present: true, platform: "windows", channel: "webview" };
  return { present: false, platform: "", channel: "none" };
}

async function postNative(
  type: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const obj = nativeObject();
  try {
    if (obj) {
      if (type === "khamila:request-permissions" && obj.requestPermissions) {
        await obj.requestPermissions(); return true;
      }
      if (type === "khamila:schedule-exact-alarm" && obj.scheduleExactAlarm) {
        await obj.scheduleExactAlarm(payload as {
          id: string; at: number; title: string; body: string; sound?: string;
        });
        return true;
      }
      if (type === "khamila:request-battery-exemption" && obj.requestBatteryExemption) {
        await obj.requestBatteryExemption(); return true;
      }
      return false;
    }
    const wk = (window as unknown as {
      webkit?: { messageHandlers?: { khamila?: { postMessage: (m: unknown) => void } } };
    }).webkit?.messageHandlers?.khamila;
    if (wk) { wk.postMessage({ type, ...payload }); return true; }
    const wv = (window as unknown as {
      chrome?: { webview?: { postMessage: (m: unknown) => void } };
    }).chrome?.webview;
    if (wv) { wv.postMessage({ type, ...payload }); return true; }
  } catch { return false; }
  return false;
}

export interface BgProbe {
  platform: InstallPlatform;
  isTablet: boolean;
  embedded: boolean;
  standalone: boolean;
  online: boolean;
  notificationSupported: boolean;
  permission: string;
  serviceWorkerSupported: boolean;
  serviceWorkerActive: boolean;
  pushSupported: boolean;
  scheduledSupported: boolean;
  backgroundSyncSupported: boolean;
  periodicSyncSupported: boolean;
  persistentStorageSupported: boolean;
  persisted: boolean | null;
  storageUsage: number | null;
  storageQuota: number | null;
  wakeLockSupported: boolean;
  native: NativeBridgeInfo;
}

async function swRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try { return (await navigator.serviceWorker.getRegistration()) || null; }
  catch { return null; }
}

export async function probeBackgroundEngine(): Promise<BgProbe> {
  const env = installEnv();
  const reg = await swRegistration();
  let persisted: boolean | null = null;
  let usage: number | null = null;
  let quota: number | null = null;
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (storage?.persisted) {
    try { persisted = await storage.persisted(); } catch { persisted = null; }
  }
  if (storage?.estimate) {
    try {
      const est = await storage.estimate();
      usage = typeof est.usage === "number" ? est.usage : null;
      quota = typeof est.quota === "number" ? est.quota : null;
    } catch { /* تبقى null وتُعرض كغير معروفة */ }
  }
  return {
    platform: env.platform,
    isTablet: env.isTablet,
    embedded: env.embedded,
    standalone: isStandaloneApp(),
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    notificationSupported: typeof window !== "undefined" && "Notification" in window,
    permission: notificationPermission(),
    serviceWorkerSupported: typeof navigator !== "undefined" && "serviceWorker" in navigator,
    serviceWorkerActive: !!reg?.active,
    pushSupported: typeof window !== "undefined" && "PushManager" in window
      && "serviceWorker" in navigator && "Notification" in window,
    scheduledSupported: typeof window !== "undefined" && "Notification" in window
      && "showTrigger" in Notification.prototype
      && typeof (window as unknown as { TimestampTrigger?: unknown }).TimestampTrigger === "function",
    backgroundSyncSupported: typeof window !== "undefined" && "SyncManager" in window,
    periodicSyncSupported: !!reg && "periodicSync" in reg,
    persistentStorageSupported: !!storage?.persist,
    persisted,
    storageUsage: usage,
    storageQuota: quota,
    wakeLockSupported: typeof navigator !== "undefined" && "wakeLock" in navigator,
    native: nativeBridge(),
  };
}

export async function requestBackgroundPermissions(): Promise<string> {
  /* الغلاف الأصلي أولاً: هو من يطلب إذن الإشعارات والتنبيه الدقيق
     واستثناء البطارية من النظام. بلا غلاف: إذن إشعارات المتصفح فقط. */
  if (nativeBridge().present) {
    const sent = await postNative("khamila:request-permissions", {});
    if (sent) return "native-requested";
  }
  return requestNotificationPermission();
}

export async function requestBatteryExemption(): Promise<boolean> {
  if (!nativeBridge().present) return false;
  return postNative("khamila:request-battery-exemption", {});
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage?.persist) return null;
  try { return await storage.persist(); } catch { return null; }
}

export interface BgTestRecord {
  kind: "instant" | "scheduled";
  at: string;
  mode: "native" | "system" | "service-worker" | "notification" | "in-page-timer" | "unavailable";
  ok: boolean;
  detail: string;
}

const LAST_TEST_KEY = "kh-bg-last-test";

export function lastBackgroundTest(): BgTestRecord | null {
  try {
    const raw = localStorage.getItem(LAST_TEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BgTestRecord;
    return parsed && typeof parsed.at === "string" ? parsed : null;
  } catch { return null; }
}

function recordTest(rec: BgTestRecord): BgTestRecord {
  try { localStorage.setItem(LAST_TEST_KEY, JSON.stringify(rec)); } catch { /* جهاز بلا تخزين */ }
  return rec;
}

const TEST_TITLE = "خميلة — تنبيه تجريبي";
const TEST_BODY = "وصل التنبيه التجريبي من محرك خلفية خميلة على هذا الجهاز.";

export async function sendTestNotification(): Promise<BgTestRecord> {
  const at = new Date().toISOString();
  if (notificationPermission() !== "granted") {
    return recordTest({ kind: "instant", at, mode: "unavailable", ok: false,
      detail: "إذن الإشعارات غير ممنوح على هذا الجهاز بعد." });
  }
  try { navigator.vibrate?.([80, 40, 80]); } catch { /* الاهتزاز اختياري */ }
  const reg = await swRegistration();
  if (reg) {
    try {
      await reg.showNotification(TEST_TITLE, {
        body: TEST_BODY, tag: "khamila-bg-test", dir: "rtl", lang: "ar",
      } as NotificationOptions);
      return recordTest({ kind: "instant", at, mode: "service-worker", ok: true,
        detail: "أُرسل عبر عامل الخدمة — يظهر حتى والتطبيق في الخلفية." });
    } catch { /* سقوط للإشعار المباشر */ }
  }
  try {
    const n = new Notification(TEST_TITLE, {
      body: TEST_BODY, tag: "khamila-bg-test", dir: "rtl", lang: "ar",
    } as NotificationOptions);
    n.onclick = () => { try { window.focus(); n.close(); } catch { /* ignore */ } };
    return recordTest({ kind: "instant", at, mode: "notification", ok: true,
      detail: "أُرسل إشعاراً مباشراً من المتصفح أثناء فتح التطبيق." });
  } catch {
    return recordTest({ kind: "instant", at, mode: "unavailable", ok: false,
      detail: "رفض المتصفح إظهار الإشعار رغم منح الإذن." });
  }
}

/* جدولة تنبيه تجريبي بعد delaySeconds.
   الترتيب الصادق: غلاف أصلي (تنبيه دقيق عند النظام، يعمل والتطبيق
   مغلق وبعد إعادة التشغيل) ← Notification Triggers عند النظام إن
   دعمها الجهاز ← مؤقّت داخل الصفحة يعمل فقط ما دام التطبيق مفتوحاً
   ويُصرَّح بذلك في النتيجة. */
export async function scheduleTestNotification(delaySeconds = 60): Promise<BgTestRecord> {
  const at = new Date().toISOString();
  const fireAt = Date.now() + delaySeconds * 1000;
  if (nativeBridge().present) {
    const sent = await postNative("khamila:schedule-exact-alarm", {
      id: "khamila-bg-test", at: fireAt, title: TEST_TITLE, body: TEST_BODY,
    });
    if (sent) {
      return recordTest({ kind: "scheduled", at, mode: "native", ok: true,
        detail: `سُلّم للغلاف الأصلي كتنبيه دقيق بعد ${delaySeconds} ثانية — أغلق التطبيق وانتظر وصوله.` });
    }
  }
  if (notificationPermission() !== "granted") {
    return recordTest({ kind: "scheduled", at, mode: "unavailable", ok: false,
      detail: "امنح إذن الإشعارات أولاً حتى يمكن جدولة التنبيه." });
  }
  const reg = await swRegistration();
  const TimestampTriggerCtor = (window as unknown as {
    TimestampTrigger?: new (ts: number) => unknown;
  }).TimestampTrigger;
  if (reg && TimestampTriggerCtor && "showTrigger" in Notification.prototype) {
    try {
      await reg.showNotification(TEST_TITLE, {
        body: TEST_BODY, tag: "khamila-bg-test-scheduled", dir: "rtl", lang: "ar",
        showTrigger: new TimestampTriggerCtor(fireAt),
      } as NotificationOptions);
      return recordTest({ kind: "scheduled", at, mode: "system", ok: true,
        detail: `جُدول عند النظام بعد ${delaySeconds} ثانية — أغلق التطبيق وانتظر وصوله.` });
    } catch { /* سقوط للمؤقّت الداخلي مع التصريح */ }
  }
  window.setTimeout(() => { void sendTestNotification(); }, delaySeconds * 1000);
  return recordTest({ kind: "scheduled", at, mode: "in-page-timer", ok: true,
    detail: `هذا الجهاز/المتصفح لا يدعم الجدولة عند النظام، فالتنبيه مؤقّت داخل الصفحة بعد ${delaySeconds} ثانية ويعمل فقط ما دام التطبيق مفتوحاً — الجدولة والتطبيق مغلق للنسخة الأصلية.` });
}
