/* لوحة محرك الخلفية في الإعدادات: فحص فعلي لقدرات هذا الجهاز،
   أزرار تعمل حقيقة (إذن، تخزين دائم، إشعار تجريبي، جدولة تجريبية)،
   وتصريح صريح بما هو للنسخة الأصلية فقط (تنبيه دقيق، استثناء
   بطارية، أذان مجدول والتطبيق مغلق وبعد إعادة التشغيل) حتى صدور
   ملف التثبيت الأصلي وتجربته على جهاز حقيقي. */
import { useEffect, useState } from "react";
import {
  AlarmClock, BatteryCharging, Bell, BellRing, CalendarClock, Database,
  Monitor, RefreshCw, Send, ShieldCheck, Smartphone,
} from "lucide-react";
import {
  lastBackgroundTest, probeBackgroundEngine, requestBackgroundPermissions,
  requestBatteryExemption, requestPersistentStorage, scheduleTestNotification,
  sendTestNotification, type BgProbe, type BgTestRecord,
} from "./background";

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function fmtBytes(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "غير معروف";
  if (n < 1024) return `${n} بايت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} ك.ب`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} م.ب`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} ج.ب`;
}

function Row({ label, hint, badge, tone }: {
  label: string; hint?: string; badge: string; tone: "ok" | "warn" | "dim" | "danger";
}) {
  const cls = tone === "ok" ? "b-ok" : tone === "warn" ? "b-warn" : tone === "danger" ? "b-danger" : "b-dim";
  return (
    <div className="flex items-start justify-between gap-3 bg-white border border-[#DCE4DE] rounded-2xl px-4 py-3">
      <span className="min-w-0">
        <span className="font-bold text-[15px] block">{label}</span>
        {hint && <span className="block text-xs text-[#68766D] mt-0.5 leading-relaxed">{hint}</span>}
      </span>
      <span className={`badge ${cls} shrink-0`}>{badge}</span>
    </div>
  );
}

const PLATFORM_AR: Record<string, string> = {
  ios: "آيفون / آيباد (iOS)", android: "أندرويد", desktop: "كمبيوتر / لابتوب",
};

export function BackgroundEnginePanel({ toast }: Any) {
  const [probe, setProbe] = useState<BgProbe | null>(null);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState("");
  const [lastTest, setLastTest] = useState<BgTestRecord | null>(() => lastBackgroundTest());

  async function refresh() {
    try { setProbe(await probeBackgroundEngine()); } catch { setProbe(null); }
  }
  useEffect(() => { void refresh(); }, []);

  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key); setResult("");
    try {
      const msg = await fn();
      setResult(msg);
      toast(msg);
    } catch {
      const msg = "تعذّر تنفيذ الطلب على هذا الجهاز — أعد الفحص وحاول مرة أخرى.";
      setResult(msg); toast(msg);
    }
    setLastTest(lastBackgroundTest());
    await refresh();
    setBusy("");
  }

  const p = probe;
  const perm = p?.permission || "unsupported";
  const nativePresent = !!p?.native.present;

  return (
    <section className="space-y-4">
      <div className="card3d p-5 sm:p-6">
        <h3 className="font-bold text-xl flex items-center gap-2">
          <BellRing size={21} className="text-[#0B5C46]" /> محرك الخلفية على هذا الجهاز
        </h3>
        <p className="text-sm text-[#68766D] mt-1 leading-relaxed">
          فحص فعلي الآن لقدرات هذا الجهاز، وأزرار تجربة حقيقية. ما يعمل في نسخة الويب يُعرض
          كمفعّل، وما هو للنسخة الأصلية فقط يُصرَّح به ولا يُدّعى قبل صدور ملف تثبيتها وتجربته.
        </p>
        <p className="text-sm font-semibold mt-3">
          {p
            ? `${PLATFORM_AR[p.platform] || p.platform}${p.isTablet ? " — تابلت" : ""} · ${p.standalone ? "يعمل الآن كتطبيق مثبّت" : "يعمل الآن داخل المتصفح"}${p.embedded ? " · داخل إطار مضمّن" : ""} · ${p.online ? "متصل" : "دون اتصال"}`
            : "جارٍ فحص الجهاز…"}
        </p>

        {p && (
          <div className="grid sm:grid-cols-2 gap-2.5 mt-4">
            <Row label="إذن الإشعارات"
              hint="لتنبيهات الطلبات والدفعات والتطبيق في الخلفية"
              badge={perm === "granted" ? "ممنوح" : perm === "denied" ? "مرفوض" : perm === "unsupported" ? "غير مدعوم هنا" : "لم يُطلب بعد"}
              tone={perm === "granted" ? "ok" : perm === "denied" ? "danger" : "warn"} />
            <Row label="التثبيت كتطبيق على الجهاز"
              hint={p.standalone ? "مثبّت ويعمل بشاشته الكاملة" : "من زر التثبيت في شاشة الدخول"}
              badge={p.standalone ? "مثبّت" : "غير مثبّت"} tone={p.standalone ? "ok" : "warn"} />
            <Row label="عامل الخدمة (العمل دون نت والإشعارات)"
              hint={p.serviceWorkerActive ? "مسجّل ونشط على هذا الجهاز" : "غير نشط هنا — ينشط في النسخة المنشورة المثبّتة"}
              badge={p.serviceWorkerActive ? "نشط" : p.serviceWorkerSupported ? "غير نشط" : "غير مدعوم"}
              tone={p.serviceWorkerActive ? "ok" : "warn"} />
            <Row label="إشعارات Push عند إغلاق التطبيق"
              hint="تتطلب خدمة Push على الخادم في النسخة المنشورة، أو النسخة الأصلية"
              badge={p.pushSupported ? "الجهاز يدعمها" : "غير مدعومة هنا"}
              tone={p.pushSupported ? "warn" : "dim"} />
            <Row label="تنبيه مجدول عند النظام"
              hint={nativePresent
                ? "الغلاف الأصلي متصل: الجدولة تنبيه دقيق عند النظام"
                : p.scheduledSupported
                  ? "هذا الجهاز يدعم جدولة الإشعار عند النظام من الويب"
                  : "هذا الجهاز/المتصفح لا يدعمها من الويب — للنسخة الأصلية"}
              badge={nativePresent || p.scheduledSupported ? "متاحة" : "للنسخة الأصلية"}
              tone={nativePresent || p.scheduledSupported ? "ok" : "dim"} />
            <Row label="المزامنة الخلفية"
              hint={p.periodicSyncSupported
                ? "مزامنة دورية خلفية مدعومة على هذا الجهاز"
                : p.backgroundSyncSupported
                  ? "مزامنة خلفية عند عودة الاتصال مدعومة"
                  : "المزامنة تعمل عند فتح التطبيق وعودة الاتصال"}
              badge={p.periodicSyncSupported || p.backgroundSyncSupported ? "مدعومة" : "عند الفتح"}
              tone={p.periodicSyncSupported || p.backgroundSyncSupported ? "ok" : "warn"} />
            <Row label="التخزين الدائم على الجهاز"
              hint={p.persisted
                ? `محمي من الحذف التلقائي · المستخدم ${fmtBytes(p.storageUsage)} من ${fmtBytes(p.storageQuota)}`
                : p.persistentStorageSupported
                  ? "فعّله حتى لا يحذف النظام بيانات الجهاز عند ضيق المساحة"
                  : "هذا المتصفح لا يدعم طلب التخزين الدائم"}
              badge={p.persisted ? "مفعّل" : p.persistentStorageSupported ? "غير مفعّل" : "غير مدعوم"}
              tone={p.persisted ? "ok" : "warn"} />
            <Row label="الغلاف الأصلي (أندرويد / iOS / ويندوز)"
              hint={nativePresent
                ? `متصل الآن${p.native.platform ? ` — ${p.native.platform}` : ""}: أزرار الأذونات والجدولة تصل للنظام مباشرة`
                : "لم يصدر ملف تثبيته بعد — هذه نسخة الويب"}
              badge={nativePresent ? "متصل" : "لم يصدر بعد"} tone={nativePresent ? "ok" : "dim"} />
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-2.5 mt-4">
          <button type="button" className="btn btn-ink" disabled={busy !== "" || perm === "granted"}
            aria-label="طلب إذن الإشعارات والتنبيه الدقيق"
            onClick={() => act("perm", async () => {
              const r = await requestBackgroundPermissions();
              return r === "granted" ? "تم منح إذن الإشعارات على هذا الجهاز"
                : r === "native-requested" ? "أُرسل طلب الأذونات للنظام عبر الغلاف الأصلي — وافق على نوافذ النظام"
                : r === "unsupported" ? "هذا المتصفح/الإطار لا يدعم إذن الإشعارات هنا — جرّب النسخة المثبّتة على الجهاز"
                : "لم يُمنح إذن الإشعارات — فعّله من إعدادات الجهاز إن رغبت";
            })}>
            <Bell size={17} /> {perm === "granted" ? "إذن الإشعارات ممنوح" : "طلب إذن الإشعارات"}
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy !== "" || !p?.persistentStorageSupported || !!p?.persisted}
            aria-label="تفعيل التخزين الدائم على الجهاز"
            onClick={() => act("persist", async () => {
              const r = await requestPersistentStorage();
              return r === true ? "فُعّل التخزين الدائم — بيانات الجهاز محمية من الحذف التلقائي"
                : r === false ? "رفض النظام التخزين الدائم الآن — يمنحه عادة بعد التثبيت وكثرة الاستخدام"
                : "هذا المتصفح لا يدعم التخزين الدائم";
            })}>
            <Database size={17} /> {p?.persisted ? "التخزين الدائم مفعّل" : "تفعيل التخزين الدائم"}
          </button>
          <button type="button" className="btn btn-gold" disabled={busy !== ""}
            aria-label="إرسال إشعار تجريبي الآن"
            onClick={() => act("instant", async () => (await sendTestNotification()).detail)}>
            <Send size={17} /> إشعار تجريبي الآن
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy !== ""}
            aria-label="جدولة تنبيه تجريبي بعد دقيقة"
            onClick={() => act("scheduled", async () => (await scheduleTestNotification(60)).detail)}>
            <CalendarClock size={17} /> تنبيه مجدول بعد دقيقة
          </button>
          {nativePresent && (
            <button type="button" className="btn btn-ghost" disabled={busy !== ""}
              aria-label="طلب استثناء البطارية من النظام"
              onClick={() => act("battery", async () =>
                (await requestBatteryExemption())
                  ? "أُرسل طلب استثناء البطارية للنظام — وافق عليه في نافذة النظام"
                  : "تعذّر إرسال طلب استثناء البطارية عبر الغلاف الأصلي")}>
              <BatteryCharging size={17} /> طلب استثناء البطارية
            </button>
          )}
          <button type="button" className="btn btn-ghost" disabled={busy !== ""}
            aria-label="إعادة فحص قدرات الجهاز"
            onClick={() => act("probe", async () => "أُعيد فحص قدرات هذا الجهاز — النتائج أعلاه محدّثة الآن")}>
            <RefreshCw size={17} /> إعادة فحص الجهاز
          </button>
        </div>

        <div aria-live="polite">
          {result && (
            <p className="bg-[#EFF3F0] border border-[#DCE4DE] rounded-2xl px-4 py-3 text-sm font-semibold mt-4 leading-relaxed">{result}</p>
          )}
          {lastTest && (
            <p className="text-xs text-[#68766D] mt-3 leading-relaxed">
              آخر تجربة على هذا الجهاز: {lastTest.kind === "scheduled" ? "تنبيه مجدول" : "إشعار فوري"} ·{" "}
              {new Date(lastTest.at).toLocaleString("ar-SA")} · {lastTest.ok ? "نُفّذت" : "لم تُنفّذ"} — {lastTest.detail}
            </p>
          )}
        </div>
      </div>

      <div className="card3d p-5 sm:p-6">
        <h3 className="font-bold text-xl flex items-center gap-2">
          <AlarmClock size={21} className="text-[#0B5C46]" /> النسخة الأصلية ومحرك خلفيتها
        </h3>
        <p className="text-sm text-[#4A5A51] mt-1 leading-relaxed">
          الأولوية المعلنة للنسخة الأصلية هي محرك الخلفية: إذن إشعارات، تنبيه دقيق مجدول عند
          النظام، واستثناء بطارية، حتى يشتغل التنبيه — ومنه الأذان المجدول — والتطبيق مغلق
          تماماً وبعد إعادة تشغيل الجهاز. هذه القدرات لا يملكها المتصفح، ولا تُعتبر مفعّلة
          إلا بعد صدور ملف التثبيت الأصلي وتجربته على جهاز حقيقي (إغلاق كامل، قفل شاشة،
          توفير بطارية، إعادة تشغيل، دون نت).
        </p>
        <div className="grid sm:grid-cols-3 gap-2.5 mt-4">
          <div className="bg-white border border-[#DCE4DE] rounded-2xl px-4 py-3">
            <p className="font-bold flex items-center gap-2"><Smartphone size={17} className="text-[#0B5C46]" /> أندرويد</p>
            <p className="text-[13px] text-[#4A5A51] mt-1 leading-relaxed">
              إذن إشعارات + تنبيه دقيق + استثناء بطارية + إعادة جدولة بعد إعادة التشغيل.
            </p>
            <span className="badge b-dim mt-2">{nativePresent && p?.platform === "android" ? "متصل على هذا الجهاز" : "ملف التثبيت لم يصدر بعد"}</span>
          </div>
          <div className="bg-white border border-[#DCE4DE] rounded-2xl px-4 py-3">
            <p className="font-bold flex items-center gap-2"><Smartphone size={17} className="text-[#0B5C46]" /> iOS</p>
            <p className="text-[13px] text-[#4A5A51] mt-1 leading-relaxed">
              إشعارات محلية مجدولة عند النظام بحدود آبل للصوت والعدد — لا استثناء بطارية في iOS.
            </p>
            <span className="badge b-dim mt-2">{nativePresent && p?.platform === "ios" ? "متصل على هذا الجهاز" : "ملف التثبيت لم يصدر بعد"}</span>
          </div>
          <div className="bg-white border border-[#DCE4DE] rounded-2xl px-4 py-3">
            <p className="font-bold flex items-center gap-2"><Monitor size={17} className="text-[#0B5C46]" /> ويندوز</p>
            <p className="text-[13px] text-[#4A5A51] mt-1 leading-relaxed">
              إشعارات نظام مجدولة تعمل والتطبيق مغلق، ضمن إعدادات إشعارات ويندوز.
            </p>
            <span className="badge b-dim mt-2">{nativePresent && p?.platform === "desktop" ? "متصل على هذا الجهاز" : "ملف التثبيت لم يصدر بعد"}</span>
          </div>
        </div>

        <div className="border-t border-[#DCE4DE] pt-4 mt-4">
          <p className="font-bold text-[15px] flex items-center gap-2">
            <ShieldCheck size={17} className="text-[#0B5C46]" /> ما تقدر تفعّله الآن على هذا الجهاز
          </p>
          <ul className="text-sm text-[#4A5A51] leading-relaxed mt-2 space-y-1.5 list-disc ps-5">
            {p?.platform === "android" && (
              <li>استثناء البطارية للنسخة المثبّتة: إعدادات الهاتف ← التطبيقات ← خميلة (أو المتصفح) ← البطارية ← «غير مقيد»، حتى لا يوقف النظام تنبيهاتها في الخلفية.</li>
            )}
            {p?.platform === "ios" && (
              <li>في iOS لا يوجد استثناء بطارية: فعّل إشعارات خميلة من الإعدادات ← الإشعارات، و«تحديث التطبيقات في الخلفية» من الإعدادات ← عام.</li>
            )}
            {p?.platform === "desktop" && (
              <li>في ويندوز: الإعدادات ← النظام ← الإشعارات، واسمح بإشعارات خميلة/المتصفح حتى تصل والتطبيق في الخلفية.</li>
            )}
            <li>امنح إذن الإشعارات وفعّل التخزين الدائم من الأزرار أعلاه، ثم جرّب «تنبيه مجدول بعد دقيقة» وأغلق التطبيق لترى بنفسك ما يصلك على هذا الجهاز.</li>
            <li>الأذان المجدول عند النظام والتطبيق مغلق وبعد إعادة التشغيل يبقى قدرة النسخة الأصلية وحدها — لا تعتمد على نسخة الويب له حتى صدور ملف التثبيت وتجربته.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
