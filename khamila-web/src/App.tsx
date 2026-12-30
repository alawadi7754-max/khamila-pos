import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import {
  api, listOutbox, listFailedOps, syncOutbox, scheduleSync, retryFailedOps, discardOp, getSyncStatus, clearSyncAuth,
  getLocalState, loadLocalState, setServerState, getPortalState, loadPortalState, setPortalServerState
} from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { type Any, fmt, dateAr, TYPE_AR, PROD_AR, PAY_AR, Modal, Logo, QrImg, invoiceCfg, sizeForType, MEASURE_FIELDS, MeasureDiagram, MeasureField, Field, NeutralChips, neutralChipCls, PrintDot, CustomFields, KLOSH_OPTIONS, kloshLabel, scannerCfg, scanFeedback, normalizeDigits, photoForAi } from "./ui";
import { Cashier, InvoiceDetail, InvoicePrint, ScanModal, trackingUrl, whatsappLink, openTrackingWhatsapp, enqueueInvoicePrint, PrintQueueBadge } from "./forms";
import { WholesaleSection } from "./wholesale";
import { printerConnected, printViaBluetooth, escposForInvoice, onBleScan, ensurePrinterConnected } from "./bluetooth";
import { printCfg } from "./ui";
import {
  Dashboard, WalletSection, Orders, Stores, Inventory, Expenses, Staff, Suppliers, Closing,
  Reports, GlobalSearch, AiAssistant, SettingsSection, WorkersSection, computeAlerts, computeNotifications,
} from "./sections";
import {
  Home, ReceiptText, Wallet, ClipboardList, Store, Boxes, WalletCards, Users, Truck,
  LockKeyhole, BarChart3, Search, Settings as SettingsIcon, Sparkles, Menu, X, LogOut,
  Eye, EyeOff, Camera, Wifi, WifiOff, MessageCircle, Printer, Plus, ScanBarcode, Bell, PackageCheck, CheckCircle2, Pencil, Trash2, Lock, Volume2, VolumeX, ChevronRight, ChevronLeft, ClipboardList as OrdersIcon, WalletCards as PayIcon, Shirt, Download, Share,
} from "lucide-react";
import { initInstallCapture, subscribeInstall, getDeferredInstallPrompt, clearDeferredInstallPrompt, isStandaloneApp, installEnv } from "./install";
import loginAbayaImg from "./assets/login-abaya.jpg";
import splashVideoUrl from "./assets/splash.mp4";
import splashPortraitUrl from "./assets/splash-portrait.mp4";
import { hasOfflineCred, saveOfflineCred, verifyOffline, hasPortalCred, savePortalCred, verifyPortalOffline } from "./offline";
import { playNotificationSound, unlockNotificationAudio, showBrowserNotification } from "./notify";
import { loadSoundCfg, storeSoundCfg, playIntroSound, stopIntroSound, normalizeSoundCfg, preloadIntroSound } from "./sounds";
const FIELDS = actionFields<typeof Actions>();

const errMsg = (e: Any) => {
  const m = String(e?.message || "");
  // قرار نهائي: لا رسالة انتهاء جلسة أبداً — أي صياغة قديمة من خادم لم يُحدَّث
  // بعد تُستبدل هنا قبل أن تصل الشاشة.
  if (/انتهت\s+جل/.test(m)) return "تعذّر إتمام الطلب على الخادم الآن — عملك محفوظ على الجهاز، واصل العمل وستُزامَن العمليات تلقائياً.";
  return m || "حدث خطأ غير متوقع";
};

/* منع نسخ الثيم وعناصر التطبيق بالضغط المطول أو الزر الأيمن:
   لا قائمة نسخ/مشاركة على الواجهة والصور والبطاقات. الاستثناء
   الوحيد: حقول الإدخال (لصق كلام منسوخ من تطبيق آخر داخل الطلب،
   ونسخ ما كُتب فيها) والوصف المسجل المعروض (.kh-copyable) فيقدر
   المدير أو المتجر نسخه. التحديد نفسه ممنوع في theme.css. */
function useCopyGuard() {
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], .kh-copyable')) return;
      e.preventDefault();
    };
    document.addEventListener("contextmenu", handler);
    return () => document.removeEventListener("contextmenu", handler);
  }, []);
}

/* طباعة تلقائية لفاتورة متجر محفوظة للتو: تدخل الطابور الخلفي فوراً دون
   عرض الفاتورة، وتُحرَّر الواجهة في نفس اللحظة لفاتورة تالية */
function StoreAutoPrint({ invoice, state, userId, toast, clear, onNeedPrinter }: Any) {
  const sentRef = useRef<string>("");
  useEffect(() => {
    if (!invoice || invoice.type !== "store") return;
    const key = `${invoice.id}:${invoice.number}`;
    if (sentRef.current === key) return;
    sentRef.current = key;
    enqueueInvoicePrint({ state, inv: invoice, userId, toast, onNeedPrinter });
    clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id, invoice?.number]);
  return null;
}

// شاشة بداية سينمائية: فيديو مُعدّ مسبقاً (يُسقط ملفه في assets/splash.mp4 أو .webm)
// ماكينة تطريز حقيقية تطرّز KH بخيط ذهبي على كريب أسود مع صوت سينمائي — 5-6 ثوانٍ،
// بلا زر تخطي، مرة واحدة عند فتح التطبيق، ثم انحلال سلس إلى تسجيل الدخول.
// الفيديو النهائي: ماكينة تطريز صناعية تطرّز KH على كريب أسود مع صوت سينمائي (6 ثوانٍ).

function Splash({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [soundOn, setSoundOn] = useState(() => loadSoundCfg().introEnabled);
  const [soundLive, setSoundLive] = useState(false);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;
  const soundLiveRef = useRef(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const doneRef = useRef(false);
  const capRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // عمودي للجوال (9:16) وأفقي للشاشات العريضة — ملء الشاشة كاملة بلا أشرطة
  const portrait = typeof window !== "undefined" && window.innerHeight >= window.innerWidth;
  const src = portrait ? splashPortraitUrl : splashVideoUrl;
  /* بلا بوستر/صورة قبل الفيديو: البداية فيديو الافتتاح مباشرة ثم الدخول */

  useEffect(() => {
    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      // الصوت لا يتجاوز المقدمة أبداً حتى لا يصل متأخراً إلى شاشة الدخول
      const wasLive = soundLiveRef.current;
      if (wasLive) { stopIntroSound(); soundLiveRef.current = false; }
      // إن منع المتصفح الصوت ولم يلمس المستخدم الشاشة أثناء المقدمة،
      // يُشغَّل صوت المقدمة عند أول لمسة/ضغطة في شاشة الدخول
      if (soundOnRef.current && !wasLive) {
        try { sessionStorage.setItem("khamila-intro-audio-pending", "1"); } catch { /* ignore */ }
      }
      setLeaving(true);
      setTimeout(onDone, 650);
    };
    (window as Any).__khSplashFinish = finish;
    (window as Any).__khSplashExtendCap = (ms: number) => {
      if (capRef.current) clearTimeout(capRef.current);
      capRef.current = setTimeout(finish, ms);
    };
    // مراقب صارم: لا إطار معلّق أبداً — إن لم يتقدم الفيديو من أول لحظة
    // أو تجمّد أثناء التشغيل ننحلّ إلى الدخول بدل الانتظار
    capRef.current = setTimeout(finish, 7200);
    let lastT = -1, lastProgressAt = Date.now();
    const watchdog = setInterval(() => {
      const v = videoRef.current;
      if (!v || doneRef.current) return;
      if (v.ended) { finish(); return; }
      if (Math.abs(v.currentTime - lastT) > 0.02) {
        lastT = v.currentTime;
        lastProgressAt = Date.now();
      } else if (Date.now() - lastProgressAt > (lastT <= 0 ? 1800 : 1300)) {
        finish(); // لم يبدأ أو تجمّد: انحلال فوري للدخول
      }
    }, 250);
    return () => {
      if (capRef.current) clearTimeout(capRef.current);
      clearInterval(watchdog);
    };
  }, [onDone]);

  // الصوت والفيديو يبدآن معاً: لا صوت قبل أول إطار متحرك فعلياً،
  // وإن احتاج الصوت لمسةً نعيد الفيديو من الصفر مع الصوت في نفس اللحظة
  useEffect(() => {
    const v = videoRef.current;
    if (!v || videoFailed) return;
    v.muted = true;
    let audioStarted = false;
    preloadIntroSound();
    const startAudio = () => {
      if (audioStarted || doneRef.current || !soundOnRef.current) return;
      if (playIntroSound(undefined, v.currentTime)) {
        audioStarted = true;
        soundLiveRef.current = true;
        setSoundLive(true);
      }
    };
    const onPlaying = () => startAudio();
    v.addEventListener("playing", onPlaying);
    void v.play().catch(() => { /* المراقب ينقل للدخول مباشرة */ });
    const unlock = () => {
      if (!soundOnRef.current || soundLiveRef.current || doneRef.current) return;
      // إعادة متزامنة: الفيديو والصوت من الصفر معاً بدل صوت متأخر عن الصورة
      try { v.currentTime = 0; } catch { /* ignore */ }
      void v.play().catch(() => { /* ignore */ });
      startAudio();
      if (soundLiveRef.current) (window as Any).__khSplashExtendCap?.(7200);
    };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("touchstart", unlock, { capture: true, passive: true });
    window.addEventListener("keydown", unlock, { capture: true });
    return () => {
      v.removeEventListener("playing", onPlaying);
      window.removeEventListener("pointerdown", unlock, { capture: true });
      window.removeEventListener("touchstart", unlock, { capture: true });
      window.removeEventListener("keydown", unlock, { capture: true });
    };
  }, [videoFailed]);

  const finishNow = () => (window as Any).__khSplashFinish?.();
  return (
    <div className={`fixed inset-0 z-[70] bg-black text-[#EFF3F0] overflow-hidden transition-opacity duration-[650ms] ${leaving ? "opacity-0" : "opacity-100"}`}
      style={{ width: "100dvw", height: "100dvh" }} role="status" aria-label="خميلة">
      <span className="sr-only">KHAMILA — Crafted for Excellence</span>
      {!videoFailed && (
        <video ref={videoRef} className="absolute inset-0 w-full h-full object-cover object-center" src={src}
          autoPlay muted playsInline preload="auto" disablePictureInPicture
          onEnded={finishNow}
          onError={() => { setVideoFailed(true); finishNow(); }} />
      )}
      <button type="button" aria-label={soundOn ? "كتم صوت المقدمة" : "تشغيل صوت المقدمة"}
        aria-pressed={soundOn}
        className="absolute bottom-safe-offset-6 left-5 z-10 w-11 h-11 grid place-items-center rounded-full bg-black/45 border border-white/30 text-white backdrop-blur"
        onClick={(e) => {
          e.stopPropagation();
          const next = !soundOn;
          setSoundOn(next);
          storeSoundCfg({ introEnabled: next });
          if (next) {
            const v = videoRef.current;
            if (v && !v.ended) { try { v.currentTime = 0; } catch { /* ignore */ } void v.play().catch(() => { /* ignore */ }); }
            if (playIntroSound()) { soundLiveRef.current = true; setSoundLive(true); (window as Any).__khSplashExtendCap?.(7200); }
          } else { stopIntroSound(); soundLiveRef.current = false; setSoundLive(false); }
        }}>
        {soundOn && soundLive ? <Volume2 size={19} /> : <VolumeX size={19} />}
      </button>
      {soundOn && !soundLive && (
        <span className="absolute bottom-safe-offset-6 left-[4.5rem] z-10 text-white/85 text-xs font-semibold bg-black/40 border border-white/20 rounded-full px-3 py-2 backdrop-blur">
          المس الشاشة لتشغيل الصوت
        </span>
      )}
    </div>
  );
}

/* صفحة متابعة العميل: حالة الطلب فقط — لا دخول فريق ولا أي صلاحية أخرى،
   حتى لو فُتح الرابط على جهاز مسجّل دخوله. الطلب يُحفظ على جهاز المشغل
   أولاً ثم يُزامَن، فالرابط قد يُفتح قبل وصوله الخادم بلحظات: نعيد
   المحاولة تلقائياً بدل إعلان «الرابط غير صحيح» من أول رد. */
const cleanTrackingToken = (raw: string) => {
  const m = String(raw || "").match(/[0-9a-f]{32}/i);
  return m ? m[0].toLowerCase() : String(raw || "").trim();
};
function TrackingView({ initialToken, onExit }: { initialToken: string; onExit?: () => void }) {
  const fromLink = !!cleanTrackingToken(initialToken);
  const [token, setToken] = useState(cleanTrackingToken(initialToken));
  const [submitted, setSubmitted] = useState(cleanTrackingToken(initialToken));
  const q = useQuery({
    queryKey: ["tracking", submitted],
    queryFn: () => api.getTracking({ token: submitted }),
    enabled: submitted.length >= 8,
    retry: 10,
    retryDelay: (attempt) => Math.min(2000 + attempt * 2000, 8000),
  });
  const t: Any = q.data;
  const checking = submitted.length >= 8 && !t && (q.isFetching || q.failureCount > 0) && !q.error;
  const steps = [
    { label: "تم تسجيل الطلب", done: !!t },
    { label: "قيد التنفيذ", done: !!t && !t.cancelled },
    { label: "جاهز للتسليم", done: t?.productionStatus === "ready" || t?.receiptStatus === "received" },
    { label: "تم الاستلام", done: t?.receiptStatus === "received" },
  ];
  return (
    <div className="min-h-dvh crepe text-[#EFF3F0] px-4 py-10">
      <div className="max-w-md mx-auto">
        <div className="flex justify-center"><Logo size={70} dark /></div>
        <h1 className="text-2xl font-bold text-center mt-5">متابعة طلبك في خميلة</h1>
        {!fromLink && (
          <>
            <p className="text-white/65 text-sm text-center mt-1">أدخل رمز المتابعة المطبوع على فاتورتك أو المرسل إليك عبر واتساب.</p>
            <form className="flex gap-2 mt-6" onSubmit={(e) => { e.preventDefault(); setSubmitted(cleanTrackingToken(token)); }}>
              <input {...FIELDS.getTracking.token} aria-label="رمز المتابعة" placeholder="رمز المتابعة" dir="ltr" className="text-left !bg-white/10 !border-white/25 !text-white placeholder:text-white/40"
                value={token} onChange={(e) => setToken(e.target.value)} />
              <button type="submit" className="btn btn-gold shrink-0">متابعة</button>
            </form>
          </>
        )}
        {checking && <p className="text-center text-white/70 mt-8">جارٍ جلب حالة طلبك… لحظات</p>}
        {q.error && submitted && !t && (
          <div role="alert" className="mt-8 bg-red-500/15 border border-red-400/40 text-red-100 rounded-2xl p-4 text-center">
            <p>{errMsg(q.error)}</p>
            <button type="button" className="btn btn-gold mt-4" onClick={() => void q.refetch()}>إعادة المحاولة</button>
          </div>
        )}
        {t && (
          <section className="glass !bg-white/95 text-[#0E1F18] rounded-3xl p-5 mt-6 fade-up">
            <div className="flex justify-between items-start">
              <div><p className="font-bold text-xl">{t.customerName}</p>
                <p className="text-sm text-[#68766D]">طلب <span className="num">{t.number}</span> · {TYPE_AR[t.type]}</p></div>
              {t.cancelled ? <span className="badge b-danger">ملغي</span> : <span className="badge b-gold">{t.receiptStatus === "received" ? "تم الاستلام" : PROD_AR[t.productionStatus]}</span>}
            </div>
            <ol className="mt-5 space-y-0">
              {steps.map((s, i) => (
                <li key={s.label} className="flex gap-3">
                  <span className="flex flex-col items-center">
                    <span className={`w-8 h-8 rounded-full grid place-items-center border-2 ${s.done ? "bg-[#0E1F18] text-[#BFD9CC] border-[#0E1F18]" : "bg-white text-[#C9BFA9] border-[#DCE4DE]"}`}>
                      {s.done ? <CheckCircle2 size={16} /> : <span className="num text-xs font-bold">{i + 1}</span>}
                    </span>
                    {i < steps.length - 1 && <span className={`w-0.5 h-7 ${steps[i + 1]?.done ? "bg-[#0B5C46]" : "bg-[#DCE4DE]"}`} />}
                  </span>
                  <span className={`pt-1 font-semibold ${s.done ? "" : "text-[#B7AE9C]"}`}>{s.label}</span>
                </li>
              ))}
            </ol>
            <dl className="stitch mt-2 pt-3 space-y-1.5 text-[15px]">
              <div className="flex justify-between"><dt className="text-[#68766D]">تاريخ التسجيل</dt><dd>{dateAr(t.createdAt)}</dd></div>
              {t.dueDate && <div className="flex justify-between"><dt className="text-[#68766D]">موعد التسليم المتوقع</dt><dd className="font-bold">{dateAr(t.dueDate)}</dd></div>}
              <div className="flex justify-between"><dt className="text-[#68766D]">حالة الدفع</dt><dd className="font-bold">{PAY_AR[t.paymentStatus]}</dd></div>
              {t.remaining !== null && t.remaining > 0 && <div className="flex justify-between"><dt className="text-[#68766D]">المبلغ المتبقي</dt><dd className="num font-bold">{fmt(t.remaining)}</dd></div>}
            </dl>
            {t.phone && <a className="btn btn-ink w-full mt-4" href={`https://wa.me/${String(t.phone).replace(/[^\d]/g, "").replace(/^0/, "966")}`} target="_blank" rel="noreferrer">
              <MessageCircle size={18} /> تواصل مع المشغل واتساب</a>}
          </section>
        )}
        {!fromLink && onExit && (
          <button type="button" onClick={onExit} className="btn w-full mt-6 bg-white/10 border border-white/25 text-white">رجوع لتسجيل الدخول</button>
        )}
      </div>
    </div>
  );
}
/* بوابة طلبات المتجر: موديلاتها فقط، تسجل طلبها بنفسها فيصل الأدمن جاهزاً للطباعة.
   قبل الطباعة تقدر تعدّل/تحذف طلبها، وبعد طباعة الأدمن يُقفل (نقطة خضراء). */
/* قسم العمال بدخول الرمز الخاص: الموديلات بصورتها وبياناتها للقراءة فقط */
function WorkerView({ token, onExit }: Any) {
  const [data, setData] = useState<Any>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try { setData(await api.workerState({ token })); setError(""); }
    catch (e) { setError(errMsg(e)); }
    setBusy(false);
  };
  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [token]);
  return (
    <div className="min-h-dvh">
      <SafeAreaTopScrim />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-10">
        <div className="flex items-center justify-between gap-3 mb-2">
          <span className="badge b-ink">قسم العمال — مرجع الموديلات</span>
          <span className="flex gap-2">
            <button type="button" className="btn btn-ghost !min-h-[42px]" disabled={busy} onClick={() => void load()}>
              {busy ? "جارٍ التحديث…" : "تحديث"}
            </button>
            <button type="button" className="btn btn-ink !min-h-[42px]" onClick={onExit}><LogOut size={16} /> خروج</button>
          </span>
        </div>
        {error && !data
          ? <section className="card3d p-6 mt-6 text-center">
              <p className="font-bold text-lg">{error}</p>
              <button type="button" className="btn btn-gold mt-4" onClick={onExit}>العودة لتسجيل الدخول</button>
            </section>
          : !data
            ? <p className="text-center text-[#68766D] py-16">جارٍ تحميل الموديلات…</p>
            : <WorkersSection c={{ state: { models: data.models || [], stores: data.stores || [], settings: {} },
                can: () => false, user: null, toast: () => {}, refresh: load }} />}
      </main>
    </div>
  );
}

/* خانة ربط سلة في بوابة المتجر: المتجر يربط حسابه في سلة بنفسه وبموافقته،
   وبعدها كل طلب يصله في سلة يتسجل تلقائياً فاتورة في خانته بكل مواصفاته. */
function SallaPortalView({ token, storeName, portalData }: { token: string; storeName: string; portalData: Any }) {
  const [status, setStatus] = useState<Any>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [mapChoice, setMapChoice] = useState<Any>({});
  async function load() {
    try { setStatus(await (api as Any).sallaPortalStatus({ token })); }
    catch (e) { setError(errMsg(e)); }
  }
  useEffect(() => { void load(); }, [token]);
  const conn = status?.connection || portalData?.salla || { status: "not_connected" };
  const connected = conn.status === "connected";
  async function connect() {
    setBusy("connect"); setError(""); setMsg("");
    try {
      const r: Any = await (api as Any).sallaConnectStart({ token });
      setMsg("سيفتح تصريح سلة الرسمي الآن — وافقي هناك بنفسك، وبعد الموافقة يرجع الربط لخانتك تلقائياً.");
      window.open(r.authorizeUrl, "_blank");
    } catch (e) { setError(errMsg(e)); }
    setBusy("");
  }
  async function syncNow() {
    setBusy("sync"); setError(""); setMsg("");
    try {
      const r: Any = await (api as Any).sallaSyncNow({ token });
      setMsg(r.created > 0
        ? `تمت المزامنة: سُجّل ${r.created} طلب جديد من سلة فواتير في خانة متجرك (${(r.numbers || []).join("، ")}).`
        : `تمت المزامنة: فُحص ${r.checked} طلب في سلة، وكلها مسجلة عندك أصلاً — لا طلب ضائع ولا مكرر.`);
      await load();
    } catch (e) { setError(errMsg(e)); }
    setBusy("");
  }
  async function disconnect() {
    setBusy("disconnect"); setError(""); setMsg("");
    try {
      await (api as Any).sallaDisconnect({ token });
      setConfirmDisconnect(false);
      setMsg("فُصل ربط سلة. طلباتك المسجلة وفواتيرها باقية كما هي، ولن تصل طلبات جديدة حتى تربطي من جديد.");
      await load();
    } catch (e) { setError(errMsg(e)); }
    setBusy("");
  }
  async function mapProduct(m: Any) {
    const modelId = Number(mapChoice[m.id] || 0);
    if (!modelId) { setError("اختاري الموديل المقابل لهذا المنتج أولاً"); return; }
    setBusy(`map-${m.id}`); setError(""); setMsg("");
    try {
      const r: Any = await (api as Any).sallaMapProduct({ token, mapId: m.id, modelId });
      setMsg(`رُبط منتج «${m.productName || m.sku}» بموديل «${r.modelName}»${r.repriced ? ` وسُعّرت ${r.repriced} فاتورة بانتظار الربط` : ""}. طلباته القادمة تُسجّل بهذا الموديل وسعره تلقائياً.`);
      await load();
    } catch (e) { setError(errMsg(e)); }
    setBusy("");
  }
  const unmapped = (status?.productMap || []).filter((m: Any) => !m.modelId);
  return (
    <section className="card3d p-4 sm:p-5 pb-12 mt-2 flex-1 min-h-0 overflow-y-auto fade-up" aria-label="ربط متجرك في سلة">
      <div className="ink-panel rounded-[22px] p-5">
        <p className="serif-latin text-[11px] tracking-[.34em] text-[#CBE0D4]">SALLA</p>
        <h2 className="font-bold text-2xl mt-1">ربط متجرك في سلة</h2>
        <p className="text-white/70 text-sm mt-1.5 leading-relaxed">
          اربطي حسابك في سلة بنفسك وبموافقتك أنت — لا يحتاج المشغل كلمة مرورك أبداً.
          بعد الربط، كل طلب يصلك في سلة يتسجل تلقائياً في خانة متجرك «{storeName}» فاتورة كاملة:
          المقاس والأزرار والطرحة وملاحظات العميلة وصورة الموديل واسمه ورقمه ورقم الطلب واسم العميلة وجوالها، كما وصلت في سلة تماماً.
        </p>
        <div className="flex flex-wrap gap-2 mt-4">
          {connected
            ? <span className="badge b-ok !text-sm !py-1.5">مربوط في سلة{conn.merchantName ? ` — ${conn.merchantName}` : ""}</span>
            : conn.status === "pending"
              ? <span className="badge b-warn !text-sm !py-1.5">بانتظار موافقتك في سلة</span>
              : <span className="badge b-dim !text-sm !py-1.5">غير مربوط بعد</span>}
          {status && <span className="badge b-gold !text-sm !py-1.5">{status.sallaOrdersCount} طلب من سلة مسجل</span>}
          {status?.needsReviewCount > 0 && <span className="badge b-danger !text-sm !py-1.5">{status.needsReviewCount} بانتظار ربط منتج بموديل</span>}
        </div>
        {conn.lastSyncAt && <p className="text-xs text-white/60 mt-2.5">آخر مزامنة: {dateAr(conn.lastSyncAt)}{conn.lastOrderAt ? ` · آخر طلب وصل: ${dateAr(conn.lastOrderAt)}` : ""}</p>}
        {conn.lastError && <p className="text-xs text-[#F2B8A0] mt-1.5">آخر تنبيه مزامنة: {conn.lastError}</p>}
      </div>

      {error && <p role="alert" className="mt-4 bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
      {msg && <p role="status" className="mt-4 bg-[#DFF0E4] text-[#1E7A52] rounded-xl px-3 py-2.5 text-sm font-semibold">{msg}</p>}

      {!connected && (
        <div className="mt-4 space-y-3">
          <ol className="space-y-2 text-[15px] leading-relaxed">
            <li><b>١.</b> اضغطي زر الربط بالأسفل، فيفتح تصريح سلة الرسمي.</li>
            <li><b>٢.</b> سجّلي دخولك في سلة ووافقي على الربط بنفسك — الموافقة موافقتك أنت.</li>
            <li><b>٣.</b> يرجع الربط تلقائياً لخانة متجرك هنا، وتبدأ طلبات سلة تتسجل فواتيرها وحدها دون أي إدخال يدوي.</li>
          </ol>
          <button type="button" className="btn btn-gold w-full !py-4 !text-lg" disabled={!!busy} onClick={connect}>
            {busy === "connect" ? "جارٍ تجهيز رابط الربط…" : "ربط متجري في سلة بنفسي"}
          </button>
          <button type="button" className="btn btn-ghost w-full" disabled={!!busy} onClick={load}>تحققي من حالة الربط</button>
          {!conn.appConfigured && (
            <p className="text-sm text-[#68766D] bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl p-3">
              الربط يُفعَّل من المشغل مرة واحدة. إن ضغطتِ الزر وظهر أن التفعيل لم يتم بعد، أخبري المشغل وسيربطك فور تفعيله — وبعدها الربط بيدك أنت.
            </p>
          )}
        </div>
      )}

      {connected && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" className="btn btn-gold !py-3.5" disabled={!!busy} onClick={syncNow}>
              {busy === "sync" ? "جارٍ المزامنة…" : "مزامنة طلبات سلة الآن"}
            </button>
            <button type="button" className="btn btn-ghost !py-3.5" disabled={!!busy} onClick={load}>تحديث الحالة</button>
          </div>
          <p className="text-sm text-[#68766D] leading-relaxed">
            الطلبات الجديدة تصل وحدها لحظة وصولها في سلة. زر المزامنة شبكة أمان إضافية:
            يفحص طلبات سلة ويسجّل أي طلب فات إشعاره، دون تكرار أي طلب مسجل.
          </p>
          {confirmDisconnect ? (
            <div className="flex flex-wrap items-center gap-2 bg-[#fbeae6] rounded-xl p-3">
              <span className="font-bold text-[#B3402E] flex-1">فصل ربط سلة؟ تتوقف الطلبات الجديدة وتبقى فواتيرك المسجلة.</span>
              <button type="button" className="btn btn-danger !min-h-[42px]" disabled={!!busy} onClick={disconnect}>نعم، افصلي الربط</button>
              <button type="button" className="btn btn-ghost !min-h-[42px]" disabled={!!busy} onClick={() => setConfirmDisconnect(false)}>تراجع</button>
            </div>
          ) : (
            <button type="button" className="btn btn-danger w-full" disabled={!!busy} onClick={() => setConfirmDisconnect(true)}>
              فصل ربط سلة
            </button>
          )}
        </div>
      )}

      {unmapped.length > 0 && (
        <div className="mt-6">
          <h3 className="font-bold text-lg">منتجات سلة بانتظار الربط بموديلاتك</h3>
          <p className="text-sm text-[#68766D] mt-1">طلبات هذه المنتجات مسجلة بمواصفاتها كاملة، وربطها بموديل يضبط سعر تنفيذها. الربط مرة واحدة فقط.</p>
          <ul className="space-y-2.5 mt-3">
            {unmapped.map((m: Any) => (
              <li key={m.id} className="rounded-2xl border border-[#DCE4DE] bg-[#FFFFFF] p-3.5">
                <p className="font-bold">{m.productName || "منتج سلة"}{m.sku ? <span className="num text-sm text-[#68766D]"> · {m.sku}</span> : null}</p>
                <div className="flex gap-2 mt-2.5">
                  <select aria-label={`اختيار موديل مقابل لمنتج ${m.productName || m.sku}`} className="flex-1 min-w-0"
                    value={mapChoice[m.id] || ""} onChange={(e) => setMapChoice({ ...mapChoice, [m.id]: e.target.value })}>
                    <option value="">اختاري الموديل…</option>
                    {(status.models || []).map((md: Any) => (
                      <option key={md.id} value={md.id}>{md.name}{md.sku ? ` (${md.sku})` : ""}</option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-ink shrink-0" disabled={busy === `map-${m.id}`} onClick={() => mapProduct(m)}>
                    اربطي
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {status?.recentOrders?.length > 0 && (
        <div className="mt-6">
          <h3 className="font-bold text-lg">أحدث طلبات سلة المسجلة في خانة متجرك</h3>
          <ul className="space-y-2.5 mt-3">
            {status.recentOrders.map((o: Any) => (
              <li key={o.id} className="card3d p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold">{o.customerName} <span className="num text-sm text-[#68766D]">{o.number}</span></p>
                    <p className="text-sm text-[#4A5A51]">{o.modelName} · طلب سلة <span className="num">{o.sallaReference}</span>{o.size ? ` · مقاس ${o.size}` : ""} · {dateAr(o.createdAt)}</p>
                  </div>
                  <span className="flex gap-1.5">
                    {o.cancelled ? <span className="badge b-danger">ملغي في سلة</span>
                      : o.printed ? <span className="badge b-ok">طُبعت</span> : <span className="badge b-danger">لم تُطبع</span>}
                    {o.needsReview && !o.cancelled && <span className="badge b-warn">بانتظار ربط منتج</span>}
                  </span>
                </div>
                {o.options?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {o.options.map((op: Any, i: number) => (
                      <span key={i} className="badge b-dim">{op.name}: {op.value}</span>
                    ))}
                  </div>
                )}
                {o.notes && <p className="kh-copyable text-sm bg-[#FFFFFF] rounded-xl p-2.5 mt-2"><b>ملاحظات العميلة:</b> {o.notes}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function StorePortalView({ token, storeName, onExit }: { token: string; storeName: string; onExit: () => void }) {
  const [, setLocalTick] = useState(0);
  useEffect(() => {
    const onLocal = () => setLocalTick((x) => x + 1);
    window.addEventListener("khamila-local-state", onLocal);
    window.addEventListener("khamila-outbox", onLocal);
    if (storeName) void loadPortalState(storeName);
    scheduleSync(400);
    return () => { window.removeEventListener("khamila-local-state", onLocal);
      window.removeEventListener("khamila-outbox", onLocal); };
  }, [storeName]);
  const realToken = !!token && !token.startsWith("offline");
  const q = useQuery({ queryKey: ["storePortal", token], queryFn: () => api.getStoreShare({ token }), retry: false,
    enabled: realToken,
    refetchInterval: () => (navigator.onLine && !document.hidden ? 30000 : false) });
  useEffect(() => { if (q.data && storeName) setPortalServerState(storeName, q.data); }, [q.data, storeName]);
  const d: Any = (storeName ? getPortalState(storeName) : null) || q.data;
  const [modelId, setModelId] = useState<number>(0);
  const [formOpen, setFormOpen] = useState(false); // خانة القياسات لا تظهر إلا بعد الضغط على موديل
  const [editId, setEditId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [measurements, setMeasurements] = useState<Any>({});
  const [veilType, setVeilType] = useState("طرحة سادة");
  const [buttons, setButtons] = useState(true);
  const [kloshChoice, setKloshChoice] = useState("");
  const [notes, setNotes] = useState("");
  const [customVals, setCustomVals] = useState<Any>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<Any>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [payMode, setPayMode] = useState<"full" | "custom">("full");
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("transfer");
  const [confirmPay, setConfirmPay] = useState(false);
  const [payDone, setPayDone] = useState<Any>(null);
  const payOpRef = useRef("");
  const [aiMsgs, setAiMsgs] = useState<Any[]>([{ role: "ai", text: "أنا مساعد خميلة الذكي في بوابتك. اسأليني أي سؤال دون حصر: طلباتك وحسابك وموديلاتك وربط سلة من بيانات متجرك، والمقاسات بالإنش، والقماش والقصّة، والتسويق وإدارة متجرك، أو أي موضوع آخر — وأحلّل صورة موديل ترسلينها. التقديرات أذكر أساسها وتُؤكَّد بالمقاس الفعلي." }]);
  const [aiInput, setAiInput] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPhoto, setAiPhoto] = useState<Any>(null);
  // كل خانة تفتح شاشة كاملة لحالها، ولا تظهر الخانات الباقية إلا بالرجوع خطوة للخلف
  const [view, setView] = useState<"home" | "ai" | "history" | "register" | "orders" | "pay" | "salla">("home");
  const viewRef = useRef(view); viewRef.current = view;
  function openView(v: typeof view) {
    setView(v); window.scrollTo({ top: 0 });
    try { window.history.pushState({ khPortal: v }, ""); } catch { /* ignore */ }
  }
  function goBack() {
    if (viewRef.current === "register" && formOpen) { setFormOpen(false); window.scrollTo({ top: 0 }); return; }
    setView("home"); window.scrollTo({ top: 0 });
  }
  useEffect(() => {
    const onPop = () => { if (viewRef.current !== "home") goBack(); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [formOpen]);
  const aiOpen = view === "ai";
  const historyOpen = view === "history";
  const ordersOpen = view === "orders";
  const payOpen = view === "pay";
  const [aiSizeOpen, setAiSizeOpen] = useState(false);
  const [aiHeight, setAiHeight] = useState("");
  const [aiWeight, setAiWeight] = useState("");
  async function askStoreAi(q: string) {
    const question = q.trim() || (aiPhoto ? "حلّل صورة هذا الموديل: ما القماش الأفضل له طايح أم واقف خفيف أم ثقيل مع أنواع محددة وبدائل، والقصّة والكلوش المناسب، وكمية القماش التقديرية، والإضافات والتطريز" : "");
    if (!question || aiBusy) return;
    setAiMsgs((x) => [...x, { role: "user", text: aiPhoto ? `صورة موديل — ${question}` : question }]);
    setAiInput(""); setAiBusy(true);
    try {
      const history = aiMsgs.slice(-8).map((m: Any) => ({ role: m.role, text: String(m.text || "").slice(0, 300) }));
      const r: Any = await (api as Any).storeAiAsk({ token, question, history,
        ...(aiPhoto ? { image: { dataBase64: aiPhoto.dataBase64, mimeType: aiPhoto.mimeType } } : {}) });
      setAiMsgs((x) => [...x, { role: "ai", text: r.answer, basis: r.basis, confidence: r.confidence }]);
      if (r.needsClearer) setAiMsgs((x) => [...x, { role: "ai", text: "الصورة/المعلومات غير كافية لحكم دقيق — أرسلي صورة أوضح من الأمام بإضاءة جيدة أو قياسات إضافية، وسأعيد التحليل دون تخمين." }]);
    } catch (e) { setAiMsgs((x) => [...x, { role: "ai", text: `تعذّر الوصول للمساعد: ${errMsg(e)}` }]); }
    setAiPhoto(null); setAiBusy(false);
  }
  function estimateStoreSize() {
    const rawH = Number(aiHeight), W = Number(aiWeight);
    // الطول بالإنش، ولو كُتب بالسنتيمتر (>90) يُحوَّل تلقائياً — النتائج كلها بالإنش
    const H = rawH > 90 ? rawH / 2.54 : rawH;
    if (!(H >= 36 && H <= 90) || !(W >= 15 && W <= 350)) {
      setAiMsgs((x) => [...x, { role: "ai", text: "أدخلي طولاً صحيحاً بالإنش (أو بالسنتيمتر وسأحوّله) ووزناً بالكيلو حتى لا أعطيك تقديراً خاطئاً." }]); return;
    }
    const bmi = W / Math.pow((H * 2.54) / 100, 2);
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const length = H - 9, shoulder = H * 0.235, sleeve = H * 0.36;
    const width = (52 + Math.max(0, bmi - 20) * 1.6) / 2.54;
    // مقاس رقمي زوجي ممتد بلا قيد: أصغر من 50 أو أكبر من 60 حسب الطول والوزن
    const size = Math.round(length / 2) * 2 + (width >= 27 ? 2 : 0);
    setAiMsgs((x) => [...x,
      { role: "user", text: `اقتراح مقاس: الطول ${r1(H)} إنش، الوزن ${W} كجم` },
      { role: "ai", confidence: "متوسطة",
        basis: `حساب ثابت بالإنش: طول العباية=الطول الكلي−9 إنش، المقاس الرقمي=طول العباية بالإنش مقرّباً لأقرب رقم زوجي (بلا قيد 50–60، يمتد أصغر وأكبر) مع +2 عند عرض كبير، الكتف=الطول×0.235، الكم=الطول×0.36، العرض من مؤشر كتلة الجسم (${bmi.toFixed(1)}).`,
        text: `مقاس العباية المقترح: ${size} (تقدير — يُؤكَّد بالمقاس الفعلي قبل القص)
• الطول: ${r1(length - 1)}–${r1(length + 1)} إنش
• العرض: ${r1(width - 1)}–${r1(width + 1)} إنش
• الكتف: ${r1(shoulder - 0.5)}–${r1(shoulder + 0.5)} إنش
• طول الكم: ${r1(sleeve - 1)}–${r1(sleeve + 1)} إنش
• الكلوش: ${bmi >= 28 ? "واسع (دبل كلوش) لانسيابية أفضل" : bmi >= 23 ? "كلوش متوسط" : "كلوش خفيف/قصّة مستقيمة"}
• فتحة الكم: ${bmi >= 28 ? "9.5–10.5" : "8.5–9.5"} إنش` }]);
  }
  const opRef = useRef("");
  const cfg: Any = d?.formCfg || {};
  const hidden: string[] = cfg.hidden || [];
  const required: string[] = cfg.required || [];
  const show = (k: string) => !hidden.includes(k);
  const colorCfg = { colors: d?.colors || {}, kloshSizes: d?.kloshSizes || {} };
  const model = (d?.models || []).find((m: Any) => m.id === modelId) || null;

  function resetForm() {
    setEditId(null); setCustomerName(""); setMeasurements({}); setVeilType("طرحة سادة");
    setButtons(true); setKloshChoice(""); setNotes(""); setCustomVals({}); setError(""); opRef.current = "";
    setFormOpen(false);
  }
  function selectModel(m: Any) {
    setModelId(m.id);
    if (!editId && KLOSH_OPTIONS.includes(m.cloosh)) setKloshChoice(m.cloosh);
    setDone(null); setFormOpen(true); setView("register"); window.scrollTo({ top: 0 });
  }
  function startEdit(o: Any) {
    setEditId(o.id); setModelId(o.modelId || 0); setCustomerName(o.customerName || "");
    setMeasurements(o.measurements || {}); setVeilType(o.veilType || "بدون طرحة");
    setButtons(!!o.buttons); setKloshChoice(KLOSH_OPTIONS.includes(o.kloshChoice) ? o.kloshChoice : ""); setNotes(o.notes || ""); setCustomVals(o.customVals || {});
    setDone(null); setError(""); setFormOpen(true); setView("register"); window.scrollTo({ top: 0 });
  }
  async function submit() {
    setError("");
    if (!modelId) { setError("اختاري موديلاً من موديلاتك أولاً"); return; }
    if (!customerName.trim()) { setError("أدخلي اسم العميلة"); return; }
    if (!kloshChoice) { setError("اختاري نوع الكلوش"); return; }
    for (const [k, label] of MEASURE_FIELDS)
      if (show(`m:${k}`) && required.includes(`m:${k}`) && !String(measurements[k] || "").trim()) { setError(`قياس ${label} إلزامي`); return; }
    for (const f of cfg.custom || [])
      if (f.required && !String(customVals[f.id] || "").trim()) { setError(`خانة «${f.label}» إلزامية`); return; }
    setBusy(true);
    try {
      const args = { token, __storeName: storeName, modelId, customerName: customerName.trim(), measurements, veilType, buttons, kloshChoice, notes, customVals };
      const res: Any = editId
        ? await api.updateStoreOrder({ ...args, invoiceId: editId })
        : await api.submitStoreOrder({ ...args, clientOpId: opRef.current || (opRef.current = `portal-${Date.now()}-${Math.random().toString(36).slice(2)}`) });
      setDone({ ...res, edited: !!editId });
      resetForm();
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }
  async function remove(o: Any) {
    setBusy(true); setError("");
    try {
      await api.deleteStoreOrder({ token, __storeName: storeName, invoiceId: o.id });
      setConfirmDelete(null);
      if (editId === o.id) resetForm();
      setDone({ deleted: o.number });
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }

  return (
    <div className={view === "home" ? "min-h-dvh px-3.5 sm:px-6 pt-5 pb-[max(2.5rem,env(safe-area-inset-bottom))]" : "h-dvh flex flex-col px-3.5 sm:px-6 pt-3 pb-safe"}>
      <div className={view === "home" ? "max-w-5xl mx-auto w-full" : "max-w-5xl mx-auto w-full flex-1 min-h-0 flex flex-col"}>
        {view === "home" && <div className="flex justify-center pb-1"><Logo size={52} /></div>}
        {!d && q.isPending && <p className="text-center text-[#68766D] mt-8">جارٍ فتح بوابة متجرك…</p>}
        {!d && q.error && (
          <div className="mt-8 text-center">
            <p role="alert" className="bg-[#fbeae6] text-[#B3402E] rounded-2xl p-5 font-bold">{errMsg(q.error)}</p>
            <button type="button" className="btn btn-ink mt-4" onClick={onExit}>رجوع لشاشة الدخول</button>
          </div>
        )}
        {d && (
          <>
            {view === "home" && (<>
            <section className="ink-panel rounded-[28px] px-5 sm:px-8 pt-7 pb-6 mt-2 fade-up" aria-label="بوابة طلبات المتجر">
              <div className="relative flex items-start gap-4">
                {d.store.logoUrl
                  ? <img src={d.store.logoUrl} alt="" className="w-[68px] h-[68px] rounded-[20px] object-cover border border-[#CBE0D4]/50 shadow-xl shrink-0" />
                  : <span className="w-[68px] h-[68px] rounded-[20px] grid place-items-center bg-[#CBE0D4]/15 border border-[#CBE0D4]/40 text-[#CBE0D4] shrink-0"><Store size={30} /></span>}
                <div className="min-w-0 pt-0.5">
                  <p className="serif-latin text-[11px] tracking-[.38em] text-[#CBE0D4]">STORE PORTAL</p>
                  <h1 className="text-[27px] sm:text-3xl font-bold leading-snug mt-1">بوابة طلبات {d.store.name}</h1>
                  <p className="text-white/70 text-sm mt-1 leading-relaxed">سجّلي طلباتك بنفسك من موديلاتك عند {d.businessName} — يصل الطلب جاهزاً للمشغل للطباعة والتنفيذ.</p>
                </div>
              </div>
              <div className="relative grid grid-cols-4 gap-2 sm:gap-3 mt-6">
                <div className="portal-stat"><p className="num font-bold text-lg sm:text-xl text-[#FFF7E4]">{d.models.length}</p><p className="text-[11px] sm:text-xs text-white/60 mt-0.5">موديل خاص بك</p></div>
                <div className="portal-stat"><p className="num font-bold text-lg sm:text-xl text-[#FFF7E4]">{(d.myOrders || []).length}</p><p className="text-[11px] sm:text-xs text-white/60 mt-0.5">طلب مسجل</p></div>
                <div className="portal-stat"><p className="num font-bold text-lg sm:text-xl text-[#FFF7E4]">{(d.myOrders || []).filter((o: Any) => !o.printed).length}</p><p className="text-[11px] sm:text-xs text-white/60 mt-0.5">بانتظار الطباعة</p></div>
                <div className="portal-stat"><p className="num font-bold text-base sm:text-xl text-[#CBE0D4]">{fmt(d.account?.balance || 0, d.currency)}</p><p className="text-[11px] sm:text-xs text-white/60 mt-0.5">المتبقي عليك</p></div>
              </div>
            </section>
            <div className="grid gap-3 mt-4 stagger">
              <button type="button" onClick={() => openView("register")} aria-label="فتح تسجيل طلب جديد" className="portal-action">
                <span className="pa-icon gold"><Shirt size={26} /></span>
                <span className="flex-1 min-w-0">
                  <span className="font-bold text-xl block">تسجيل طلب جديد</span>
                  <span className="text-sm text-[#68766D]">موديلاتي ({d.models.length}) — اختاري الموديل وسجّلي العميلة والمقاسات</span>
                </span>
                <ChevronLeft size={22} className="text-[#0B5C46] shrink-0" />
              </button>
              <button type="button" onClick={() => openView("orders")} aria-label="فتح طلباتي المسجلة" className="portal-action">
                <span className="pa-icon"><OrdersIcon size={25} /></span>
                <span className="flex-1 min-w-0">
                  <span className="font-bold text-xl flex flex-wrap items-center gap-2">طلباتي المسجلة
                    <span className="badge b-gold">{(d.myOrders || []).length} طلب</span>
                    {(d.myOrders || []).some((o: Any) => !o.printed) &&
                      <span className="badge b-danger">{(d.myOrders || []).filter((o: Any) => !o.printed).length} لم تُطبع</span>}
                  </span>
                  <span className="text-sm text-[#68766D]">طلباتك بصور موديلاتها ووصفها وحالة طباعتها</span>
                </span>
                <ChevronLeft size={22} className="text-[#0B5C46] shrink-0" />
              </button>
              <button type="button" onClick={() => openView("pay")} aria-label="فتح حسابي وخانة الدفع" className="portal-action">
                <span className="pa-icon"><PayIcon size={25} /></span>
                <span className="flex-1 min-w-0">
                  <span className="font-bold text-xl flex flex-wrap items-center gap-2">حسابي والدفع
                    <span className="badge b-gold">المتبقي: <span className="num">{fmt(d.account?.balance || 0, d.currency)}</span></span>
                  </span>
                  <span className="text-sm text-[#68766D]">دفع كامل أو مبلغ معين، والمتبقي يرحّل</span>
                </span>
                <ChevronLeft size={22} className="text-[#0B5C46] shrink-0" />
              </button>
              <button type="button" onClick={() => openView("salla")} aria-label="فتح ربط متجرك في سلة" className="portal-action">
                <span className="pa-icon gold"><Store size={25} /></span>
                <span className="flex-1 min-w-0">
                  <span className="font-bold text-xl flex flex-wrap items-center gap-2">ربط متجرك في سلة
                    {d.salla?.status === "connected"
                      ? <span className="badge b-ok">مربوط — طلباتك تتسجل وحدها</span>
                      : <span className="badge b-warn">اربطيه بنفسك بموافقتك</span>}
                  </span>
                  <span className="text-sm text-[#68766D]">كل طلب يصلك في سلة يتسجل فاتورة في خانة متجرك بكل مواصفاته تلقائياً</span>
                </span>
                <ChevronLeft size={22} className="text-[#0B5C46] shrink-0" />
              </button>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" aria-label="فتح مساعد خميلة AI" onClick={() => openView("ai")}
                  className="btn btn-gold !min-h-[54px] !rounded-[18px] !text-base"><Sparkles size={19} /> مساعد AI</button>
                <button type="button" aria-label="فتح سجل الدفعات وفترات الحساب" onClick={() => openView("history")}
                  className="btn btn-ghost !min-h-[54px] !rounded-[18px] !text-base"><ReceiptText size={19} /> سجل الدفعات</button>
              </div>
            </div>
            </>)}
            {view !== "home" && (
              <div className="flex items-center gap-3 sticky top-0 z-30 bg-[var(--bg)]/90 backdrop-blur-md py-2.5 -mx-1 px-1">
                <button type="button" onClick={goBack} aria-label="رجوع خطوة للخلف"
                  className="btn btn-ghost !min-h-[44px] !px-3.5 shrink-0"><ChevronRight size={18} /> رجوع</button>
                <p className="font-bold text-lg truncate">
                  {view === "ai" ? "مساعد خميلة AI" : view === "salla" ? "ربط متجرك في سلة" : view === "history" ? "سجل الدفعات وفترات الحساب"
                    : view === "register" ? (formOpen ? (editId ? "تعديل طلبي" : "بيانات العميلة والمقاسات") : "تسجيل طلب جديد — موديلاتي")
                    : view === "orders" ? "طلباتي المسجلة" : "حسابي والدفع"}
                </p>
              </div>
            )}

            {aiOpen && (
            <section className="card3d p-4 sm:p-5 mt-2 fade-up flex-1 min-h-0 flex flex-col" aria-label="مساعد خميلة AI">
              <h2 className="font-bold text-xl flex items-center gap-2"><Sparkles size={20} className="text-[#0B5C46]" /> مساعد خميلة AI</h2>
              <p className="text-sm text-[#68766D] mt-1">اسأليني أي سؤال دون حصر — طلباتك وحسابك من بيانات متجرك، وأي موضوع آخر بمعرفتي العامة، مع أساس كل إجابة ودرجة ثقتها.</p>
              <div className="flex flex-wrap gap-2 mt-3">
                {["كم طلباتي هذا الشهر والشهر الماضي؟", "ما طلباتي المتأخرة؟", "كم المتبقي عليّ وكيف أدفع؟", "ما أكثر موديل طلباً وما الأقل؟", "كيف أسجّل طلباً جديداً؟", "ما أفضل قماش لعباية صيفية خفيفة لا يشفّ؟"].map((q) => (
                  <button key={q} type="button" className="chip" disabled={aiBusy} onClick={() => askStoreAi(q)}>{q}</button>
                ))}
                <label className="chip cursor-pointer"><Camera size={16} /> صورة موديل من المعرض أو الكاميرا
                  <input type="file" accept="image/*" className="hidden" aria-label="إرفاق صورة موديل من المعرض أو الكاميرا لتحليل القماش"
                    onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
                      try { setAiPhoto(await photoForAi(f));
                        setAiMsgs((x) => [...x, { role: "ai", text: "استلمت الصورة. اضغطي «تحليل الصورة الآن» وسأعطيك القماش الأفضل (طايح/واقف، خفيف/ثقيل) بأنواع محددة، والقصّة والكلوش، وكمية القماش، والإضافات والتطريز — أو اكتبي سؤالك عنها." }]);
                      } catch (err) { setAiMsgs((x) => [...x, { role: "ai", text: errMsg(err) }]); } }} />
                </label>
                {aiPhoto && (
                  <span className="chip on !py-1">
                    <img src={aiPhoto.previewUrl} alt="صورة الموديل المرفقة" className="w-8 h-8 rounded-lg object-cover" />
                    <button type="button" disabled={aiBusy} onClick={() => askStoreAi("")}>تحليل الصورة الآن</button>
                    <button type="button" aria-label="إزالة الصورة المرفقة" onClick={() => setAiPhoto(null)}><X size={15} /></button>
                  </span>
                )}
                <button type="button" className={`chip ${aiSizeOpen ? "on" : ""}`} aria-expanded={aiSizeOpen} onClick={() => setAiSizeOpen(!aiSizeOpen)}>اقتراح مقاس من الطول والوزن</button>
              </div>
              {aiSizeOpen && <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-3.5 mt-3">
                <p className="font-bold text-sm">اقتراح مقاس من الطول والوزن — بالإنش، أي مقاس</p>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div><label htmlFor="ai-height">الطول (إنش)</label><input id="ai-height" aria-label="طول العميلة بالإنش" inputMode="decimal" value={aiHeight} onChange={(e) => setAiHeight(e.target.value)} placeholder="65" /></div>
                  <div><label htmlFor="ai-weight">الوزن (كجم)</label><input id="ai-weight" aria-label="وزن العميلة بالكيلو" inputMode="decimal" value={aiWeight} onChange={(e) => setAiWeight(e.target.value)} placeholder="65" /></div>
                </div>
                <button type="button" className="btn btn-ink mt-2.5 !min-h-[44px]" onClick={estimateStoreSize}>احسبي المقاس المقترح</button>
                <span className="text-xs text-[#68766D] mr-2">تقدير بنطاقات ومعادلات موضحة — يُؤكَّد بالمقاس الفعلي.</span>
              </div>}
              <div className="space-y-2.5 mt-4 flex-1 min-h-0 overflow-y-auto pe-1">
                {aiMsgs.map((m: Any, i: number) => (
                  <div key={i} className={m.role === "user" ? "flex justify-start" : "flex justify-end"}>
                    <div className={`max-w-[92%] rounded-2xl px-3.5 py-3 ${m.role === "user" ? "bg-[#0E1F18] text-[#EFF3F0]" : "bg-[#FFFFFF] border border-[#DCE4DE]"}`}>
                      <p className="whitespace-pre-line leading-relaxed text-[15px]">{m.text}</p>
                      {m.basis && <p className="text-xs text-[#68766D] mt-2">الأساس: {m.basis}{m.confidence ? ` · الثقة: ${m.confidence}` : ""}</p>}
                    </div>
                  </div>
                ))}
                {aiBusy && <p className="text-sm text-[#68766D]">المساعد يفكّر…</p>}
              </div>
              <form className="flex gap-2 mt-3 shrink-0" onSubmit={(e) => { e.preventDefault(); askStoreAi(aiInput); }}>
                <input {...FIELDS.storeAiAsk.question} aria-label="سؤال لمساعد خميلة" placeholder="اسأليني أي سؤال…" value={aiInput} onChange={(e) => setAiInput(e.target.value)} />
                <button type="submit" className="btn btn-gold shrink-0" disabled={aiBusy || !aiInput.trim()}>اسألي</button>
              </form>
            </section>
            )}


            {view === "salla" && <SallaPortalView token={token} storeName={storeName} portalData={d} />}

            {historyOpen && (
            <section className="card3d p-4 sm:p-5 pb-12 mt-2 fade-up flex-1 min-h-0 overflow-y-auto" aria-label="سجل الدفعات وفترات الحساب">
              <h2 className="font-bold text-xl mb-3">سجل دفعاتي وفترات الحساب</h2>
              {(d.paymentHistory || []).length === 0
                ? <p className="p-4 text-center text-[#68766D]">لا دفعات مسجلة بعد — دفعاتك الكاملة والجزئية تظهر هنا بالتواريخ والمبالغ.</p>
                : <ul className="space-y-2.5">
                    {d.paymentHistory.map((h: Any) => (
                      <li key={h.id} className="rounded-2xl border border-[#DCE4DE] bg-[#FFFFFF] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-bold num text-lg">{fmt(h.amount, d.currency)}</p>
                            <p className="text-sm text-[#4A5A51]">
                              فترة {dateAr(h.periodFrom)} ← {dateAr(h.date)} · {h.ordersCount} طلب
                              {h.upToNumber && <> · حتى الطلب <span className="num">{h.upToNumber}</span></>}
                            </p>
                          </div>
                          <span className="flex flex-col items-end gap-1">
                            <span className="badge b-ok">{h.upToNumber ? "مدفوع بالكامل — صُفّر الحساب" : "دفعة جزئية — المتبقي يرحّل"}</span>
                            <span className={`badge ${h.verified ? "b-dim" : "b-warn"}`}>
                              {h.source === "store_portal" ? (h.verified ? "أكّد المشغل الاستلام" : "بانتظار تأكيد المشغل") : "سجّلها المشغل"}
                            </span>
                          </span>
                        </div>
                        <p className="text-xs text-[#68766D] mt-1.5">
                          {h.method === "cash" ? "نقداً" : h.method === "card" ? "شبكة" : "تحويل"} · {dateAr(h.createdAt)}
                          {h.note ? ` · ${h.note}` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>}
            </section>
            )}

            {error && !formOpen && <p role="alert" className="mt-4 bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}

            {done && (view === "register" || view === "orders") && (
              <section role="status" className="card3d p-5 mt-6 text-center border-2 !border-[#1E9E5B]/50 fade-up">
                <CheckCircle2 size={36} className="mx-auto text-[#1E7A52]" />
                <p className="font-bold text-lg mt-2">
                  {done.deleted ? `تم حذف الطلب ${done.deleted}` : done.edited ? `تم حفظ تعديل الطلب ${done.number}` : `تم إرسال طلبك ${done.number} إلى المشغل`}
                </p>
                {!done.deleted && <p className="text-sm text-[#4A5A51] mt-1">طلبك الآن عند الأدمن بانتظار الطباعة (نقطة حمراء). تقدرين تعدّلينه أو تحذفينه من خانة «طلباتي المسجلة» بالأسفل ما دام غير مطبوع، وبمجرد طباعته يُقفل.</p>}
                <button type="button" className="btn btn-ghost mt-3" onClick={() => setDone(null)}>طلب جديد آخر</button>
              </section>
            )}

            {view === "register" && (
            <section className="card3d p-4 sm:p-5 pb-12 mt-2 flex-1 min-h-0 overflow-y-auto" aria-label="تسجيل طلب جديد">
            {!formOpen && (<>
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-bold text-xl">تسجيل طلب جديد</h2>
              <span className="badge b-gold shrink-0">موديلاتي ({d.models.length})</span>
            </div>
            <p className="text-sm text-[#68766D] mt-1 mb-3">اضغطي صورة الموديل، وستفتح خانة القياسات وخيارات التسجيل شاشة كاملة لحالها.</p>
            </>)}
            {formOpen ? null : d.models.length === 0
              ? <p className="card3d p-8 text-center text-[#68766D]">لا موديلات مسجلة لمتجرك بعد — تواصلي مع المشغل لإضافتها.</p>
              : <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 stagger">
                  {d.models.map((m: Any) => {
                    const on = modelId === m.id;
                    return (
                      <article key={m.id} className={`model-card ${on ? "on" : ""}`}>
                        <button type="button" aria-label={`فتح تسجيل طلب موديل ${m.name}`} className="relative block w-full !min-h-0 cursor-pointer overflow-hidden" onClick={() => selectModel(m)}>
                          {m.imageUrl
                            ? <img src={m.imageUrl} alt={m.name} className="model-img w-full aspect-[3/4] object-cover" />
                            : <span className="w-full aspect-[3/4] grid place-items-center ink-panel text-[#CBE0D4]"><Shirt size={40} /></span>}
                          {on && <span className="absolute top-3 right-3 badge b-gold shadow-lg">المختار</span>}
                          {(m.extraImageUrls?.length || 0) > 0 && (
                            <span className="absolute bottom-2 right-2 badge b-ink shadow-lg"><span className="num">{m.extraImageUrls.length + 1}</span> صور</span>
                          )}
                        </button>
                        <div className="p-3.5">
                          <h3 className="font-bold truncate">{m.name}</h3>
                          {m.sku && <p className="text-xs text-[#68766D] mt-0.5">رقم الموديل: <span className="num">{m.sku}</span></p>}
                          <button type="button" aria-pressed={on} aria-label={`اختيار موديل ${m.name}`}
                            className={`btn w-full mt-3 !px-2 text-sm whitespace-normal leading-snug ${on ? "btn-ink" : "btn-gold"}`}
                            onClick={() => selectModel(m)}>
                            {on ? "✓ الموديل المختار" : "طلب هذا الموديل"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>}

            {formOpen && (
            <section id="portal-order-form" className="one-box rounded-[24px] bg-[#FFFFFF] p-4 sm:p-6 pb-24 sm:pb-6 mt-2 border border-[#D3DED6] shadow-[0_18px_40px_-22px_rgba(14,47,36,.4)] scroll-mt-4 fade-up">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-bold text-xl">{editId ? "تعديل طلبي قبل الطباعة" : "٢) بيانات العميلة والمقاسات"}</h2>
                <button type="button" className="btn btn-ghost !min-h-[40px] !px-3 shrink-0" onClick={goBack}><ChevronRight size={16} /> الموديلات</button>
              </div>
              {model
                ? <div className="flex items-center gap-3.5 mt-4 ink-panel rounded-[20px] p-3.5">
                    {model.imageUrl && <img src={model.imageUrl} alt={model.name} className="w-16 h-20 rounded-2xl object-cover border border-[#CBE0D4]/50 shrink-0" />}
                    <div><p className="serif-latin text-[10px] tracking-[.34em] text-[#CBE0D4]">SELECTED MODEL</p><p className="font-bold text-lg leading-snug">{model.name}</p>
                      <p className="text-sm text-white/65">{[model.fabric, model.cloosh].filter(Boolean).join(" · ")}</p></div>
                  </div>
                : <p className="text-sm text-[#084A38] font-semibold mt-2">اختاري موديلاً من الأعلى أولاً، ثم أكملي بيانات العميلة هنا.</p>}
              {model && (model.extraImageUrls?.length || 0) > 0 && (
                <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar pb-1" aria-label="كل صور الموديل المختار">
                  {model.extraImageUrls.map((u: string, i: number) => (
                    <a key={i} href={u} target="_blank" rel="noreferrer" aria-label={`فتح صورة ${i + 2} لموديل ${model.name}`} className="shrink-0">
                      <img src={u} alt={`صورة إضافية لموديل ${model.name}`} className="w-20 h-24 object-cover rounded-2xl border border-[#DCE4DE]" loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
              <div className="mt-4">
                <Field label="اسم العميلة *">
                  <input {...FIELDS.submitStoreOrder.customerName} aria-label="اسم العميلة" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="اسم العميلة صاحبة الطلب" />
                </Field>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-2.5">
                {MEASURE_FIELDS.filter(([k]) => k !== "cloosh" && show(`m:${k}`)).map(([k, label]) => (
                  <MeasureField key={k} field={k} label={`${label}${required.includes(`m:${k}`) ? " *" : ""}`}>
                    <input aria-label={label} inputMode="decimal" placeholder="—" value={measurements[k] ?? ""}
                      onChange={(e) => setMeasurements({ ...measurements, [k]: e.target.value })} />
                  </MeasureField>
                ))}
              </div>
              <div className="grid sm:grid-cols-2 gap-3 mt-3">
                {show("veil") && <div>
                  <p className="font-bold text-sm mb-2">الطرحة</p>
                  <div className="flex gap-2">
                    {["طرحة طرفية", "طرحة سادة", "بدون طرحة"].map((v) => (
                        <button key={v} type="button" aria-pressed={veilType === v} onClick={() => setVeilType(v)}
                          className={`${neutralChipCls(veilType === v)} flex-1 !px-1.5 !text-[13.5px]`}>{v}</button>
                      ))}
                  </div>
                </div>}
                {show("buttons") && <div>
                  <p className="font-bold text-sm mb-2">الطقطق (الأزرار)</p>
                  <div className="flex gap-2">
                    {[true, false].map((b) => (
                        <button key={String(b)} type="button" aria-pressed={buttons === b} onClick={() => setButtons(b)}
                          className={`${neutralChipCls(buttons === b)} flex-1`}>{b ? "بطقطق" : "بدون طقطق"}</button>
                      ))}
                  </div>
                </div>}
              </div>
              <div className="mt-4">
                <p className="font-bold text-sm mb-2 flex items-center gap-2"><MeasureDiagram field="cloosh" size={24} /> القصّة / الكلوش *</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {KLOSH_OPTIONS.map((k) => (
                      <button key={k} type="button" aria-pressed={kloshChoice === k} onClick={() => setKloshChoice(k)}
                        className={`${neutralChipCls(kloshChoice === k)} !px-2 !text-[13.5px]`}>{kloshLabel(k, colorCfg)}</button>
                    ))}
                </div>
              </div>
              {show("notes") && <div className="mt-4">
                <Field label="الوصف والملاحظات">
                  <textarea aria-label="الوصف والملاحظات" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
                    placeholder="أي وصف أو ملاحظة تنفيذ تريدينها على هذا الطلب…" />
                </Field>
              </div>}
              <div className="mt-3 border-t border-[#E8EFEA] pt-3 empty:hidden"><CustomFields bare cfg={cfg} values={customVals} setValues={setCustomVals} /></div>
              {error && <p role="alert" className="mt-3 bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
              <div className="flex gap-2 mt-3 fixed inset-x-3 bottom-safe-offset-3 z-30 sm:static sm:inset-x-auto">
                <button type="button" className="btn btn-ink flex-1 !py-3.5 text-base shadow-xl" disabled={busy} onClick={submit}>
                  {busy ? "جارٍ الإرسال…" : editId ? "حفظ التعديل وإرساله للمشغل" : "حفظ وإرسال الطلب للمشغل"}
                </button>
                {editId && <button type="button" className="btn btn-ghost" disabled={busy} onClick={resetForm}>إلغاء التعديل</button>}
              </div>
              <p className="text-xs text-[#68766D] text-center mt-2">يصل طلبك فوراً لنظام المشغل جاهزاً للطباعة — دون أي دفع هنا، ويُحسب على حساب متجرك حسب اتفاقكم.</p>
            </section>
            )}
            </section>
            )}

            {view === "orders" && (
            <section className="card3d p-4 sm:p-5 pb-12 mt-2 flex-1 min-h-0 overflow-y-auto" aria-label="طلباتي المسجلة">
              <div className="w-full flex items-center justify-between gap-3 text-right">
                <span className="font-bold text-xl">طلباتي المسجلة
                  <span className="badge b-gold mr-2">{(d.myOrders || []).length} طلب</span>
                  {(d.myOrders || []).some((o: Any) => !o.printed) &&
                    <span className="badge b-danger mr-1.5">{(d.myOrders || []).filter((o: Any) => !o.printed).length} لم تُطبع</span>}
                </span>
              </div>
              {ordersOpen && (<>
              {(d.myOrders || []).length === 0
                ? <p className="card3d p-6 text-center text-[#68766D]">لا طلبات مرسلة من بوابتك بعد.</p>
                : <ul className="space-y-2.5">
                    {d.myOrders.map((o: Any) => (
                      <li key={o.id} className="card3d p-4">
                        <div className="flex gap-3">
                          {o.imageUrl
                            ? <img src={o.imageUrl} alt={`صورة موديل ${o.modelName}`} className="w-20 h-24 sm:w-24 sm:h-28 rounded-2xl object-cover shrink-0" />
                            : <span className="w-20 h-24 sm:w-24 sm:h-28 rounded-2xl grid place-items-center bg-[#0E1F18] text-[#0B5C46] shrink-0"><Store size={30} /></span>}
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="font-bold">{o.customerName} <span className="num text-sm text-[#68766D]">{o.number}</span>
                                  {o.source === "salla" && <span className="badge b-gold mr-1.5">من سلة{o.salla?.referenceId ? ` · طلب ${o.salla.referenceId}` : ""}</span>}
                                  {o.needsReview && <span className="badge b-warn mr-1.5">بانتظار ربط منتج بموديل</span>}</p>
                                <p className="text-sm text-[#4A5A51]">{o.modelName} · {dateAr(o.createdAt)} · {PROD_AR[o.productionStatus] || o.productionStatus}</p>
                              </div>
                              <PrintDot payload={o} withTime />
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-2.5">
                          <NeutralChips payload={o} cfg={colorCfg} />
                          {Object.entries(o.measurements || {}).filter(([, v]) => v).map(([k, v]: Any) => (
                            <span key={k} className="badge b-dim"><MeasureDiagram field={k} size={18} />{MEASURE_FIELDS.find(([mk]) => mk === k)?.[1] || k}: <span className="num">{String(v)}</span></span>
                          ))}
                        </div>
                        {o.notes && <p className="kh-copyable text-sm bg-[#FFFFFF] rounded-xl p-2.5 mt-2"><b>الوصف المسجل:</b> {o.notes}</p>}
                        {Object.entries(o.customVals || {}).filter(([, v]) => v).length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">{Object.entries(o.customVals || {}).filter(([, v]) => v).map(([k, v]: Any) => (
                            <span key={k} className="badge b-dim">{(cfg.custom || []).find((f: Any) => f.id === k)?.label || k}: {String(v)}</span>))}</div>)}
                        {o.canEdit ? (
                          confirmDelete === o.id ? (
                            <div className="flex flex-wrap items-center gap-2 mt-3 bg-[#fbeae6] rounded-xl p-3">
                              <span className="font-bold text-[#B3402E] flex-1">حذف طلب {o.customerName} نهائياً؟</span>
                              <button type="button" className="btn btn-danger !min-h-[42px]" disabled={busy} onClick={() => remove(o)}>نعم، احذفيه</button>
                              <button type="button" className="btn btn-ghost !min-h-[42px]" disabled={busy} onClick={() => setConfirmDelete(null)}>تراجع</button>
                            </div>
                          ) : (
                            <div className="flex gap-2 mt-3">
                              <button type="button" className="btn btn-gold flex-1 !min-h-[44px]" disabled={busy} onClick={() => startEdit(o)}>
                                <Pencil size={16} /> تعديل الطلب</button>
                              <button type="button" className="btn btn-danger flex-1 !min-h-[44px]" disabled={busy} onClick={() => setConfirmDelete(o.id)}>
                                <Trash2 size={16} /> حذف الطلب</button>
                            </div>
                          )
                        ) : (
                          <p className="flex items-center gap-1.5 text-sm font-bold text-[#1E7A52] mt-3">
                            <Lock size={15} /> {o.source === "salla" ? "طلب سلة مسجل تلقائياً بمواصفاته كما وصلت — لا تعديل ولا حذف من البوابة. لأي تغيير تواصلي مع المشغل." : "طُبع في المشغل — مقفل، لا تعديل ولا حذف. لأي تغيير تواصلي مع المشغل."}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>}
                          </>)}
            </section>
            )}

            {view === "pay" && (
            <section aria-label="خانة الدفع" className="ink-panel rounded-[26px] p-5 pb-14 sm:p-7 sm:pb-16 mt-2 flex-1 min-h-0 overflow-y-auto fade-up">
              <div className="w-full flex items-center justify-between gap-3 text-right">
                <span className="font-bold text-lg">حسابي والدفع
                  <span className="badge b-gold mr-2">المتبقي: <span className="num">{fmt(d.account?.balance || 0, d.currency)}</span></span>
                </span>
              </div>
              {payOpen && (<>
              <p className="text-[#BFD9CC] font-bold text-sm mt-4">حسابك عند {d.businessName}</p>
              <p className="text-2xl sm:text-3xl font-bold mt-1">
                المبلغ المتبقي عليك: <span className="num">{fmt(d.account?.balance || 0, d.currency)}</span>
              </p>
              <p className="text-white/70 text-sm mt-1">
                {(d.account?.balance || 0) > 0
                  ? <>إجمالي {d.account?.unpaidOrders || 0} طلب لم يُدفع بعد{(d.account?.unpaidAdvances || 0) > 0 ? <> + مشتريات قدمها المشغل من عنده <span className="num">{fmt(d.account.advancesRemaining || 0, d.currency)}</span></> : null}{d.account?.lastOrderNumber ? <> · آخر طلب <span className="num">{d.account.lastOrderNumber}</span> · {dateAr(d.account.lastOrderAt)}</> : null}</>
                  : "حسابك مصفّر — لا مبلغ متبقٍ عليك، وكل طلب جديد يضاف هنا"}
              </p>
              {(d.advances || []).length > 0 && (
                <div className="mt-4 bg-white/5 border border-[#0B5C46]/40 rounded-2xl p-3.5">
                  <h4 className="font-bold text-[#BFD9CC]">مشتريات قدم المشغل فلوسها من عنده</h4>
                  <p className="text-xs text-white/60 mt-0.5">أشياء اشتراها لك المشغل ودفع قيمتها من عنده — داخلة في المبلغ المتبقي أعلاه وتُسدد مع دفعتك.</p>
                  <ul className="space-y-2 mt-2.5">
                    {(d.advances || []).map((x: Any) => (
                      <li key={x.id} className="flex flex-wrap items-center gap-2 justify-between bg-white/5 rounded-xl px-3 py-2.5">
                        <span className="min-w-0"><b>{x.name}</b>
                          <span className={`badge ${x.remaining <= 0.001 ? "b-ok" : "b-warn"} mr-2`}>{x.remaining <= 0.001 ? "سُددت" : x.paidAmount > 0 ? "سُدد جزء منها" : "بانتظار السداد"}</span>
                          <span className="block text-xs text-white/60">{dateAr(x.date || x.createdAt.slice(0, 10))}{x.note ? ` · ${x.note}` : ""}
                            {x.paidAmount > 0 && x.remaining > 0.001 ? ` · المتبقي منها ${fmt(x.remaining, d.currency)}` : ""}</span></span>
                        <span className="flex items-center gap-2">
                          {x.receiptUrl && <a href={x.receiptUrl} target="_blank" rel="noreferrer" className="chip !min-h-[36px]">فاتورة الشراء</a>}
                          <b className="num">+{fmt(x.amount, d.currency)}</b>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {payDone && (
                <p role="status" className="bg-[#1E7A52]/25 border border-[#1E9E5B]/60 rounded-2xl p-3.5 mt-3 font-semibold">
                  تم تسجيل دفعتك <span className="num">{fmt(payDone.amount, d.currency)}</span>
                  {payDone.ordersCount ? ` (${payDone.ordersCount} طلب)` : ""} — {payDone.balanceAfter > 0
                    ? <>المتبقي عليك الآن <span className="num">{fmt(payDone.balanceAfter, d.currency)}</span> ويرحّل للدفعة القادمة</>
                    : "وصُفّر حسابك بالكامل"}،
                  {navigator.onLine ? "وأُبلغ المشغل لتأكيد الاستلام." : "حُفظت على جهازك وستُرسل للمشغل تلقائياً عند عودة الاتصال."}
                </p>
              )}
              {(d.account?.balance || 0) > 0 && (() => {
                const balance = d.account.balance || 0;
                const amount = payMode === "full" ? balance : Number(payAmount) || 0;
                const valid = amount > 0 && amount <= balance + 0.001;
                const remainingAfter = Math.max(0, Math.round((balance - amount) * 100) / 100);
                return (
                <div className="mt-4 bg-white/5 border border-white/15 rounded-2xl p-3.5">
                  <p className="font-bold">الدفع</p>
                  <p className="text-white/65 text-sm mt-0.5">لا حاجة لتحديد طلبات — ادفعي المبلغ كاملاً أو مبلغاً معيناً، والمتبقي يرحّل للدفعة القادمة.</p>
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <button type="button" aria-pressed={payMode === "full"} onClick={() => { setPayMode("full"); setConfirmPay(false); }}
                      className={`rounded-xl px-3.5 py-3 border text-right ${payMode === "full" ? "bg-[#0B5C46]/25 border-[#0B5C46]" : "bg-white/5 border-white/15"}`}>
                      <span className="font-bold block">دفع كامل</span>
                      <span className="num text-white/70 text-sm">{fmt(balance, d.currency)}</span>
                    </button>
                    <button type="button" aria-pressed={payMode === "custom"} onClick={() => { setPayMode("custom"); setConfirmPay(false); }}
                      className={`rounded-xl px-3.5 py-3 border text-right ${payMode === "custom" ? "bg-[#0B5C46]/25 border-[#0B5C46]" : "bg-white/5 border-white/15"}`}>
                      <span className="font-bold block">مبلغ معين</span>
                      <span className="text-white/70 text-sm">جزء من المبلغ</span>
                    </button>
                  </div>
                  {payMode === "custom" && (
                    <div className="mt-3">
                      <label htmlFor="portal-pay-amount" className="!text-white/80">مبلغ الدفعة</label>
                      <input id="portal-pay-amount" aria-label="مبلغ الدفعة" type="text" min="0" step="any" inputMode="decimal"
                        placeholder={`حتى ${fmt(balance, d.currency)}`} value={payAmount}
                        onChange={(e) => { setPayAmount(e.target.value); setConfirmPay(false); }} />
                      {payAmount && !valid && <p role="alert" className="text-sm text-[#F0B8AC] mt-1.5">المبلغ يجب أن يكون أكبر من صفر ولا يتجاوز المتبقي {fmt(balance, d.currency)}</p>}
                      {valid && <p className="text-sm text-white/70 mt-1.5">المتبقي بعد هذه الدفعة: <span className="num font-bold text-white">{fmt(remainingAfter, d.currency)}</span> — يرحّل للدفعة القادمة</p>}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 mt-3">
                    {[["transfer", "تحويل"], ["cash", "نقداً"], ["card", "شبكة"]].map(([v, l]) => (
                      <button key={v} type="button" aria-pressed={payMethod === v} onClick={() => setPayMethod(v || "transfer")}
                        className={`chip ${payMethod === v ? "on" : "!bg-white/10 !border-white/30 !text-white"}`}>{l}</button>
                    ))}
                  </div>
                  {confirmPay ? (
                    <div role="alertdialog" aria-label="تأكيد الدفع" className="mt-3 bg-[#0B5C46]/20 border border-[#0B5C46]/60 rounded-xl p-3.5">
                      <p className="font-bold">تأكيد الدفع</p>
                      <p className="text-white/85 text-sm mt-1">
                        مبلغ الدفعة: <span className="num font-bold text-white">{fmt(amount, d.currency)}</span>
                        {" "}({payMethod === "cash" ? "نقداً" : payMethod === "card" ? "شبكة" : "تحويل"}) ·
                        المتبقي بعدها: <span className="num font-bold text-white">{fmt(remainingAfter, d.currency)}</span>
                        {remainingAfter > 0 ? " يرحّل للدفعة القادمة" : " — يُصفَّر حسابك بالكامل"}
                      </p>
                      <div className="flex flex-wrap gap-2 mt-3">
                        <button type="button" className="btn btn-gold !min-h-[44px] flex-1" disabled={busy || !valid} onClick={async () => {
                          setBusy(true); setError("");
                          try {
                            const res: Any = await api.reportStorePayment({ token, __storeName: storeName,
                              ...(payMode === "full" ? { full: true } : { amount }),
                              method: payMethod,
                              clientOpId: payOpRef.current || (payOpRef.current = `portal-pay-${Date.now()}-${Math.random().toString(36).slice(2)}`) });
                            setPayDone(res); setConfirmPay(false); setPayAmount(""); setPayMode("full"); payOpRef.current = "";
                          } catch (e) { setError(errMsg(e)); }
                          setBusy(false);
                        }}>{busy ? "جارٍ التسجيل…" : "تأكيد — تم الدفع"}</button>
                        <button type="button" className="btn btn-ghost !min-h-[44px]" disabled={busy} onClick={() => setConfirmPay(false)}>إلغاء</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="btn btn-gold w-full mt-3 !py-3.5" disabled={!valid || busy}
                      onClick={() => setConfirmPay(true)}>
                      تم الدفع — {fmt(amount, d.currency)}
                    </button>
                  )}
                </div>
                );
              })()}
              </>)}
            </section>
            )}

            {view === "home" && <button type="button" className="btn btn-ghost w-full mt-8" onClick={onExit}>خروج من بوابة المتجر</button>}
            {view === "home" && <p className="text-center text-xs text-[#68766D] mt-4"><span className="serif-latin tracking-[.3em]">KHAMILA</span> — Crafted for Excellence</p>}
          </>
        )}
      </div>
    </div>
  );
}

/* زر تثبيت التطبيق في شاشة تسجيل الدخول — يعمل على كل الأجهزة:
   ضغطة واحدة تفتح تثبيت النظام الحقيقي حيث يدعمه المتصفح
   (أندرويد/تابلت/لابتوب/كمبيوتر)، وعلى آيفون/آيباد يعرض خطوات
   «إضافة إلى الشاشة الرئيسية» لأن سفاري لا يسمح بزر تثبيت مباشر. */
function InstallAppButton() {
  const [, setTick] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    initInstallCapture();
    return subscribeInstall(() => setTick((t) => t + 1));
  }, []);
  const env = installEnv();
  if (installed || isStandaloneApp()) {
    return (
      <div className="mt-3 flex items-center justify-center gap-2 rounded-2xl border border-[#BFD9CC] bg-[#E1EFE6] px-4 py-3.5 font-bold text-[#084A38]" role="status">
        <CheckCircle2 size={20} /> التطبيق مثبّت على هذا الجهاز
      </div>
    );
  }
  const promptReady = !!getDeferredInstallPrompt();
  async function onInstall() {
    const p = getDeferredInstallPrompt();
    if (!p) { setShowHelp((v) => !v); return; }
    setBusy(true);
    try {
      await p.prompt();
      const choice = await p.userChoice;
      clearDeferredInstallPrompt();
      if (choice?.outcome === "accepted") { setInstalled(true); setShowHelp(false); }
      else setShowHelp(true);
    } catch {
      clearDeferredInstallPrompt();
      setShowHelp(true);
    }
    setBusy(false);
  }
  const steps: Any[] = env.embedded
    ? [
        <>افتح رابط التطبيق في متصفح جهازك: كروم على أندرويد والكمبيوتر، أو سفاري على آيفون وآيباد.</>,
        <span dir="ltr" className="kh-copyable num font-bold text-[#084A38]">https://khamila.khamila.workers.dev</span>,
        <>ثم اضغط زر «تثبيت التطبيق على هذا الجهاز» في شاشة تسجيل الدخول هناك.</>,
      ]
    : env.platform === "ios"
      ? [
          <>اضغط زر المشاركة <Share size={16} className="inline -mt-1 text-[#0B5C46]" /> {env.isTablet ? "أعلى الشاشة" : "أسفل الشاشة"} في سفاري.</>,
          <>اختر «إضافة إلى الشاشة الرئيسية».</>,
          <>اضغط «إضافة» — تظهر أيقونة خميلة على الشاشة الرئيسية وتفتح كتطبيق كامل الشاشة.</>,
          ...(env.isSafari ? [] : [<>إن لم تجد الخيار في متصفحك الحالي، افتح رابط التطبيق في سفاري وكرر الخطوات.</>]),
        ]
      : env.platform === "android"
        ? [
            <>اضغط قائمة المتصفح (النقاط الثلاث أو الخطوط) {env.isTablet ? "أعلى الشاشة" : "في شريط المتصفح"}.</>,
            <>اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</>,
            <>أكّد «تثبيت» — تظهر أيقونة خميلة على الشاشة الرئيسية وتفتح كتطبيق كامل الشاشة.</>,
          ]
        : env.isFirefox
          ? [
              <>افتح رابط التطبيق في كروم أو إيدج على هذا الكمبيوتر.</>,
              <>اضغط زر «تثبيت التطبيق على هذا الجهاز» في شاشة تسجيل الدخول، أو أيقونة التثبيت في شريط العنوان.</>,
            ]
          : env.isSafari
            ? [
                <>من قائمة «ملف» في سفاري اختر «إضافة إلى Dock».</>,
                <>أكّد «إضافة» — تظهر أيقونة خميلة في Dock وتفتح كتطبيق مستقل.</>,
              ]
            : [
                <>اضغط أيقونة التثبيت في شريط العنوان، أو قائمة المتصفح (النقاط الثلاث) ثم «تثبيت خميلة».</>,
                <>أكّد «تثبيت» — تظهر أيقونة خميلة على سطح المكتب وتفتح كتطبيق مستقل.</>,
              ];
  return (
    <div className="mt-3">
      <button type="button" className="btn btn-gold w-full !py-3.5 text-base" disabled={busy}
        aria-expanded={showHelp} onClick={onInstall}>
        <Download size={20} /> {busy ? "جارٍ التثبيت…" : "تثبيت التطبيق على هذا الجهاز"}
      </button>
      <p className="text-center text-xs text-[#68766D] mt-1.5">آيفون · آيباد · أندرويد · تابلت · لابتوب · كمبيوتر</p>
      {showHelp && (
        <div className="card3d !rounded-2xl p-4 mt-2.5 text-sm" role="status">
          <p className="font-bold text-[#084A38]">
            {promptReady
              ? "اضغط الزر مرة أخرى ليظهر تثبيت النظام، أو ثبّته يدوياً:"
              : env.platform === "ios"
                ? `تثبيت خميلة على ${env.isTablet ? "الآيباد" : "الآيفون"}:`
                : "تثبيت خميلة على هذا الجهاز:"}
          </p>
          <ol className="mt-2 space-y-1.5 list-none">
            {steps.map((s, i) => (
              <li key={i} className="flex gap-2">
                <span className="badge b-gold shrink-0 num">{i + 1}</span>
                <span>{s}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function Login({ bootstrap, onLogin, onTracking }: Any) {
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [forgot, setForgot] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetPw, setResetPw] = useState("");
  const [resetMsg, setResetMsg] = useState("");
  const device = typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 90) : "";
  async function submit(e: Any) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    if (!password) { setError("أدخل كلمة مرورك الخاصة"); setBusy(false); return; }
    const withTimeout = <T,>(pr: Promise<T>) => Promise.race([pr,
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("__timeout__")), 15000))]);
    try {
      if (!bootstrap.needsSetup) {
        // دخول فوري من الجهاز: كلمة معروفة على هذا الجهاز تفتح فوراً دون انتظار خادم.
        // لكن الجلسة المختومة على الجهاز قد تكون ماتت خادمياً (إلغاء/استعادة/ضياع
        // سجل) — إعادتها كما هي كانت حلقة رفض وعمليات لا تتزامن أبداً.
        // الحل: فتح فوري + تجديد جلسة من الخادم في الخلفية بنفس الكلمة المدخلة،
        // فتصل جلسة حية خلال ثوانٍ وتنطلق المزامنة المعلقة في نفس اللحظة.
        const off = await verifyOffline(password);
        const portalOff = off ? null : await verifyPortalOffline(password);
        if (off || portalOff) {
          onLogin(off || portalOff);
          const pw = password;
          void (async () => {
            try {
              const res: Any = await withTimeout(api.login({ password: pw, device }));
              if (res?.kind === "store") await savePortalCred(pw, res.token, res.storeName || "");
              else if (res?.kind !== "worker") await saveOfflineCred(pw, res);
              clearSyncAuth();
              // لا إحياء لجلسة بعد تسجيل خروج صريح أثناء التجديد الخلفي
              if (res?.user) {
                const cur = JSON.parse(localStorage.getItem("khamila-session") || "null");
                if (cur?.user?.id !== res.user.id) return;
              }
              onLogin(res);
              scheduleSync(200);
            } catch {
              // قرار نهائي: لا خروج ولا قفل تلقائي أبداً مهما كان سبب فشل
              // التجديد الخلفي (شبكة/كلمة تغيّرت) — يبقى داخلاً ويعمل محلياً،
              // ولا يخرج إلا بتسجيل خروج يدوي بنفسه.
            }
          })();
          return;
        }
      }
      const res: Any = bootstrap.needsSetup
        ? await withTimeout(api.setupAdmin({ displayName, password, device }))
        : await withTimeout(api.login({ password, device }));
      if (res?.kind === "store") await savePortalCred(password, res.token, res.storeName || "");
      else if (res?.kind !== "worker") await saveOfflineCred(password, res);
      onLogin(res);
    } catch (err: Any) {
      const m = String(err?.message || "");
      if (m === "__timeout__" || /fetch|network|failed to|load failed/i.test(m)) {
        setError("تعذّر الاتصال بالخادم — تحقق من الإنترنت وحاول مرة أخرى. (ليست مشكلة كلمة مرور)");
      } else setError(errMsg(err));
    } finally { setBusy(false); }
  }
  return (
    <div className="min-h-dvh grid lg:grid-cols-2">
      <section className="relative hidden lg:block">
        <img src={loginAbayaImg} alt="خياطة ترسم باترون عباية على قماش أسود في مشغل خياطة" className="absolute inset-0 w-full h-full object-cover object-[38%_center]" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#06231B]/92 via-[#06231B]/35 to-[#06231B]/10" />
        <div className="absolute bottom-10 right-10 text-white">
          <Logo size={76} dark />
          <p className="serif-latin text-xs tracking-[.4em] text-[#D8B878] mt-3">SMART WORKSHOP MANAGEMENT SYSTEM</p>
          <p className="text-white/80 mt-2 max-w-sm">نظام متكامل لمشاغل العبايات والمتاجر الإلكترونية: كاشير ومحفظة مقاسات ومخزون ومحاسبة في مكان واحد.</p>
        </div>
      </section>
      <section className="relative flex items-center justify-center px-4 py-8 sm:py-10">
        <div className="w-full max-w-md fade-up">
          <div className="lg:hidden relative overflow-hidden rounded-[22px] mb-5 border border-[#B08A4F]/50 shadow-[0_24px_48px_-24px_rgba(6,35,27,.65)]">
            <img src={loginAbayaImg} alt="خياطة ترسم باترون عباية على قماش أسود في مشغل خياطة" className="w-full h-56 object-cover object-[50%_32%]" />
            <span className="absolute inset-0 bg-gradient-to-t from-[#06231B]/92 via-[#06231B]/30 to-transparent" />
            <span className="absolute bottom-4 right-5"><Logo size={64} dark /></span>
            <span className="absolute bottom-5 left-5 serif-latin text-[10px] tracking-[.34em] text-[#D8B878]">CRAFTED FOR EXCELLENCE</span>
          </div>
          <h1 className="text-3xl font-bold text-center">{bootstrap.needsSetup ? "إنشاء حساب المدير الرئيسي" : "تسجيل الدخول"}</h1>
          <p className="text-[#68766D] text-center mt-1.5 text-sm">
            {bootstrap.needsSetup
              ? "أول تشغيل لخميلة: أنشئ حساب المدير الرئيسي بكلمة مرور خاصة بك — الدخول بعدها بكلمة المرور فقط دون اسم مستخدم."
              : `أهلاً بعودتك إلى ${bootstrap.businessName || "خميلة"} — خانة واحدة: كلمة مرورك تحدد إن كنت موظفاً أو متجراً وتفتح حسابك.`}
          </p>
          <form onSubmit={submit} className="card3d !rounded-[24px] p-5 sm:p-6 mt-6 space-y-3.5">
            {bootstrap.needsSetup && (
              <div><label>اسم المدير</label>
                <input {...FIELDS.setupAdmin.displayName} aria-label="اسم المدير" placeholder="مثال: مدير خميلة" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required /></div>
            )}
            <div><label>كلمة مرورك الخاصة</label>
              <div className="relative">
                <input {...FIELDS.login.password} aria-label="كلمة المرور" type={showPw ? "text" : "password"} dir="ltr" className="text-left !pl-12"
                  autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" aria-label={showPw ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                  className="absolute left-1 top-1 w-10 h-10 grid place-items-center text-[#68766D]" onClick={() => setShowPw(!showPw)}>
                  {showPw ? <EyeOff size={19} /> : <Eye size={19} />}</button>
              </div>
            </div>
            {error && <p role="alert" className="bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
            {forgot && (
              <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-3 py-3 text-sm space-y-2.5">
                <p className="font-bold">استعادة كلمة المرور عبر Gmail المرتبط</p>
                <input aria-label="بريد Gmail المرتبط للاستعادة" dir="ltr" className="text-left" inputMode="email" placeholder="name@gmail.com"
                  value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} />
                <button type="button" className="btn btn-ghost w-full" disabled={busy} onClick={async () => {
                  if (!resetEmail.trim()) { setResetMsg("أدخل بريد Gmail المرتبط"); return; }
                  setBusy(true);
                  try { await api.requestPasswordReset({ email: resetEmail.trim() });
                    setResetMsg("إن تطابق بريد Gmail المرتبط أُنشئ رمز استعادة لكلمة مرور المدير صالح 15 دقيقة. الإرسال الآلي إلى Gmail بانتظار خدمة بريد إنتاجية في هذه الاستضافة، فاطلب الرمز من المدير الرئيسي (ينشئه من الإعدادات ← Gmail والنسخ الاحتياطي) ثم أدخله بالأسفل.");
                  } catch (e) { setResetMsg(errMsg(e)); }
                  setBusy(false);
                }}>طلب رمز الاستعادة</button>
                <input aria-label="رمز الاستعادة" dir="ltr" className="text-left" inputMode="numeric" placeholder="رمز الاستعادة (6 أرقام)"
                  value={resetCode} onChange={(e) => setResetCode(e.target.value)} />
                <input aria-label="كلمة المرور الجديدة" type="password" autoComplete="off" placeholder="كلمة المرور الجديدة"
                  value={resetPw} onChange={(e) => setResetPw(e.target.value)} />
                <button type="button" className="btn btn-gold w-full" disabled={busy} onClick={async () => {
                  setBusy(true);
                  try { await api.resetPasswordWithCode({ code: resetCode.trim(), newPassword: resetPw });
                    setResetMsg("تم تعيين كلمة المرور الجديدة وأُبطلت الجلسات السابقة — سجّل الدخول بها الآن.");
                    setPassword(""); setResetCode(""); setResetPw("");
                  } catch (e) { setResetMsg(errMsg(e)); }
                  setBusy(false);
                }}>تعيين كلمة مرور جديدة بالرمز</button>
                {resetMsg && <p role="status" className="font-semibold">{resetMsg}</p>}
              </div>)}
            <button type="submit" className="btn btn-ink w-full !py-3.5 text-base" disabled={busy}>
              {busy ? "جارٍ التحقق…" : bootstrap.needsSetup ? "إنشاء الحساب والدخول" : "دخول إلى خميلة"}
            </button>
            {!bootstrap.needsSetup && (
              <button type="button" className="w-full text-sm font-bold text-[#084A38] min-h-[40px]" onClick={() => setForgot(!forgot)}>نسيت كلمة المرور؟</button>
            )}
          </form>
          <button type="button" className="btn btn-ghost w-full mt-3" onClick={onTracking}>
            <PackageCheck size={18} /> متابعة طلب عميلة برمز المتابعة
          </button>
          <InstallAppButton />
          {!bootstrap.needsSetup && <p className="text-center text-xs text-[#68766D] mt-3">{hasOfflineCred()
            ? "هذا الجهاز مهيّأ: الدخول والتطبيق كامل يعملان دون إنترنت، والإنترنت للمزامنة فقط."
            : "أول دخول على هذا الجهاز يحتاج اتصالاً مرة واحدة، وبعدها يعمل التطبيق كاملاً دون نت."}</p>}
          <p className="text-center text-xs text-[#68766D] mt-4">KHAMILA — Crafted for Excellence</p>
        </div>
      </section>
    </div>
  );
}

const NAV: [string, string, Any, string?][] = [
  ["dashboard", "الرئيسية", Home],
  ["cashier", "الكاشير", ReceiptText, "create_invoice"],
  ["wallet", "محفظة المقاسات", Wallet],
  ["orders", "الطلبات", ClipboardList],
  ["stores", "المصممات والمتاجر", Store],
  ["workers", "قسم العمال", Shirt],
  ["wholesale", "الجملة", PackageCheck, "create_invoice"],
  ["inventory", "المخزون", Boxes],
  ["expenses", "المصروفات", WalletCards],
  ["staff", "الموظفون", Users],
  ["suppliers", "الموردون", Truck],
  ["closing", "الإقفال", LockKeyhole],
  ["reports", "التقارير والمحاسبة", BarChart3, "view_reports"],
  ["search", "البحث الموحد", Search],
  ["ai", "مساعد KH AI", Sparkles],
  ["settings", "الإعدادات", SettingsIcon],
];

const APP_VERSION = "2026.12.30-3";
/* المقدمة عند الفتح الجديد فقط: علامة الجلسة تمنع إعادتها عند التحديث داخل
   التطبيق أو زر «تحديث الآن»، ونوع التنقل reload يغطي أول تحديث من نسخة أقدم.
   الإغلاق الكلي يمسح sessionStorage فتظهر المقدمة عند الفتح التالي. */
let splashDecision: boolean | null = null;
function shouldShowSplash(hasHashToken: boolean): boolean {
  if (hasHashToken) return false;
  if (splashDecision !== null) return splashDecision;
  try {
    const shown = sessionStorage.getItem("khamila-splash-shown") === "1";
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const reloaded = nav?.type === "reload";
    splashDecision = !shown && !reloaded;
    sessionStorage.setItem("khamila-splash-shown", "1");
    if (!splashDecision) sessionStorage.removeItem("khamila-intro-audio-pending");
  } catch { splashDecision = true; }
  return splashDecision;
}
export function App() {
  useCopyGuard();
  useEffect(() => { initInstallCapture(); }, []);
  const queryClient = useQueryClient();
  const hashToken = typeof window !== "undefined" && window.location.hash.startsWith("#track=")
    ? decodeURIComponent(window.location.hash.slice(7)) : "";
  const [splash, setSplash] = useState(() => shouldShowSplash(!!hashToken));
  const [tracking, setTracking] = useState<string | null>(hashToken || null);
  // الدخول دائم بلا أي انتهاء زمني: جلسة الموظف والمتجر والعامل محفوظة على
  // الجهاز ويبقى صاحبها داخلاً بعد الإغلاق والخلفية مهما طال الوقت، ولا
  // يخرج إلا بزر تسجيل الخروج اليدوي.
  const [portal, setPortal] = useState<{ token: string; storeName: string } | null>(() => {
    try { const v = JSON.parse(localStorage.getItem("khamila-portal-session") || "null");
      return v?.token && v?.storeName ? v : null; } catch { return null; }
  });
  const [worker, setWorker] = useState<{ token: string } | null>(() => {
    try { const v = JSON.parse(localStorage.getItem("khamila-worker-session") || "null");
      return v?.token ? v : null; } catch { return null; }
  });
  const [session, setSession] = useState<Any>(() => {
    try { return JSON.parse(localStorage.getItem("khamila-session") || "null"); } catch { return null; }
  });
  const [page, setPage] = useState("dashboard");
  const [settingsTab, setSettingsTab] = useState<{ tab: string | null; key: number }>({ tab: null, key: 0 });
  const [cashierCfg, setCashierCfg] = useState<Any>({ type: "tailoring", preset: null, edit: null, key: 0 });
  const [invoiceId, setInvoiceId] = useState<number | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [afterSave, setAfterSave] = useState<Any>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  // مفاتيح «الجديد» العابر المعروضة في فتح التنبيهات الحالي: تُعلَّم مقروءة
  // عند الإغلاق فتختفي ولا ترجع؛ والمُخفاة محلياً حتى تصل قراءتها للخادم.
  const [notifSeenKeys, setNotifSeenKeys] = useState<string[]>([]);
  const [notifDismissed, setNotifDismissed] = useState<string[]>([]);
  const closeNotifRef = useRef<() => void>(() => setNotifOpen(false));
  const [toastMsg, setToastMsg] = useState("");
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [pendingOps, setPendingOps] = useState(() => listOutbox().length);
  const [, setCacheTick] = useState(0);
  const [autoPrintObj, setAutoPrintObj] = useState<Any>(null);
  // صوت مقدمة مُنع تلقائياً: يُشغَّل عند أول لمسة/ضغطة في شاشة الدخول
  useEffect(() => {
    const playPending = () => {
      try {
        if (sessionStorage.getItem("khamila-intro-audio-pending") !== "1") return;
        if (!loadSoundCfg().introEnabled) return;
        sessionStorage.removeItem("khamila-intro-audio-pending");
        playIntroSound();
      } catch { /* ignore */ }
    };
    window.addEventListener("pointerdown", playPending, { capture: true });
    window.addEventListener("touchstart", playPending, { capture: true, passive: true });
    window.addEventListener("keydown", playPending, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", playPending, { capture: true });
      window.removeEventListener("touchstart", playPending, { capture: true });
      window.removeEventListener("keydown", playPending, { capture: true });
    };
  }, []);
  // الأرقام الإنجليزية والعربية مقبولة في كل حقل رقمي/تاريخي وتُطبَّع لإنجليزية داخلياً
  useEffect(() => {
    const onBeforeInput = (e: Any) => {
      const t = e.target as Any;
      if (!t || t.tagName !== "INPUT") return;
      const mode = t.inputMode || t.getAttribute?.("inputmode") || "";
      if (!["numeric", "decimal", "tel"].includes(mode) && t.type !== "date") return;
      const raw = e.data ?? e.dataTransfer?.getData?.("text") ?? "";
      if (!raw || !/[٠-٩۰-۹٫٬]/.test(raw)) return;
      e.preventDefault();
      const normalized = normalizeDigits(raw);
      if (!document.execCommand?.("insertText", false, normalized)) {
        const start = t.selectionStart ?? t.value.length;
        t.setRangeText?.(normalized, start, t.selectionEnd ?? start, "end");
        t.dispatchEvent(new Event("input", { bubbles: true }));
      }
    };
    document.addEventListener("beforeinput", onBeforeInput, { capture: true });
    return () => document.removeEventListener("beforeinput", onBeforeInput, { capture: true });
  }, []);
  useEffect(() => {
    const on = () => { setOnline(true); scheduleSync(300); };
    const off = () => setOnline(false);
    const outboxChanged = () => { setPendingOps(listOutbox().length); setCacheTick((t) => t + 1); };
    const onSynced = (e: Any) => {
      setPendingOps(listOutbox().length);
      const n = Number(e?.detail?.count) || 0;
      if (n > 0) toast(`تمت مزامنة ${n} عملية مع السحابة`);
      void queryClient.invalidateQueries({ queryKey: ["state"] });
    };
    const onSyncFailed = (e: Any) => {
      setPendingOps(listOutbox().length);
      toast(`تعذّرت مزامنة «${e?.detail?.label || "عملية"}»: ${e?.detail?.error || ""} — محفوظة على الجهاز، راجع شريط المزامنة`);
    };
    const onNet = (e: Any) => setOnline(!!e?.detail?.ok);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener("khamila-net", onNet);
    window.addEventListener("khamila-outbox", outboxChanged);
    window.addEventListener("khamila-local-state", outboxChanged);
    window.addEventListener("khamila-synced", onSynced);
    window.addEventListener("khamila-sync-failed", onSyncFailed);
    scheduleSync(600);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off);
      window.removeEventListener("khamila-net", onNet);
      window.removeEventListener("khamila-outbox", outboxChanged);
      window.removeEventListener("khamila-local-state", outboxChanged);
      window.removeEventListener("khamila-synced", onSynced);
      window.removeEventListener("khamila-sync-failed", onSyncFailed); };
  }, []);

  const bootstrap = useQuery({ queryKey: ["bootstrap"], queryFn: () => api.bootstrap({}), retry: 1,
    refetchOnWindowFocus: true, refetchInterval: () => (navigator.onLine && !document.hidden ? 120000 : false) });
  const updateAvailable = !!bootstrap.data?.appVersion && bootstrap.data.appVersion !== APP_VERSION;
  const user = session?.user;
  const stateQ = useQuery({
    queryKey: ["state", user?.id],
    queryFn: () => api.getState({ actorId: user.id }),
    enabled: !!user && !tracking,
    retry: 1,
    // تحديث خلفي هادئ: العمل كله محلي فوري، والخادم للمزامنة بين الأجهزة فقط.
    refetchInterval: () => (navigator.onLine ? (document.hidden ? 120000 : 30000) : false),
    refetchOnWindowFocus: true,
  });
  useEffect(() => { if (user?.id) void loadLocalState(user.id); }, [user?.id]);
  useEffect(() => { if (stateQ.data && user?.id) setServerState(user.id, stateQ.data); }, [stateQ.data, user?.id]);
  const state: Any = (user?.id ? getLocalState(user.id) : null) || stateQ.data;
  const syncedSoundRef = useRef("");
  useEffect(() => {
    if (!state?.settings?.soundCfg) return;
    const key = JSON.stringify(normalizeSoundCfg(state.settings.soundCfg));
    if (syncedSoundRef.current === key) return; // لا نمسح اختياراً محلياً لم يُحفظ بعد
    syncedSoundRef.current = key;
    storeSoundCfg(normalizeSoundCfg(state.settings.soundCfg));
  }, [state?.settings?.soundCfg]);
  // Keep the signed-in user's permissions fresh from the server copy.
  const freshUser = state?.users?.find((u: Any) => u.id === user?.id) || user;

  function toast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 3600);
  }
  async function refresh() {
    // لا انتظار أبداً: الحفظ المحلي ظهر فعلاً في الواجهة، وجلب الخادم خلفي صامت
    if (navigator.onLine) void queryClient.invalidateQueries({ queryKey: ["state"] });
  }
  function can(perm: string) {
    return freshUser?.role === "super_admin" || (freshUser?.permissions || []).includes(perm);
  }
  // زر رجوع الجوال: يتنقل داخل التطبيق (يغلق النافذة ثم يرجع للشاشة السابقة ثم الرئيسية)
  const navStack = useRef<string[]>(["dashboard"]);
  const modalRef = useRef<Any>({});
  modalRef.current = { invoiceId, scanOpen, notifOpen, afterSave, menuOpen };
  function go(p: string) {
    if (p !== page) {
      navStack.current.push(p);
      try { window.history.pushState({ kh: navStack.current.length }, ""); } catch { /* ignore */ }
    }
    if (p !== "settings") setSettingsTab((s) => (s.tab ? { tab: null, key: s.key } : s));
    setPage(p); setMenuOpen(false); window.scrollTo({ top: 0 });
  }
  // بلا طابعة بلوتوث محفوظة: توجيه مرة واحدة لربطها من الإعدادات ← الأجهزة
  // المتصلة بدل نافذة طباعة النظام، وبعد الربط تُستخدم تلقائياً وصامتاً
  function openPrinterSettings() {
    setInvoiceId(null);
    setSettingsTab((s) => ({ tab: "devices", key: s.key + 1 }));
    go("settings");
  }
  useEffect(() => {
    try { window.history.replaceState({ kh: 1 }, ""); } catch { /* ignore */ }
    const onPop = () => {
      const m = modalRef.current;
      if (m.scanOpen) { setScanOpen(false); return; }
      if (m.notifOpen) { closeNotifRef.current(); return; }
      if (m.afterSave) { setAfterSave(null); return; }
      if (m.invoiceId) { setInvoiceId(null); return; }
      if (m.menuOpen) { setMenuOpen(false); return; }
      if (navStack.current.length > 1) {
        navStack.current.pop();
        setPage(navStack.current[navStack.current.length - 1] || "dashboard");
        window.scrollTo({ top: 0 });
      }
      // في الرئيسية بلا تاريخ: يتصرف الرجوع طبيعياً
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // فتح النوافذ يدفع حالة تاريخ حتى يغلقها زر الرجوع بدل الخروج
  const pushModal = () => { try { window.history.pushState({ kh: navStack.current.length, modal: true }, ""); } catch { /* ignore */ } };
  useEffect(() => { if (scanOpen || notifOpen || invoiceId || menuOpen || afterSave) pushModal(); }, [scanOpen, notifOpen, invoiceId, menuOpen, afterSave]);
  const [designerEdit, setDesignerEdit] = useState<Any>(null);
  const [autoPrintId, setAutoPrintId] = useState<number | null>(null);
  function newInvoice(type: string, preset: Any = null) {
    if (type === "store") { go("stores"); return; } // المصممات منفصلة تماماً عن كاشير المشغل
    setCashierCfg({ type, preset, edit: null, key: Date.now() });
    go("cashier");
  }
  const c = useMemo(() => ({
    state, user: freshUser, sessionId: session?.sessionId, can, refresh, toast, go,
    openPrinterSettings, initialSettingsTab: settingsTab.tab,
    openInvoice: (id: number) => setInvoiceId(id),
    openScan: () => setScanOpen(true),
    newInvoice,
    designerEditInvoice: designerEdit,
    clearDesignerEdit: () => setDesignerEdit(null),
    afterDesignerSave: (res: Any) => { if (res.queued) setAutoPrintObj(res); else setAutoPrintId(res.id); }, // طباعة تلقائية فوراً دون نافذة خيارات
  }), [state, freshUser, session, designerEdit, settingsTab]);

  // طابعة البلوتوث المحفوظة تُعاد وصلتها بصمت عند فتح التطبيق، فتكون جاهزة
  // لطباعة فواتير المتجر فوراً دون ربط جديد ودون أي نافذة
  const printerReconnectRef = useRef(false);
  useEffect(() => {
    if (!state?.settings || !freshUser?.id || printerReconnectRef.current) return;
    printerReconnectRef.current = true;
    void ensurePrinterConnected(state.settings);
  }, [state?.settings, freshUser?.id]);

  const autoPrintInvoice = autoPrintObj || (autoPrintId ? state?.invoices?.find((i: Any) => i.id === autoPrintId) : null);
  async function markPrintedNow(inv: Any) {
    if (!inv?.id || !freshUser?.id) return;
    try { await api.markPrinted({ actorId: freshUser.id, invoiceId: inv.id }); await refresh(); }
    catch { /* تبقى النقطة حمراء إن فشل التعليم */ }
  }
  useEffect(() => {
    if (!autoPrintInvoice || autoPrintInvoice.type === "store") return; // المتجر: يدخل طابور الطباعة الخلفية دون عرض
    const t = setTimeout(async () => {
      if (printerConnected()) {
        try {
          await printViaBluetooth(await escposForInvoice(state, autoPrintInvoice,
            sizeForType(state.settings, autoPrintInvoice.type), printCfg(state.settings).customWidthMm));
          await markPrintedNow(autoPrintInvoice);
          toast("طُبعت الفاتورة على طابعة البلوتوث");
          return;
        } catch { /* رجوع لطباعة المتصفح */ }
      }
      await markPrintedNow(autoPrintInvoice);
      try { window.print(); } catch { /* معاينة الطباعة ظاهرة */ }
    }, 700);
    return () => clearTimeout(t);
  }, [autoPrintInvoice?.id]);
  // صوت تنبيه الأدمن: طلب/دفعة جديدة من بوابة متجر، أو تنبيه باقٍ ظهر الآن
  // (طلب متجر بلا طباعة بعد ٣ أيام، قرب/فوات التسليم، دين بعد ٥/١٠ أيام)
  const seenNotifRef = useRef<{ userId: number; keys: Set<string> } | null>(null);
  useEffect(() => unlockNotificationAudio(), []);
  useEffect(() => {
    if (!state || !freshUser?.id || portal !== null) return;
    const fresh = computeNotifications(state, can).filter((n: Any) => n.alertSound);
    if (!seenNotifRef.current || seenNotifRef.current.userId !== freshUser.id) {
      seenNotifRef.current = { userId: freshUser.id, keys: new Set(fresh.map((n: Any) => n.key)) };
      return; // أول تحميل: خط أساس بلا صوت
    }
    const arrived = fresh.filter((n: Any) => !seenNotifRef.current!.keys.has(n.key));
    for (const n of fresh) seenNotifRef.current.keys.add(n.key);
    if (!arrived.length) return;
    if (state.settings?.notificationSound !== false)
      playNotificationSound({ ...normalizeSoundCfg(state.settings?.soundCfg), notificationEnabled: true });
    toast(arrived[0].title);
    if (document.hidden) showBrowserNotification(arrived[0].title, arrived[0].sub || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, portal]);
  // ماسح الباركود عالمياً: في أي قسم من التطبيق، المسح يسلّم الطلب فوراً دون تأكيد أو دخول قسم معين
  const scanBusyRef = useRef("");
  useEffect(() => {
    if (!state || !freshUser?.id || portal !== null || scanOpen) return;
    const sc = scannerCfg(state.settings);
    if (sc.wedgeEnabled === false) return;
    const inScanTest = () => !!(document.activeElement as Any)?.dataset?.scanTest;
    const deliverByCode = async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code || scanBusyRef.current === code || inScanTest()) return; // حقل اختبار الماسح في الإعدادات لا يغيّر أي حالة
      scanBusyRef.current = code;
      setTimeout(() => { if (scanBusyRef.current === code) scanBusyRef.current = ""; }, 3000);
      try {
        // أولاً من البيانات المحلية: يعمل حتى دون اتصال (confirmScan تُحفظ وتُزامَن تلقائياً)
        const local = (state.invoices || []).find((i: Any) =>
          i.barcode === code || String(i.number).toLowerCase() === code.toLowerCase() || i.trackingToken === code);
        if (local) {
          scanFeedback(sc);
          if (local.cancelled) { toast(`فاتورة ${local.number} ملغاة`); return; }
          if (local.receiptStatus === "received") { toast(`طلب ${local.customerName} (${local.number}) تم تسليمه مسبقاً`); return; }
          await api.confirmScan({ actorId: freshUser.id, invoiceId: local.id, step: "deliver" });
          await refresh();
          toast(`تم تسليم طلب ${local.customerName} (${local.number})${local.payload?.printed ? "" : " — تنبيه: الفاتورة لم تُطبع بعد"}`);
          return;
        }
        const r: Any = await api.scanBarcode({ actorId: freshUser.id, code });
        scanFeedback(sc);
        if (r.next === "deliver") {
          await api.confirmScan({ actorId: freshUser.id, invoiceId: r.invoice.id, step: "deliver" });
          await refresh();
          toast(`تم تسليم طلب ${r.invoice.customerName} (${r.invoice.number})${r.invoice.printed ? "" : " — تنبيه: الفاتورة لم تُطبع بعد"}`);
        } else if (r.next === "cancelled") toast(`فاتورة ${r.invoice.number} ملغاة`);
        else toast(`طلب ${r.invoice.customerName} (${r.invoice.number}) تم تسليمه مسبقاً`);
      } catch (e) { toast(errMsg(e)); }
    };
    const offBle = onBleScan((code) => { void deliverByCode(code); });
    let buf = ""; let times: number[] = []; let timer: Any = null;
    const pattern = /^(KH\d{6,}|KH-[TAS]-\d{3,}|[0-9a-f]{32})$/i;
    const evaluate = (e: KeyboardEvent | null) => {
      const code = buf; const ts = times; buf = ""; times = [];
      if (!pattern.test(code) || ts.length < 6) return;
      const avg = ((ts[ts.length - 1] ?? 0) - (ts[0] ?? 0)) / Math.max(1, ts.length - 1);
      if (avg > (Number(sc.speedThresholdMs) || 50) + 30) return; // كتابة يدوية بطيئة — ليست مسحاً
      if (inScanTest()) return; // اختبار الماسح في الإعدادات: عرض فقط دون تسليم
      if (e) { e.preventDefault(); e.stopPropagation(); }
      // إزالة كود المسح من أي حقل مركّز كُتب فيه حتى لا يلوّث الإدخال
      const t = document.activeElement as Any;
      if (t && typeof t.value === "string" && t.value.toUpperCase().endsWith(code.toUpperCase())) {
        const next = t.value.slice(0, t.value.length - code.length);
        const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(t), "value")?.set;
        if (setter) setter.call(t, next); else t.value = next;
        t.dispatchEvent(new Event("input", { bubbles: true }));
      }
      void deliverByCode(code);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Enter" || e.key === "Tab") { if (buf) evaluate(e); return; }
      if (e.key.length !== 1) return;
      const now = Date.now();
      if (times.length && now - (times[times.length - 1] ?? 0) > 300) { buf = ""; times = []; }
      buf += e.key; times.push(now);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => evaluate(null), 160); // ماسح بلا مفتاح إنهاء
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => { window.removeEventListener("keydown", onKey, { capture: true }); offBle(); if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, portal, scanOpen, freshUser?.id]);
  // رابط متابعة العميل يعلو على كل شيء: حالة الطلب فقط، بلا أي مدخل
  // لحساب الفريق أو المتجر أو العامل حتى على جهاز مسجّل دخوله.
  if (tracking !== null) return <TrackingView initialToken={tracking} onExit={tracking ? undefined : () => setTracking(null)} />;
  if (worker !== null) return <WorkerView token={worker.token} onExit={() => {
    localStorage.removeItem("khamila-worker-session"); setWorker(null); }} />;
  if (portal !== null) return <StorePortalView token={portal.token} storeName={portal.storeName} onExit={() => {
    localStorage.removeItem("khamila-portal-session"); setPortal(null); }} />;
  if (splash) return <Splash onDone={() => setSplash(false)} />;
  if (bootstrap.isPending && online && !hasOfflineCred() && !hasPortalCred()) return <div className="min-h-dvh grid place-items-center"><Logo size={72} /></div>;
  const handleLogin = (res: Any) => {
    // مفاتيح القفل الزمني القديمة تُمسح نهائياً — لا قفل بعد اليوم
    for (const k of ["khamila-hidden-at", "khamila-last-active", "khamila-login-date"])
      localStorage.removeItem(k);
    if (res?.kind === "worker") {
      localStorage.removeItem("khamila-session");
      localStorage.removeItem("khamila-portal-session");
      localStorage.setItem("khamila-worker-session", JSON.stringify({ token: res.token }));
      setSession(null); setPortal(null); setWorker({ token: res.token }); return;
    }
    if (res?.kind === "store") {
      localStorage.removeItem("khamila-session");
      localStorage.removeItem("khamila-worker-session");
      // رمز دون اتصال مؤقت لا يُحفظ دائماً؛ الرمز الحقيقي يبقى بلا انتهاء
      if (String(res.token || "").startsWith("ps_"))
        localStorage.setItem("khamila-portal-session",
          JSON.stringify({ token: res.token, storeName: res.storeName || "" }));
      setSession(null); setWorker(null);
      setPortal({ token: res.token, storeName: res.storeName || "" }); return;
    }
    localStorage.removeItem("khamila-portal-session");
    localStorage.removeItem("khamila-worker-session");
    localStorage.setItem("khamila-session", JSON.stringify(res));
    setPortal(null); setWorker(null);
    setSession(res);
    queryClient.invalidateQueries();
    // مزامنة عمليات دون اتصال فور إعادة الدخول باتصال
    if (navigator.onLine && !String(res.sessionId || "").startsWith("offline:"))
      setTimeout(() => syncOutbox().then(() => { setPendingOps(listOutbox().length); queryClient.invalidateQueries(); }), 300);
  };
  if (!user) {
    return <Login bootstrap={bootstrap.data || { needsSetup: false }} onTracking={() => setTracking("")} onLogin={handleLogin} />;
  }
  if (!state) {
    return <div className="min-h-dvh grid place-items-center px-6 text-center">
      <div><Logo size={72} /><p className="text-[#68766D] mt-4">جارٍ تحميل بيانات خميلة…</p>
      {stateQ.error && <><p className="text-[#B3402E] mt-2">{errMsg(stateQ.error)}</p>
        <button type="button" className="btn btn-ink mt-4" onClick={() => { localStorage.removeItem("khamila-session"); setSession(null); }}>تسجيل الخروج والمحاولة من جديد</button></>}
      </div></div>;
  }

  const alerts = computeAlerts(state).filter((a: Any) => ["late", "due", "ready", "stock"].includes(a.kind)); // تشغيلية فقط — لا أرقام مالية خارج الإقفال/التقارير
  const notifications = computeNotifications(state, can);
  const readKeys = new Set<string>(state.notificationReads || []);
  const dismissedKeys = new Set<string>(notifDismissed);
  const seenThisOpen = new Set<string>(notifSeenKeys);
  // الباقي يظهر دائماً حتى يُحل؛ العابر يظهر حتى يُرى مرة في التنبيهات ثم يختفي
  const visibleNotifications = notifications.filter((n: Any) =>
    n.persistent || seenThisOpen.has(n.key) || (!readKeys.has(n.key) && !dismissedKeys.has(n.key)));
  const persistentNotifications = visibleNotifications.filter((n: Any) => n.persistent);
  const transientNotifications = visibleNotifications.filter((n: Any) => !n.persistent);
  const notifCount = persistentNotifications.length
    + transientNotifications.filter((n: Any) => !readKeys.has(n.key) && !dismissedKeys.has(n.key)).length;
  async function markRead(keys: string[]) {
    if (!keys.length) return;
    try { await api.markNotificationsRead({ actorId: freshUser.id, keys }); await refresh(); } catch { /* تبقى مخفية محلياً وتُزامَن قراءتها لاحقاً */ }
  }
  function openNotifications() {
    setNotifSeenKeys(notifications
      .filter((n: Any) => !n.persistent && !readKeys.has(n.key) && !dismissedKeys.has(n.key))
      .map((n: Any) => n.key));
    setNotifOpen(true);
  }
  function closeNotifications() {
    const keys = notifSeenKeys;
    setNotifOpen(false);
    setNotifSeenKeys([]);
    if (keys.length) {
      setNotifDismissed((prev) => [...new Set([...prev, ...keys])]);
      void markRead(keys);
    }
  }
  closeNotifRef.current = closeNotifications;
  const notifItem = (n: Any) => (
    <li key={n.key}>
      <button type="button" className={`w-full text-right border rounded-2xl px-4 py-3 ${n.persistent ? "bg-[#FFFFFF] border-[#D8CBB2]" : "bg-white border-[#DCE4DE]"}`}
        onClick={() => {
          closeNotifications();
          if (n.invoiceId) setInvoiceId(n.invoiceId);
          else if (n.go) go(n.go);
        }}>
        <span className="flex items-center gap-2 flex-wrap">
          {!n.persistent && <span className="w-2.5 h-2.5 rounded-full bg-[#B3402E] shrink-0" aria-label="جديد" />}
          <span className={`badge ${n.tone === "danger" ? "b-danger" : n.tone === "warn" ? "b-warn" : "b-gold"}`}>{n.title}</span>
        </span>
        <span className="block text-sm text-[#4A5A51] mt-1.5">{n.sub}</span>
      </button>
    </li>
  );
  const currentInvoice = invoiceId ? state.invoices.find((i: Any) => i.id === invoiceId) : null;
  const savedInvoice = afterSave ? state.invoices.find((i: Any) => i.id === afterSave.res.id) : null;
  const visibleNav = NAV.filter(([, , , perm]) => !perm || can(perm) || perm === "view_reports" && can("view_profits"));

  function logout() {
    // الخروج اليدوي فوري دائماً: لا انتظار لخادم أو شبكة أبداً (كان الزر
    // يعلّق إن تأخر الرد). إلغاء الرمز خادمياً يجري في الخلفية بمهلة صارمة،
    // وإن فشل يبقى الخروج المحلي نافذاً كما ضغطه المستخدم.
    const actorId = freshUser.id;
    const sid = session.sessionId;
    void Promise.race([
      api.logout({ actorId, sessionId: sid }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000)),
    ]).catch(() => { /* الخروج المحلي تمّ فعلاً */ });
    localStorage.removeItem("khamila-session");
    for (const k of ["khamila-hidden-at", "khamila-last-active", "khamila-login-date"])
      localStorage.removeItem(k);
    setPendingOps(listOutbox().length);
    setSession(null);
    queryClient.clear();
  }

  const pageEl = (() => {
    switch (page) {
      case "cashier": return (
        <div>
          <div className="flex items-end justify-between mb-4">
            <div><h2 className="text-2xl font-bold">{cashierCfg.edit ? `تعديل فاتورة ${cashierCfg.edit.number}` : "الكاشير"}</h2>
              <p className="text-[#68766D] text-sm">تفصيل وتعديلات لعميلات المشغل فقط — المصممات في قسمها المستقل</p>
              <div className="gold-line w-24 mt-2 !h-[3px] rounded-full" style={{ background: "linear-gradient(90deg,#0B5C46,transparent)" }} /></div>
            <button type="button" className="btn btn-ghost" onClick={() => setScanOpen(true)}><ScanBarcode size={18} /> مسح</button>
          </div>
          <Cashier key={cashierCfg.key} state={state} user={freshUser} initialType={cashierCfg.type}
            editInvoice={cashierCfg.edit}
            presetCustomer={cashierCfg.preset?.customer || null}
            toast={toast}
            onSaved={async (res: Any, type: string) => {
              await refresh();
              if (cashierCfg.edit) { toast("تم حفظ تعديل الفاتورة دون خصم مزدوج"); setInvoiceId(res.id); go("orders"); }
              else {
                const ic = invoiceCfg(state.settings);
                const auto = type === "tailoring" ? ic.autoPrintTailoring : type === "alteration" ? ic.autoPrintAlteration : ic.autoPrintStore;
                if (auto) { if (res.queued) setAutoPrintObj(res); else setAutoPrintId(res.id); }
                else setAfterSave({ res, type });
              }
            }} />
        </div>
      );
      case "wallet": return <WalletSection c={c} />;
      case "orders": return <Orders c={c} />;
      case "stores": return <Stores c={c} />;
      case "workers": return <WorkersSection c={c} />;
      case "wholesale": return <WholesaleSection c={c} />;
      case "inventory": return <Inventory c={c} />;
      case "expenses": return <Expenses c={c} />;
      case "staff": return <Staff c={c} />;
      case "suppliers": return <Suppliers c={c} />;
      case "closing": return <Closing c={c} />;
      case "reports": return <Reports c={c} />;
      case "search": return <GlobalSearch c={c} />;
      case "ai": return <AiAssistant c={c} />;
      case "settings": return <SettingsSection key={settingsTab.key} c={c} />;
      default: return <Dashboard c={c} />;
    }
  })();

  const navButton = ([key, label, Icon]: Any, mobile = false) => (
    <button key={key} type="button" onClick={() => go(key)} aria-current={page === key ? "page" : undefined}
      className={mobile ? `bottom-nav-btn ${page === key ? "on" : ""}` : `side-nav-btn ${page === key ? "on" : ""}`}>
      {mobile
        ? <><span className="bn-pill"><Icon size={21} /></span><span>{label}</span></>
        : <><Icon size={19} className={page === key ? "text-[#CBE0D4]" : ""} /><span>{label}</span></>}
      {key === "wallet" && !mobile && <span className="mr-auto badge b-gold">{state.customers.length}</span>}
      {key === "orders" && !mobile && (() => {
        const incoming = state.invoices.filter((i: Any) => !i.cancelled && i.payload?.source === "store_portal" && !i.payload?.printed).length;
        const late = alerts.filter((a: Any) => a.kind === "late").length;
        return incoming > 0
          ? <span className="mr-auto badge b-danger"><span className="w-2 h-2 rounded-full bg-white inline-block" /> {incoming} وارد لم يُطبع</span>
          : late > 0 ? <span className="mr-auto badge b-danger">{late} متأخر</span> : null;
      })()}
    </button>
  );

  return (
    <div className="min-h-dvh">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div className="flex">
        <aside className="hidden xl:flex flex-col w-72 shrink-0 sticky top-0 h-dvh p-4 ink-panel !rounded-none">
          <div className="relative py-3"><Logo size={62} dark /></div>
          <p className="relative text-center text-xs text-white/55 -mt-1 mb-3">{state.settings.businessName} · نظام إدارة المشاغل</p>
          <button type="button" aria-label="التنبيهات" onClick={openNotifications}
            className="side-nav-btn relative mb-1">
            <Bell size={19} /><span>التنبيهات</span>
            {notifCount > 0 && <span className="mr-auto min-w-5 h-5 px-1 rounded-full bg-[#B3402E] text-white text-[11px] font-bold grid place-items-center num">{notifCount}</span>}
          </button>
          <nav className="space-y-1 overflow-y-auto no-scrollbar flex-1" aria-label="أقسام خميلة">
            {visibleNav.map((n) => navButton(n))}
          </nav>
          <div className="relative border-t border-[#CBE0D4]/25 pt-3 mt-2">
            <div className="flex items-center gap-3 px-2">
              <span className="w-10 h-10 rounded-xl grid place-items-center bg-[#CBE0D4]/18 border border-[#CBE0D4]/40 text-[#CBE0D4] font-bold">{freshUser.displayName.slice(0, 1)}</span>
              <div className="flex-1 min-w-0"><p className="font-bold truncate">{freshUser.displayName}</p>
                <p className="text-xs text-white/55">{freshUser.role === "super_admin" ? "مدير رئيسي" : "موظف"}</p></div>
              <button type="button" aria-label="تسجيل الخروج" className="w-10 h-10 grid place-items-center rounded-xl bg-white/8 border border-white/20 text-[#F0B8AC]" onClick={logout}>
                <LogOut size={18} /></button>
            </div>
            <p className={`flex items-center gap-1.5 text-xs mt-2.5 px-2 ${online ? "text-[#9FD8B8]" : "text-[#F0B8AC]"}`}>
              {online ? <Wifi size={14} /> : <WifiOff size={14} />}
              {online ? (pendingOps > 0 ? `جارٍ مزامنة ${pendingOps} عملية…` : "متصل — البيانات محفوظة على الخادم") : `غير متصل — العمليات تُحفظ محلياً وتُزامَن تلقائياً${pendingOps ? ` (${pendingOps} بانتظار المزامنة)` : ""}`}
            </p>
          </div>
        </aside>

        <main className="flex-1 min-w-0 px-3.5 sm:px-6 pt-4 mx-auto w-full pb-28 xl:pb-10 max-w-[1400px] min-h-dvh">
          {page === "dashboard" && <header className="xl:hidden flex items-center justify-between gap-2 mb-4">
            <Logo size={46} />
            <div className="flex items-center gap-2">
              <span className={`badge ${online ? "b-ok" : "b-danger"}`}>{online ? <Wifi size={13} /> : <WifiOff size={13} />}{online ? "متصل" : "غير متصل"}</span>
              <button type="button" aria-label="التنبيهات" className="relative w-11 h-11 grid place-items-center rounded-full bg-white border border-[#DCE4DE]" onClick={openNotifications}>
                <Bell size={19} />
                {notifCount > 0 && <span className="absolute -top-1 -left-1 min-w-5 h-5 px-1 rounded-full bg-[#B3402E] text-white text-[11px] font-bold grid place-items-center num">{notifCount}</span>}
              </button>
              <button type="button" aria-label="تسجيل الخروج" className="w-11 h-11 grid place-items-center rounded-full bg-white border border-[#DCE4DE] text-[#B3402E]" onClick={logout}>
                <LogOut size={18} /></button>
            </div>
          </header>}
          {!online && <p role="alert" className="bg-[#fdf3e3] text-[#8a5a12] rounded-2xl px-4 py-3 font-semibold text-sm mb-4">
            أنت دون اتصال الآن — التطبيق كامل يعمل على الجهاز: فواتير ومصممات ومحفظة ومخزون ومصروفات وإقفال وطباعة. كل عملية تُحفظ فوراً على الجهاز وتُزامَن تلقائياً عند عودة الإنترنت دون تكرار.{pendingOps > 0 ? ` بانتظار المزامنة: ${pendingOps} عملية.` : ""}</p>}
          {online && pendingOps > 0 && listFailedOps().length === 0 && (getSyncStatus().needsAuth
            ? <p role="alert" className="bg-[#fdf3e3] text-[#8a5a12] rounded-2xl px-4 py-3 font-semibold text-sm mb-4">
                محفوظ على الجهاز — {pendingOps} عملية بانتظار إتمام مزامنتها مع السحابة، ولن تضيع. واصل العمل كما أنت.</p>
            : <p role="status" className="bg-[#fdf3e3] text-[#8a5a12] rounded-2xl px-4 py-3 font-semibold text-sm mb-4">
                محفوظ على الجهاز — جارٍ مزامنة {pendingOps} عملية في الخلفية الآن، واصل العمل دون انتظار…</p>)}
          {listFailedOps().length > 0 && (
            <div role="alert" className="bg-[#fbeae6] border border-[#f0cfc7] rounded-2xl px-4 py-3 mb-4">
              <p className="font-bold text-[#B3402E] text-sm">عمليات محفوظة على الجهاز تعذّرت مزامنتها ({listFailedOps().length}) — لم تُحذف:</p>
              <ul className="mt-1.5 space-y-1 text-sm text-[#7c2d1e]">
                {listFailedOps().map((o) => <li key={o.opId}><b>{o.label}</b>: {o.failed}</li>)}
              </ul>
              <div className="flex flex-wrap gap-2 mt-2.5">
                <button type="button" className="btn btn-ink !min-h-[40px] !px-4 text-sm" onClick={() => retryFailedOps()}>إعادة محاولة المزامنة</button>
                {listFailedOps().map((o) => (
                  <button key={o.opId} type="button" className="btn btn-danger !min-h-[40px] !px-4 text-sm"
                    aria-label={`تجاهل عملية ${o.label} الفاشلة`}
                    onClick={() => { discardOp(o.opId); toast("تم تجاهل العملية — حدّث الصفحة لعرض حالة الخادم"); }}>
                    تجاهل «{o.label}»</button>
                ))}
              </div>
            </div>
          )}
          {page !== "dashboard" && (
            <div className="flex items-center gap-3 mb-4 sticky top-0 z-30 bg-[var(--bg)]/92 backdrop-blur py-2 -mx-1 px-1">
              <button type="button" aria-label="رجوع خطوة للخلف" onClick={() => window.history.back()}
                className="btn btn-ghost !min-h-[44px] !px-3.5 shrink-0"><ChevronRight size={18} /> رجوع</button>
              <p className="font-bold text-lg truncate">{NAV.find(([k]) => k === page)?.[1] || ""}</p>
            </div>
          )}
          {pageEl}
          {page === "dashboard" && <footer className="text-center text-xs text-[#68766D] mt-10">
            <span className="serif-latin tracking-[.3em]">KHAMILA</span> — Crafted for Excellence
          </footer>}
        </main>
      </div>

      <nav className="xl:hidden fixed bottom-0 inset-x-0 z-40 bottom-nav pb-safe" aria-label="التنقل الرئيسي">
        <div className="flex px-1">
          {visibleNav.filter(([k]) => ["dashboard", "cashier", "wallet", "orders"].includes(k)).map((n) => navButton(n, true))}
          <button type="button" onClick={() => setMenuOpen(true)} className="bottom-nav-btn">
            <span className="bn-pill"><Menu size={21} /></span><span>المزيد</span>
          </button>
        </div>
      </nav>

      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--bg)] xl:hidden" role="dialog" aria-modal="true" aria-label="كل أقسام خميلة">
          <div className="h-full p-5 pb-[max(2.5rem,env(safe-area-inset-bottom))] overflow-y-auto fade-up">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3"><Logo size={44} />
                <div><p className="font-bold">{freshUser.displayName}</p>
                <p className="text-xs text-[#68766D]">{freshUser.role === "super_admin" ? "مدير رئيسي" : "موظف"} · {state.settings.businessName}</p></div></div>
              <button type="button" aria-label="إغلاق القائمة" className="w-10 h-10 grid place-items-center rounded-full bg-white border border-[#DCE4DE]" onClick={() => setMenuOpen(false)}>
                <X size={19} /></button>
            </div>
            <div className="grid grid-cols-2 min-[420px]:grid-cols-3 md:grid-cols-4 gap-2.5 stagger">
              {visibleNav.map(([key, label, Icon]: Any) => (
                <button key={key} type="button" onClick={() => go(key)}
                  className={`rounded-[20px] p-3.5 flex flex-col items-center gap-2 font-bold text-[13px] min-h-[92px] transition active:scale-[.97] ${page === key ? "ink-panel text-[#EDF3EE]" : "card3d"}`}>
                  <Icon size={23} className={page === key ? "text-[#BFD9CC]" : "text-[#084A38]"} />{label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {currentInvoice && (
        <InvoiceDetail state={state} user={freshUser} inv={currentInvoice} can={can} refresh={refresh} toast={toast}
          onNeedPrinter={openPrinterSettings}
          onClose={() => setInvoiceId(null)}
          onEdit={(inv: Any) => { setInvoiceId(null); if (inv.type === "store") { setDesignerEdit(inv); go("stores"); } else { setCashierCfg({ type: inv.type, preset: null, edit: inv, key: Date.now() }); go("cashier"); } }} />
      )}
      {scanOpen && (
        <ScanModal state={state} user={freshUser} refresh={refresh} toast={toast}
          onClose={() => setScanOpen(false)}
          openInvoice={(id: number) => { setScanOpen(false); setInvoiceId(id); }} />
      )}
      {/* فاتورة المتجر بعد الحفظ: تدخل طابور الطباعة الخلفية فوراً دون عرضها، والواجهة حرة مباشرة */}
      <StoreAutoPrint invoice={autoPrintInvoice} state={state} userId={freshUser.id} toast={toast}
        onNeedPrinter={openPrinterSettings}
        clear={() => { setAutoPrintId(null); setAutoPrintObj(null); }} />
      {autoPrintInvoice && autoPrintInvoice.type !== "store" && (
        <Modal title={`فاتورة ${autoPrintInvoice.number} — جارٍ الطباعة`} onClose={() => { setAutoPrintId(null); setAutoPrintObj(null); }} wide>
          <div className="bg-[#EFE9DD] rounded-2xl p-3 overflow-x-auto">
            <InvoicePrint state={state} inv={autoPrintInvoice} size={sizeForType(state.settings, autoPrintInvoice.type)} />
          </div>
          <div className="flex gap-2 mt-4">
            <button type="button" className="btn btn-ink flex-1" onClick={async () => {
              if (printerConnected()) {
                try { await printViaBluetooth(await escposForInvoice(state, autoPrintInvoice, sizeForType(state.settings, autoPrintInvoice.type), printCfg(state.settings).customWidthMm)); await markPrintedNow(autoPrintInvoice); toast("طُبعت على طابعة البلوتوث"); return; }
                catch { toast("تعذّرت طباعة البلوتوث — طباعة المتصفح"); }
              }
              await markPrintedNow(autoPrintInvoice);
              window.print();
            }}><Printer size={18} /> طباعة مرة أخرى</button>
            <button type="button" className="btn btn-gold flex-1" onClick={() => { setAutoPrintId(null); setAutoPrintObj(null); }}>تم — فاتورة جديدة</button>
          </div>
        </Modal>
      )}
      {afterSave && (
        <Modal title="تم حفظ الفاتورة بنجاح" onClose={() => setAfterSave(null)}>
          <div className="text-center">
            <span className="mx-auto w-16 h-16 rounded-full grid place-items-center bg-[#e2f0e8] text-[#1E7A52]"><CheckCircle2 size={32} /></span>
            <p className="font-bold text-xl mt-3">فاتورة <span className="num">{afterSave.res.number}</span></p>
            <p className="text-[#68766D] text-sm mt-1">الإجمالي {fmt(afterSave.res.total, state.settings.currency)} ·
              المدفوع {fmt(afterSave.res.paid, state.settings.currency)} ·
              المتبقي {fmt(afterSave.res.remaining, state.settings.currency)}</p>
            <div className="mt-4"><QrImg text={trackingUrl(afterSave.res.trackingToken, state.settings.publicBaseUrl) || afterSave.res.trackingToken} size={110} /></div>
            <p className="text-xs text-[#68766D] mt-2">باركود الطلب: <span className="num font-bold">{afterSave.res.barcode}</span></p>
            {!online && <p className="text-sm text-[#084A38] font-semibold mt-3">محفوظة على الجهاز برقمها وباركودها — تُطبع وتُمسح الآن، وتُزامَن تلقائياً عند عودة الإنترنت دون تكرار.</p>}
          </div>
          {invoiceCfg(state.settings).whatsappPrompt && <p className="font-bold mt-5 mb-2">هل تريد إرسال الفاتورة إلى العميل عبر واتساب؟</p>}
          <div className="grid gap-2 mt-4">
            {invoiceCfg(state.settings).whatsappPrompt && (savedInvoice && whatsappLink(state, savedInvoice).href
              ? <button type="button" className="btn btn-ink w-full" onClick={() => void openTrackingWhatsapp(state, savedInvoice, toast)}>
                  <MessageCircle size={18} /> إرسال الآن عبر واتساب</button>
              : <button type="button" className="btn btn-ghost w-full" disabled>لا يوجد رقم جوال للإرسال</button>)}
            <button type="button" className="btn btn-gold w-full" onClick={() => {
              const res = afterSave.res; setAfterSave(null);
              if (res.queued) setAutoPrintObj(res); else setInvoiceId(res.id);
            }}>
              <Printer size={18} /> معاينة وطباعة الفاتورة
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => { const t = afterSave.type; setAfterSave(null); if (t === "store") go("stores"); else newInvoice(t); }}>
                <Plus size={17} /> فاتورة جديدة</button>
              <button type="button" className="btn btn-ghost" onClick={() => { setAfterSave(null); go("orders"); }}>
                <ClipboardList size={17} /> الطلبات</button>
            </div>
            {invoiceCfg(state.settings).whatsappPrompt && <button type="button" className="btn w-full text-[#68766D]" onClick={() => setAfterSave(null)}>عدم الإرسال</button>}
          </div>
        </Modal>
      )}
      {notifOpen && (
        <Modal title={`التنبيهات${notifCount ? ` (${notifCount})` : ""}`} onClose={closeNotifications} wide>
          {visibleNotifications.length === 0
            ? <div className="text-center py-8">
                <span className="mx-auto w-16 h-16 rounded-2xl grid place-items-center bg-[#EFF3F0] text-[#0B5C46]"><Bell size={28} /></span>
                <p className="font-bold text-lg mt-4">لا تنبيهات</p>
                <p className="text-[#68766D] text-sm mt-1">لا شيء متأخر، ولا جديد لم يُرَ بعد.</p>
              </div>
            : <div className="space-y-5 max-h-[70dvh] overflow-y-auto">
                {persistentNotifications.length > 0 && (
                  <section aria-label="تنبيهات تحتاج متابعة">
                    <h4 className="font-bold flex items-center gap-2 flex-wrap">
                      تحتاج متابعة
                      <span className="badge b-danger">{persistentNotifications.length}</span>
                      <span className="text-xs font-semibold text-[#68766D]">تبقى هنا حتى تُحل في النظام</span>
                    </h4>
                    <ul className="space-y-2 mt-2.5">{persistentNotifications.map(notifItem)}</ul>
                  </section>
                )}
                {transientNotifications.length > 0 && (
                  <section aria-label="إشعارات جديدة">
                    <h4 className="font-bold flex items-center gap-2 flex-wrap">
                      جديد
                      <span className="badge b-gold">{transientNotifications.length}</span>
                      <span className="text-xs font-semibold text-[#68766D]">يختفي بعد إغلاق التنبيهات ولا يرجع</span>
                    </h4>
                    <ul className="space-y-2 mt-2.5">{transientNotifications.map(notifItem)}</ul>
                  </section>
                )}
              </div>}
        </Modal>
      )}
      {updateAvailable && (
        <div role="status" className="fixed z-[70] top-3 inset-x-4 sm:inset-x-auto sm:left-6 sm:max-w-sm bg-[#0E1F18] text-[#EFF3F0] rounded-2xl px-4 py-3 shadow-2xl fade-up flex items-center gap-3">
          <span className="font-semibold text-sm flex-1">يتوفر تحديث جديد للتطبيق (إصدار {bootstrap.data.appVersion}) — حدّث لتحميل أحدث نسخة دون إعادة تثبيت، وبياناتك محفوظة.</span>
          <button type="button" className="btn btn-gold !min-h-[40px] shrink-0" onClick={() => window.location.reload()}>تحديث الآن</button>
        </div>
      )}
      {page === "dashboard" && !scanOpen && (
        <button type="button" aria-label="مسح باركود بالكاميرا — تسليم فوري" onClick={() => setScanOpen(true)}
          className="fixed z-40 left-4 bottom-safe-offset-24 xl:bottom-6 w-14 h-14 rounded-full bg-[#0E1F18] text-[#BFD9CC] shadow-2xl grid place-items-center border border-[#0B5C46]/60">
          <ScanBarcode size={26} />
        </button>
      )}
      <PrintQueueBadge />
      {toastMsg && (
        <div role="status" className="fixed z-[60] bottom-24 xl:bottom-6 inset-x-4 sm:inset-x-auto sm:left-6 sm:max-w-sm bg-[#0E1F18] text-[#EFF3F0] rounded-2xl px-4 py-3.5 shadow-2xl fade-up flex items-center gap-2.5">
          <CheckCircle2 size={19} className="text-[#BFD9CC] shrink-0" /><span className="font-semibold text-sm">{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
