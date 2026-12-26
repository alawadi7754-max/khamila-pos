/* تنبيهات الأدمن: صوت داخل التطبيق عند وصول طلب/دفعة متجر (محرك الأصوات
   الفاخر في sounds.ts بأسلوب يختاره المستخدم من الإعدادات)، وإشعار متصفح
   عند منح الإذن. إشعارات Push عند إغلاق التطبيق تتطلب نشراً عاماً HTTPS
   وخدمة Push على الخادم (مفاتيح VAPID) — لا تُدّعى قبل توفرها. */
import { playNotificationSound as playSound, unlockAudio, type SoundCfg } from "./sounds";

export function unlockNotificationAudio() {
  return unlockAudio();
}

export function playNotificationSound(cfg?: Partial<SoundCfg>): boolean {
  return playSound(cfg);
}

export function browserNotificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}
export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
export function notificationPermission(): string {
  if (!browserNotificationsSupported()) return "unsupported";
  try { return Notification.permission; } catch { return "unsupported"; }
}
export async function requestNotificationPermission(): Promise<string> {
  if (!browserNotificationsSupported()) return "unsupported";
  try { return await Notification.requestPermission(); } catch { return "denied"; }
}

/* إشعار متصفح محلي عند وصول تنبيه والتطبيق في الخلفية (بعد منح الإذن).
   هذا ليس Web Push: لا يصل والتطبيق مغلق تماماً قبل النشر العام وخدمة Push. */
export function showBrowserNotification(title: string, body: string): boolean {
  if (notificationPermission() !== "granted") return false;
  try {
    const n = new Notification(title, { body, tag: "khamila-admin", dir: "rtl", lang: "ar" } as NotificationOptions);
    n.onclick = () => { try { window.focus(); n.close(); } catch { /* ignore */ } };
    return true;
  } catch { return false; }
}
