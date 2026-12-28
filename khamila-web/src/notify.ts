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

/* إشعار محلي عند وصول تنبيه والتطبيق في الخلفية (بعد منح الإذن):
   عبر عامل الخدمة إن وُجد تسجيله (يظهر والتطبيق في الخلفية)، وإلا
   إشعار متصفح مباشر. هذا ليس Web Push ولا تنبيهاً دقيقاً عند النظام:
   لا يصل والتطبيق مغلق تماماً — تلك قدرة خدمة Push على الخادم في
   النسخة المنشورة أو الغلاف الأصلي (انظر background.ts). */
export function showBrowserNotification(title: string, body: string): boolean {
  if (notificationPermission() !== "granted") return false;
  const opts = { body, tag: "khamila-admin", dir: "rtl", lang: "ar" } as NotificationOptions;
  const direct = (): boolean => {
    try {
      const n = new Notification(title, opts);
      n.onclick = () => { try { window.focus(); n.close(); } catch { /* ignore */ } };
      return true;
    } catch { return false; }
  };
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.getRegistration()
      .then(async (reg) => {
        if (reg) await reg.showNotification(title, opts);
        else direct();
      })
      .catch(() => { direct(); });
    return true;
  }
  return direct();
}
