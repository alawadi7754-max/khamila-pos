/* تثبيت خميلة على الجهاز من زر شاشة تسجيل الدخول:
   - أندرويد/تابلت/لابتوب/كمبيوتر (كروم وإيدج وسامسونج): حدث
     beforeinstallprompt يُلتقط من أول لحظة ويُستدعى عند ضغط الزر
     فيظهر تثبيت النظام الحقيقي.
   - آيفون/آيباد: سفاري لا يعرض حدث تثبيت، فالزر يعرض خطوات
     «المشاركة ← إضافة إلى الشاشة الرئيسية» الدقيقة للجهاز.
   - داخل إطار مضمّن (مثل تطبيق Muse): التثبيت يكون من متصفح
     الجهاز على رابط التطبيق، والزر يرشد لذلك.
   طبقة تثبيت فقط: لا تمس البيانات ولا الجلسة ولا المزامنة. */

export type InstallPlatform = "ios" | "android" | "desktop";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string; platform?: string }>;
};

let deferred: BeforeInstallPromptEvent | null = null;
let started = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((cb) => { try { cb(); } catch { /* ignore */ } });
}

function adoptFromWindow() {
  const w = window as unknown as { __khDeferredInstallPrompt?: BeforeInstallPromptEvent | null };
  if (!deferred && w.__khDeferredInstallPrompt) {
    deferred = w.__khDeferredInstallPrompt;
    notify();
  }
}

/* يُستدعى مرة واحدة عند تحميل التطبيق حتى لا يفوتنا حدث التثبيت
   أثناء شاشة الافتتاح قبل ظهور زر الدخول. */
export function initInstallCapture() {
  if (started || typeof window === "undefined") return;
  started = true;
  adoptFromWindow();
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  /* install.js في النسخة المنشورة يلتقط الحدث قبل تحميل التطبيق */
  window.addEventListener("kh-install-prompt-ready", adoptFromWindow);
  window.addEventListener("appinstalled", () => {
    deferred = null;
    const w = window as unknown as { __khDeferredInstallPrompt?: unknown };
    w.__khDeferredInstallPrompt = null;
    notify();
  });
}

export function subscribeInstall(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  if (typeof window !== "undefined") adoptFromWindow();
  return deferred;
}

export function clearDeferredInstallPrompt() {
  deferred = null;
  if (typeof window !== "undefined") {
    (window as unknown as { __khDeferredInstallPrompt?: unknown }).__khDeferredInstallPrompt = null;
  }
  notify();
}

/* يعمل الآن كتطبيق مثبّت (شاشة كاملة بأيقونة) لا كصفحة متصفح */
export function isStandaloneApp(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
    if (window.matchMedia("(display-mode: window-controls-overlay)").matches) return true;
    if (window.matchMedia("(display-mode: minimal-ui)").matches) return true;
  } catch { /* ignore */ }
  return (window.navigator as unknown as { standalone?: boolean }).standalone === true;
}

export interface InstallEnv {
  platform: InstallPlatform;
  isTablet: boolean;
  isSafari: boolean;
  isFirefox: boolean;
  embedded: boolean;
}

export function installEnv(): InstallEnv {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const touchMac = typeof navigator !== "undefined"
    && navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  const isIPad = /ipad/i.test(ua) || touchMac;
  const isIPhone = /iphone|ipod/i.test(ua);
  const isAndroid = /android/i.test(ua);
  const platform: InstallPlatform = (isIPad || isIPhone) ? "ios" : isAndroid ? "android" : "desktop";
  const isTablet = isIPad || (isAndroid && !/mobile/i.test(ua));
  const isSafari = /safari/i.test(ua) && !/chrome|chromium|crios|fxios|edgios|android/i.test(ua);
  const isFirefox = /firefox|fxios/i.test(ua);
  let embedded = false;
  try { embedded = window.self !== window.top; } catch { embedded = true; }
  return { platform, isTablet, isSafari, isFirefox, embedded };
}
