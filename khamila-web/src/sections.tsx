import { useEffect, useMemo, useRef, useState } from "react";
import { api, syncOutbox, listOutbox } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
  type Any, fmt, fmtN, dateAr, timeAr, todayStr, daysSince, TYPE_AR, PROD_AR, MEASURE_FIELDS, MeasureDiagram, MeasureField,
  PERMISSION_AR, Modal, Field, Empty, StatusBadges, SearchBox, SectionHead, exportCsv, exportExcel,
  download, fileToUpload, ImagePicker, MultiImagePicker, MODEL_IMAGES_MAX, Logo, invoiceCfg, PrintDot, NeutralChips, printCfg, scannerCfg, drawerCfg, PAPER_SIZES, sizeForType, deviceLabel, scanFeedback,
  orderedFields, KLOSH_OPTIONS, kloshLabel, photoForAi,
} from "./ui";
import {
  Wallet, ClipboardList, X, Store, Boxes, WalletCards, Users, Truck,
  ReceiptText, LockKeyhole, Search, Sparkles, Plus, Pencil, Trash2, Settings as SettingsIcon,
  AlertTriangle, ScanBarcode, Printer, Camera,
  FileDown, ShieldCheck, History, Ruler, Scissors, ArrowLeftRight, Eye, EyeOff, Bluetooth, MonitorSmartphone, ArrowUp, ArrowDown, Share2, KeyRound, Lock, Volume2, Bell, BellRing, Music4, Play, Square,
  Link2, Copy, MessageCircle, ChevronRight, Images, Banknote
} from "lucide-react";
import { DesignerInvoiceForm, InvoicePrint, enqueueInvoicePrint } from "./forms";
import { shareCatalog } from "./catalog";
import {
  btState, subscribeBt, bluetoothSupported, bluetoothCapabilityNote, connectBluetooth, disconnectBluetooth,
  rememberedDevices, reconnectRemembered, escposTestReceipt, escposForInvoice, printViaBluetooth, onBleScan,
  ensurePrinterConnected, savedPrinterName, openCashDrawer, savedDrawerName
} from "./bluetooth";
import { playNotificationSound, notificationPermission, requestNotificationPermission, pushSupported, browserNotificationsSupported } from "./notify";
import { INTRO_STYLES, NOTIFICATION_STYLES, normalizeSoundCfg, storeSoundCfg, playIntroSound, stopIntroSound } from "./sounds";
import { BackgroundEnginePanel } from "./backgroundPanel";
import atelierImg from "./assets/atelier.jpg";
import abayaImg from "./assets/abaya.jpg";
import abaya2Img from "./assets/abaya2.jpg";
import creamImg from "./assets/cream-sewing.jpg";
const FIELDS = actionFields<typeof Actions>();

const errMsg = (e: Any) => {
  const m = String(e?.message || "");
  // قرار نهائي: لا رسالة انتهاء جلسة أبداً — أي صياغة قديمة من خادم لم يُحدَّث
  // بعد تُستبدل هنا قبل أن تصل الشاشة.
  if (/انتهت\s+جل/.test(m)) return "تعذّر إتمام الطلب على الخادم الآن — عملك محفوظ على الجهاز، واصل العمل وستُزامَن العمليات تلقائياً.";
  return m || "حدث خطأ غير متوقع";
};
export function useBusy(toast: Any) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<Any>, ok?: string) {
    setBusy(true); setError("");
    try { const r = await fn(); if (ok) toast(ok); setBusy(false); return r; }
    catch (e) { setError(errMsg(e)); setBusy(false); return null; }
  }
  return { busy, error, setError, run };
}
export function Err({ error }: { error: string }) {
  return error ? <p role="alert" className="bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold my-3">{error}</p> : null;
}

/* رابط التطبيق المثبّت الذي يُشارك مع المتاجر: يفتحنه ويثبّتنه على الشاشة
   الرئيسية ثم يدخلن بكلمة مرور المتجر الخاصة بكل واحدة */
export const APP_LINK = "https://khamila.khamila.workers.dev";
export function AppLinkCard({ toast }: Any) {
  const shareText = `تطبيق خميلة لطلبات المتاجر:\n${APP_LINK}\nافتحي الرابط وثبّتي التطبيق على الشاشة الرئيسية، ثم ادخلي بكلمة مرور متجرك.`;
  const canShare = typeof navigator !== "undefined" && !!(navigator as Any).share;
  async function copyLink() {
    try { await navigator.clipboard.writeText(APP_LINK); toast("نُسخ رابط التطبيق — الصقه وأرسله للمتجر"); return; }
    catch { /* بديل النسخ القديم لأجهزة ترفض clipboard */ }
    try {
      const ta = document.createElement("textarea");
      ta.value = APP_LINK; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      toast(ok ? "نُسخ رابط التطبيق — الصقه وأرسله للمتجر" : "تعذّر النسخ التلقائي — انسخ الرابط الظاهر يدوياً");
    } catch { toast("تعذّر النسخ التلقائي — انسخ الرابط الظاهر يدوياً"); }
  }
  async function shareLink() {
    try { await (navigator as Any).share({ title: "تطبيق خميلة للمتاجر", text: shareText, url: APP_LINK }); }
    catch (e: Any) { if (e?.name !== "AbortError") await copyLink(); }
  }
  return (
    <section className="card3d p-4 sm:p-5 mb-4" aria-label="رابط التطبيق للمشاركة مع المتاجر">
      <div className="flex items-center gap-3">
        <span className="w-11 h-11 rounded-2xl grid place-items-center shrink-0 bg-[#0E1F18] text-[#BFD9CC]"><Link2 size={20} /></span>
        <div className="min-w-0">
          <h3 className="font-bold text-lg">رابط التطبيق للمتاجر</h3>
          <p className="text-sm text-[#68766D]">أرسله لكل متجر: تفتحه وتثبّته على شاشتها الرئيسية وتدخل بكلمتها.</p>
        </div>
      </div>
      <p dir="ltr" className="mt-3 bg-[#EFF3F0] border border-[#DCE4DE] rounded-xl px-3 py-2.5 text-center font-bold text-[15px] break-all select-all">{APP_LINK}</p>
      <div className={`grid gap-2 mt-3 ${canShare ? "grid-cols-3" : "grid-cols-2"}`}>
        <button type="button" className="btn btn-ink" aria-label="نسخ رابط التطبيق" onClick={copyLink}><Copy size={17} /> نسخ الرابط</button>
        {/* api.whatsapp.com/send يفتح منتقي جهات الاتصال؛ wa.me بلا رقم يفشل داخل التطبيق */}
        <a className="btn btn-gold" aria-label="إرسال رابط التطبيق عبر واتساب" target="_blank" rel="noreferrer"
          href={`https://api.whatsapp.com/send?text=${encodeURIComponent(shareText)}`}><MessageCircle size={17} /> واتساب</a>
        {canShare && (
          <button type="button" className="btn btn-ghost" aria-label="مشاركة رابط التطبيق" onClick={shareLink}><Share2 size={17} /> مشاركة</button>
        )}
      </div>
    </section>
  );
}

/* طباعة متجر صامتة بضغطة واحدة دون عرض الفاتورة ودون نافذة نظام: تدخل
   طابور الطباعة فوراً وتخرج من طابعة البلوتوث المحفوظة تباعاً، وبلا طابعة
   يُوجَّه المستخدم مرة واحدة لربطها من الإعدادات */
export function quickPrint(c: Any, inv: Any) {
  enqueueInvoicePrint({ state: c.state, inv, userId: c.user.id, toast: c.toast, onNeedPrinter: c.openPrinterSettings });
}

/* الإشعارات نوعان لا ثالث لهما:
   (١) «جديد» عابر: طلب متجر وصل اليوم، دفعة متجر، فاتورة مصممة جديدة —
       يظهر مرة، ومجرد فتح التنبيهات ورؤيته ثم إغلاقها يختفي ولا يرجع.
   (٢) «تنبيه» باقٍ: شيء متأخر أو لم يُحل بعد — قرب/فات موعد التسليم والعباية
       غير جاهزة، طلب متجر مرّ عليه ٣ أيام ولم تُطبع فاتورته، عميلة استلمت
       وباقي عليها مبلغ (يبدأ بعد ٥ أيام ويشتد بعد ١٠) — يبقى في التنبيهات
       حتى يُحل فعلياً في النظام، وفتح التنبيهات وإغلاقها لا يمسحه. */
// إشعار التأخير بفئتين فقط: (١) فاتورة لم تُطبع بعد، (٢) طُبعت ولم تُسلَّم للعميلة/المتجر.
// يبدأ بعد أيام التأخير المضبوطة في الإعدادات، ويتوقف فور الطباعة (للفئة الأولى) أو التسليم (للثانية).
// طلبات المتاجر غير المطبوعة استثناء ثابت: تتنبّه بعد ٣ أيام ولو كان إعداد التأخير أطول.
export const STORE_UNPRINTED_ALERT_DAYS = 3;
export function lateCategory(i: Any, lateDays: number): { cat: "unprinted" | "undelivered"; days: number } | null {
  if (!i || i.cancelled || i.receiptStatus === "received") return null;
  if (!i.payload?.printed) {
    const days = daysSince(i.createdAt);
    const threshold = i.type === "store" ? Math.min(lateDays, STORE_UNPRINTED_ALERT_DAYS) : lateDays;
    return days >= threshold ? { cat: "unprinted", days } : null;
  }
  const days = daysSince(i.payload?.lastPrintedAt || i.createdAt);
  return days >= lateDays ? { cat: "undelivered", days } : null;
}
const lateTitle = (lc: { cat: string; days: number }, i?: Any) =>
  lc.cat === "unprinted"
    ? (i?.type === "store"
        ? `طلب متجر مرّ عليه ${lc.days} يوم ولم تُطبع فاتورته`
        : `تأخير طباعة — فاتورة لم تُطبع منذ ${lc.days} يوم`)
    : `تأخير تسليم — طُبعت ولم تُسلَّم منذ ${lc.days} يوم`;
// أيام تقويمية كاملة منذ تاريخ (اليوم = ٠) — لمواعيد الاستلام والدين
const calendarDaysSince = (iso?: string) => {
  if (!iso) return 0;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 0;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today.getTime() - start.getTime()) / 86400000);
};
// قرب موعد التسليم (اليوم/غداً) أو فاته والعباية لم تُحدَّث «جاهزة» بعد
const dueInfo = (i: Any): { d: number; title: string } | null => {
  if (!i.dueDate || i.productionStatus === "ready" || i.receiptStatus === "received") return null;
  const due = new Date(`${String(i.dueDate).slice(0, 10)}T12:00:00`).getTime();
  if (Number.isNaN(due)) return null;
  const d = Math.round((due - new Date(`${todayStr()}T12:00:00`).getTime()) / 86400000);
  if (d > 1) return null;
  return { d, title: d < 0
    ? `فات موعد التسليم منذ ${-d} يوم والعباية لم تُجهَّز بعد`
    : d === 0 ? "موعد التسليم اليوم والعباية لم تُجهَّز بعد"
    : "موعد التسليم غداً والعباية لم تُجهَّز بعد" };
};
// عميلة استلمت وباقي عليها مبلغ: لا تنبيه قبل ٥ أيام من الاستلام،
// تنبيه عند ٥ أيام، ويشتد (أحمر) عند ١٠ أيام — ويبقى حتى تُكمل الدفع.
// فواتير المتاجر ليست هنا: رصيد المصممة يُتابع من حسابها وتسوياتها.
const debtInfo = (i: Any, cur: string): { days: number; stage: number; tone: string; title: string } | null => {
  if (i.type === "store" || !(i.remaining > 0) || i.receiptStatus !== "received") return null;
  const days = calendarDaysSince(i.payload?.receivedAt || i.payload?.deliveredAt || i.updatedAt);
  if (days < 5) return null;
  return { days, stage: days >= 10 ? 10 : 5, tone: days >= 10 ? "danger" : "warn",
    title: `استلمت منذ ${days} يوم وباقي عليها ${fmt(i.remaining, cur)}` };
};
const lateSub = (state: Any, i: Any) => {
  const store = i.type === "store" ? state.stores.find((x: Any) => x.id === i.storeId)?.name : "";
  return [i.number, store, i.customerName, i.phone].filter(Boolean).join(" · ");
};

export function computeAlerts(state: Any) {
  const lateDays = Number(state.settings.lateDays) || 7;
  const invs = state.invoices.filter((i: Any) => !i.cancelled);
  const alerts: Any[] = [];
  for (const i of invs) {
    const lc = lateCategory(i, lateDays);
    if (lc)
      alerts.push({ kind: "late", category: lc.cat, title: lateTitle(lc, i), sub: lateSub(state, i), invoiceId: i.id, tone: "danger" });
    else {
      const due = dueInfo(i);
      if (due) alerts.push({ kind: "due", title: due.title, sub: `${i.number} · ${i.customerName}`, invoiceId: i.id, tone: due.d < 0 ? "danger" : "warn" });
    }
    if (!lc && i.productionStatus === "ready" && i.receiptStatus !== "received" && daysSince(i.updatedAt) >= 2)
      alerts.push({ kind: "ready", title: "جاهز ولم يُسلَّم بعد", sub: lateSub(state, i), invoiceId: i.id, tone: "warn" });
    const debt = debtInfo(i, state.settings.currency);
    if (debt)
      alerts.push({ kind: "debt", title: debt.title, sub: `${i.number} · ${i.customerName}`, invoiceId: i.id, tone: debt.tone });
  }
  for (const item of state.inventory) {
    if (item.qty <= 0) alerts.push({ kind: "stock", title: `نفد المخزون: ${item.name}`, sub: item.ownerType === "store" ? "مخزون مصممة" : "مخزون المشغل", go: "inventory", tone: "danger" });
    else if (item.qty <= item.minQty) alerts.push({ kind: "stock", title: `مخزون منخفض: ${item.name}`, sub: `المتبقي ${fmtN(item.qty)} ${item.unit}`, go: "inventory", tone: "warn" });
  }
  const supplierDue = state.purchases.reduce((a: number, p: Any) => a + p.remaining, 0);
  if (supplierDue > 0) alerts.push({ kind: "supplier", title: `مستحقات موردين ${fmt(supplierDue, state.settings.currency)}`, sub: "راجع حسابات الموردين", go: "suppliers", tone: "warn" });
  const todayClosed = state.closings.some((x: Any) => x.periodType === "day" && x.periodKey === todayStr() && x.status === "closed");
  if (!todayClosed && new Date().getHours() >= 20) alerts.push({ kind: "closing", title: "إقفال اليوم لم يتم بعد", sub: "أقفل اليوم من قسم الإقفال", go: "closing", tone: "warn" });
  return alerts;
}

export function computeNotifications(state: Any, can: (p: string) => boolean) {
  const cur = state.settings.currency;
  const today = todayStr();
  const fin = can("view_profits") || can("view_reports");
  const out: Any[] = [];
  const invs = state.invoices.filter((i: Any) => !i.cancelled);
  const lateDays = Number(state.settings.lateDays) || 7;
  for (const i of invs) {
    const lc = lateCategory(i, lateDays);
    if (lc)
      out.push({ key: `late-${lc.cat}-${i.id}`, kind: "late", category: lc.cat, tone: "danger", persistent: true,
        alertSound: i.type === "store" && lc.cat === "unprinted", title: lateTitle(lc, i),
        sub: lateSub(state, i), invoiceId: i.id, at: i.createdAt });
    else {
      const due = dueInfo(i);
      if (due) out.push({ key: `due-${i.id}`, kind: "due", tone: due.d < 0 ? "danger" : "warn", persistent: true,
        alertSound: true, title: due.title, sub: `${i.number} · ${i.customerName} · التسليم ${dateAr(i.dueDate)}`,
        invoiceId: i.id, at: i.createdAt });
    }
    if (!lc && i.productionStatus === "ready" && i.receiptStatus !== "received")
      out.push({ key: `ready-${i.id}`, kind: "ready", tone: "warn", persistent: true, title: "طلب جاهز ولم يُسلَّم بعد",
        sub: lateSub(state, i), invoiceId: i.id, at: i.updatedAt });
    const debt = (fin || can("record_payment")) ? debtInfo(i, cur) : null;
    if (debt)
      out.push({ key: `debt-${i.id}-${debt.stage}`, kind: "debt", tone: debt.tone, persistent: true, alertSound: true,
        title: debt.title, sub: `${i.number} · ${i.customerName}${i.phone ? ` · ${i.phone}` : ""}`,
        invoiceId: i.id, at: i.payload?.receivedAt || i.payload?.deliveredAt || i.updatedAt });
    // طلب متجر جديد (عابر): يظهر من يوم وصوله حتى يُرى في التنبيهات فيختفي،
    // فإن مرّت ٣ أيام ولم تُطبع فاتورته صار تنبيهاً باقياً أعلاه لا عابراً.
    if (["store_portal", "salla"].includes(i.payload?.source) && !lc && daysSince(i.createdAt) < STORE_UNPRINTED_ALERT_DAYS) {
      const store = state.stores.find((x: Any) => x.id === i.storeId);
      out.push({ key: `portal-${i.id}`, kind: "portalOrder", tone: "danger", persistent: false, alertSound: true,
        title: i.payload?.source === "salla" ? "طلب جديد من سلة — سُجّل فاتورته تلقائياً" : "طلب جديد من بوابة متجر",
        sub: `${store?.name || ""} · ${i.number} · ${i.customerName} · ${i.payload?.modelSnapshot?.name || ""}${i.payload?.printed ? " · طُبعت فاتورته" : " · لم تُطبع فاتورته بعد"}`,
        invoiceId: i.id, at: i.createdAt });
    }
    if (fin && i.type === "store" && !lc && daysSince(i.createdAt) <= 7 && !["store_portal", "salla"].includes(i.payload?.source)) {
      const store = state.stores.find((x: Any) => x.id === i.storeId);
      out.push({ key: `store-inv-${i.id}`, kind: "storeInvoice", tone: "gold", persistent: false,
        title: `فاتورة مصممة جديدة ${fmt(i.total, cur)}`, sub: `${store?.name || ""} · ${i.number} · ${i.customerName}`,
        invoiceId: i.id, at: i.createdAt });
    }
  }
  for (const item of state.inventory) {
    if (item.qty <= 0) out.push({ key: `stock-out-${item.id}`, kind: "stock", tone: "danger", persistent: true,
      title: `نفد المخزون: ${item.name}`, sub: item.ownerType === "store" ? "مخزون مصممة" : "مخزون المشغل", go: "inventory", at: item.createdAt });
    else if (item.qty <= item.minQty) out.push({ key: `stock-low-${item.id}-${item.qty}`, kind: "stock", tone: "warn", persistent: true,
      title: `مخزون منخفض: ${item.name}`, sub: `المتبقي ${fmtN(item.qty)} ${item.unit}`, go: "inventory", at: item.createdAt });
  }
  if (fin || can("manage_suppliers")) {
    const due = state.purchases.reduce((a: number, p: Any) => a + p.remaining, 0);
    if (due > 0) out.push({ key: `supplier-due-${Math.round(due)}-${today}`, kind: "supplier", tone: "warn", persistent: true,
      title: `مستحقات موردين ${fmt(due, cur)}`, sub: "راجع حسابات الموردين", go: "suppliers", at: today });
  }
  if (can("view_salaries")) {
    const month = today.slice(0, 7);
    for (const st of state.staff.filter((x: Any) => x.status === "active" && x.salary > 0)) {
      const paid = state.staffTx.filter((t: Any) => t.staffId === st.id && (t.date || "").startsWith(month)
        && ["salary", "withdrawal", "tip", "bonus"].includes(t.kind)).reduce((a: number, t: Any) => a + t.amount, 0);
      const remaining = st.salary - paid;
      if (remaining > 0 && new Date().getDate() >= 25)
        out.push({ key: `salary-${st.id}-${month}`, kind: "salary", tone: "warn", persistent: true,
          title: `راتب مستحق: ${st.name}`, sub: `المتبقي من راتب الشهر ${fmt(remaining, cur)}`, go: "staff", at: today });
    }
  }
  if (fin || can("close_day")) {
    const closed = state.closings.some((x: Any) => x.periodType === "day" && x.periodKey === today && x.status === "closed");
    if (!closed && new Date().getHours() >= 20)
      out.push({ key: `closing-${today}`, kind: "closing", tone: "warn", persistent: true, title: "إقفال اليوم لم يتم بعد",
        sub: "أقفل اليوم من قسم الإقفال", go: "closing", at: today });
  }
  // دفعات المتاجر (عابرة): مجرد رؤيتها في التنبيهات وإغلاقها تختفي ولا ترجع،
  // وتأكيد استلام دفعة البوابة يبقى من حساب المتجر نفسه.
  for (const stl of (state.settlements || []).filter((x: Any) => daysSince(x.createdAt) <= 30)) {
    const store = state.stores.find((x: Any) => x.id === stl.storeId);
    if (stl.source === "store_portal" && !stl.verified) {
      out.push({ key: `portal-pay-${stl.id}`, kind: "portalPayment", tone: "danger", persistent: false, alertSound: true,
        title: `${store?.name || "متجر"} دفعت ${fmt(stl.amount, cur)} من بوابتها`,
        sub: `${stl.ordersCount || 0} طلب · ${dateAr(stl.date)} · بانتظار تأكيد الاستلام من حسابها`,
        go: "stores", at: stl.createdAt });
    } else if (fin && daysSince(stl.createdAt) <= 7) {
      out.push({ key: `settlement-${stl.id}`, kind: "settlement", tone: "gold", persistent: false,
        title: `دفعة مصممة ${fmt(stl.amount, cur)}`, sub: `${store?.name || ""} · ${dateAr(stl.date)}`, go: "stores", at: stl.createdAt });
    }
  }
  const toneRank: Any = { danger: 0, warn: 1, gold: 2 };
  return out.sort((a, b) => (Number(b.persistent) - Number(a.persistent))
    || (toneRank[a.tone] - toneRank[b.tone]) || String(b.at).localeCompare(String(a.at)));
}

export function Dashboard({ c }: Any) {
  const { state, go, openInvoice, can } = c;
  // تنبيهات تشغيلية فقط على الرئيسية — لا مبالغ ولا مبيعات ولا إقفال
  const alerts = computeAlerts(state).filter((a: Any) => ["late", "due", "ready", "stock"].includes(a.kind));
  const canInvoice = can("create_invoice");

  const primary: Any[] = [
    canInvoice && {
      title: "إضافة فاتورة تفصيل", sub: "عباية جديدة بمقاسات العميلة من المحفظة",
      img: atelierImg, alt: "خياطة تقيس قماشاً أسود في مشغل نسائي حقيقي", icon: <Scissors size={20} />,
      onClick: () => c.newInvoice("tailoring"),
    },
    canInvoice && {
      title: "إضافة فاتورة تعديلات", sub: "تعديلات جاهزة وخانات مخصصة بأسعارها",
      img: creamImg, alt: "خياطة قماش كريمي في مشغل حقيقي", icon: <Ruler size={20} />,
      onClick: () => c.newInvoice("alteration"),
    },
    {
      title: "المصممات والمتاجر", sub: "كل مصممة بموديلاتها وفواتيرها وحسابها",
      img: abaya2Img, alt: "عباية سوداء حقيقية", icon: <Store size={20} />,
      badge: state.stores?.length ? `${fmtN(state.stores.length)} مصممة` : undefined,
      onClick: () => go("stores"),
    },
  ].filter(Boolean);


  return (
    <div className="fade-up">
      <section className="relative overflow-hidden rounded-[22px] mb-4 shadow-[0_28px_56px_-28px_rgba(6,35,27,.7)] border border-[#B08A4F]/55">
        <img src={abayaImg} alt="عباية سوداء حقيقية من خميلة" className="absolute inset-0 w-full h-full object-cover object-[68%_30%]" />
        <div className="absolute inset-0 bg-gradient-to-l from-[#06231B]/94 via-[#06231B]/62 to-[#06231B]/15" />
        <div className="relative p-6 sm:p-9 text-white max-w-xl">
          <Logo size={54} dark />
          <p className="serif-latin text-[10px] tracking-[.38em] text-[#CBE0D4] mt-4">ATELIER MANAGEMENT</p>
          <h2 className="text-[27px] sm:text-[34px] font-bold leading-snug mt-1.5">أهلاً بك في {state.settings.businessName}</h2>
          <p className="text-white/80 mt-1.5 text-sm sm:text-base leading-relaxed">إضافة فاتورة تفصيل أو تعديلات، أو الدخول على المصممات والمتاجر.</p>
        </div>
      </section>

      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 stagger">
        {primary.map((p: Any) => (
          <button key={p.title} type="button" onClick={p.onClick}
            className="relative overflow-hidden rounded-[24px] text-right text-white shadow-[0_22px_44px_-24px_rgba(8,26,19,.6)] min-h-[182px] group border border-white/10 active:scale-[.985] transition-transform duration-200">
            <img src={p.img} alt={p.alt} className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
            <span className="absolute inset-0 bg-gradient-to-t from-[#06231B]/92 via-[#06231B]/42 to-transparent" />
            <span className="relative flex flex-col justify-end h-full p-5">
              <span className="w-11 h-11 rounded-2xl grid place-items-center bg-white/15 border border-white/35 backdrop-blur text-[#BFD9CC]">{p.icon}</span>
              <span className="flex items-center gap-2 mt-3">
                <span className="font-bold text-xl">{p.title}</span>
                {p.badge && <span className="badge b-gold">{p.badge}</span>}
              </span>
              <span className="text-white/80 text-sm mt-0.5">{p.sub}</span>
            </span>
          </button>
        ))}
      </div>


      {alerts.length > 0 && (
        <section className="card3d p-4 mt-5">
          <h3 className="font-bold flex items-center gap-2"><AlertTriangle size={18} className="text-[#B07C24]" /> تنبيهات تشغيلية ({alerts.length})</h3>
          <ul className="mt-3 space-y-2">
            {alerts.slice(0, 8).map((a: Any, i: number) => (
              <li key={i}>
                <button type="button" className="w-full text-right bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-3 py-2.5"
                  onClick={() => a.invoiceId ? openInvoice(a.invoiceId) : go(a.go)}>
                  <span className={`badge ${a.tone === "danger" ? "b-danger" : "b-warn"} ml-2`}>{a.title}</span>
                  <span className="text-sm text-[#4A5A51]">{a.sub}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function WalletSection({ c }: Any) {
  const { state } = c;
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Any>(null);
  const [detail, setDetail] = useState<Any>(null);
  const list = state.customers.filter((x: Any) => !q || x.name.includes(q) || x.phone.includes(q));
  return (
    <div>
      <section className="relative overflow-hidden rounded-3xl mb-4 shadow-lg">
        <img src={creamImg} alt="خياطة قماش كريمي في مشغل حقيقي" className="absolute inset-0 w-full h-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-l from-[#06231B]/88 via-[#06231B]/45 to-transparent" />
        <div className="relative p-5 sm:p-7 text-white">
          <p className="serif-latin text-[11px] tracking-[.35em] text-[#BFD9CC]">KH CUSTOMER MEASUREMENT WALLET</p>
          <h2 className="text-2xl sm:text-3xl font-bold mt-2">محفظة المقاسات</h2>
          <p className="text-white/85 text-sm mt-1 max-w-lg">ملف لكل عميلة بمقاساتها وسجلّها التاريخي وفواتيرها. يُنشأ تلقائياً من فواتير التفصيل والتعديل، ويُستدعى بالاسم أو الجوال في ثوانٍ، وفيه سجل زياراتها كاملاً.</p>
          <p className="mt-3 badge b-gold">{state.customers.length} ملف عميلة محفوظ</p>
        </div>
      </section>
      <div className="flex gap-2 mb-4">
        <div className="flex-1"><SearchBox value={q} onChange={setQ} placeholder="ابحث بالاسم أو رقم الجوال…" /></div>
        <button type="button" className="btn btn-ink" onClick={() => setEditing({})}><Plus size={18} /> عميلة</button>
      </div>
      {list.length === 0
        ? <Empty icon={<Wallet size={28} />} title={q ? "لا نتائج مطابقة" : "المحفظة فارغة بعد"}
            hint="سجّل أول فاتورة تفصيل وسيُنشأ ملف العميلة ومقاساتها تلقائياً، أو أضف ملفاً يدوياً."
            action={<button type="button" className="btn btn-gold" onClick={() => c.newInvoice("tailoring")}>فاتورة تفصيل جديدة</button>} />
        : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {list.map((cust: Any) => {
              const invs = state.invoices.filter((i: Any) => i.customerId === cust.id && !i.cancelled);
              const debt = invs.reduce((a: number, i: Any) => a + i.remaining, 0);
              return (
                <article key={cust.id} className="card3d p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="w-12 h-12 rounded-2xl grid place-items-center bg-[#0E1F18] text-[#BFD9CC] font-bold text-lg">{cust.name.slice(0, 1)}</span>
                      <div><h3 className="font-bold">{cust.name}</h3><p className="num text-sm text-[#68766D]">{cust.phone}</p></div>
                    </div>
                    {debt > 0 && <span className="badge b-warn">متبقي {fmt(debt, state.settings.currency)}</span>}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 mt-3 text-center">
                    {MEASURE_FIELDS.map(([k, label]) => (
                      <div key={k} className="bg-[#FFFFFF] rounded-lg py-1.5"><div className="flex justify-center"><MeasureDiagram field={k} size={28} /></div><div className="text-[10px] text-[#68766D] font-bold mt-0.5">{label}</div>
                      <div className="font-bold num text-sm">{cust.measurements?.[k] || "—"}</div></div>
                    ))}
                  </div>
                  <p className="text-xs text-[#68766D] mt-2">آخر تحديث: {dateAr(cust.updatedAt)} · {invs.length} فاتورة</p>
                  <div className="flex gap-2 mt-3">
                    <button type="button" className="btn btn-gold flex-1 !min-h-[42px]" onClick={() => c.newInvoice("tailoring", { customer: cust })}>
                      <Ruler size={16} /> فاتورة بمقاساتها
                    </button>
                    <button type="button" className="btn btn-ghost !min-h-[42px]" onClick={() => setDetail(cust)}>الملف</button>
                    <button type="button" aria-label={`تعديل ${cust.name}`} className="btn btn-ghost !min-h-[42px] !px-3" onClick={() => setEditing(cust)}><Pencil size={16} /></button>
                  </div>
                </article>
              );
            })}
          </div>}
      {editing && <CustomerForm c={c} initial={editing} onClose={() => setEditing(null)} />}
      {detail && (
        <Modal title={`ملف ${detail.name}`} onClose={() => setDetail(null)} wide>
          <p className="num text-[#68766D]">{detail.phone}</p>
          {detail.notes && <p className="kh-copyable mt-2 bg-[#FFFFFF] rounded-xl p-3 text-sm">{detail.notes}</p>}
          <h4 className="font-bold mt-4 mb-2">السجل التاريخي للمقاسات</h4>
          {state.measurementHistory.filter((h: Any) => h.customerId === detail.id).length === 0
            ? <p className="text-sm text-[#68766D]">لا سجل بعد.</p>
            : <ul className="space-y-2">{state.measurementHistory.filter((h: Any) => h.customerId === detail.id).map((h: Any) => (
                <li key={h.id} className="bg-white border border-[#DCE4DE] rounded-xl p-3 text-sm">
                  <b>{timeAr(h.createdAt)}</b> <span className="text-[#68766D]">· {h.source}</span>
                  <span className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">{MEASURE_FIELDS.map(([k, l]) => (
                    <span key={k} className="inline-flex items-center gap-1"><MeasureDiagram field={k} size={18} />{l}: <b className="num">{h.measurements?.[k] || "—"}</b></span>))}</span>
                </li>))}</ul>}
          <h4 className="font-bold mt-5 mb-2">سجل زياراتها</h4>
          {(() => {
            const visits = state.invoices
              .filter((i: Any) => i.type !== "store" && (i.customerId === detail.id || (detail.phone && i.phone === detail.phone)))
              .sort((x: Any, y: Any) => y.createdAt.localeCompare(x.createdAt));
            if (visits.length === 0) return <p className="text-sm text-[#68766D]">لا زيارات مسجلة بعد — كل فاتورة تفصيل أو تعديل ستظهر هنا بتاريخها.</p>;
            return (
              <ol className="relative border-r-2 border-[#DCE4DE] mr-2 space-y-3">
                {visits.map((i: Any) => {
                  const p = i.payload || {};
                  const summary = i.type === "alteration"
                    ? (p.items || []).map((x: Any) => x.name).filter(Boolean).join("، ") || "تعديل عباية"
                    : [p.fabricName && `قماش ${p.fabricName}`, ...(p.additions || []).map((x: Any) => x.name)].filter(Boolean).join("، ") || "تفصيل عباية";
                  return (
                    <li key={i.id} className="pr-4 relative">
                      <span className={`absolute -right-[7px] top-4 w-3 h-3 rounded-full border-2 border-white ${i.type === "alteration" ? "bg-[#68766D]" : "bg-[#0B5C46]"}`} />
                      <button type="button" className="w-full text-right bg-white border border-[#DCE4DE] rounded-xl p-3 hover:shadow" onClick={() => { setDetail(null); c.openInvoice(i.id); }}>
                        <span className="flex flex-wrap items-center gap-2 justify-between">
                          <span><b>{i.type === "alteration" ? "جاءت لتعديل" : "جاءت لتفصيل عباية"}</b>
                            <span className="text-[#68766D] text-sm"> · {dateAr(i.createdAt.slice(0, 10))}</span></span>
                          <span className="num font-bold">{i.number}</span>
                        </span>
                        <span className="block text-sm text-[#5c574f] mt-1">{summary}</span>
                        <span className="flex flex-wrap items-center gap-2 justify-between mt-2">
                          <StatusBadges inv={i} />
                          <span className="text-sm">الإجمالي <b className="num">{fmt(i.total, state.settings.currency)}</b>
                            {" · "}المدفوع <b className="num">{fmt(i.paid, state.settings.currency)}</b>
                            {i.remaining > 0 && <>{" · "}<b className="num text-[#B07C24]">المتبقي {fmt(i.remaining, state.settings.currency)}</b></>}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            );
          })()}
          <button type="button" className="btn btn-gold w-full mt-4" onClick={() => { setDetail(null); c.newInvoice("tailoring", { customer: detail }); }}>
            استخدام المقاسات السابقة في فاتورة جديدة
          </button>
        </Modal>
      )}
    </div>
  );
}

function CustomerForm({ c, initial, onClose }: Any) {
  const [name, setName] = useState(initial.name || "");
  const [phone, setPhone] = useState(initial.phone || "");
  const [notes, setNotes] = useState(initial.notes || "");
  const [measurements, setMeasurements] = useState<Any>(initial.measurements || {});
  const { busy, error, run } = useBusy(c.toast);
  return (
    <Modal title={initial.id ? "تعديل ملف عميلة" : "ملف عميلة جديد في المحفظة"} onClose={onClose}>
      <div className="space-y-3">
        <Field label="الاسم *"><input {...FIELDS.saveCustomer.name} aria-label="اسم العميلة" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="رقم الجوال *"><input {...FIELDS.saveCustomer.phone} aria-label="رقم الجوال" inputMode="tel" dir="ltr" className="text-left" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {MEASURE_FIELDS.map(([k, label]) => (
            <MeasureField key={k} field={k} label={label}><input aria-label={label} inputMode="decimal" value={measurements[k] ?? ""}
              onChange={(e) => setMeasurements({ ...measurements, [k]: e.target.value })} /></MeasureField>
          ))}
        </div>
        <Field label="ملاحظات"><textarea aria-label="ملاحظات" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Err error={error} />
        <button type="button" className="btn btn-ink w-full" disabled={busy} onClick={async () => {
          const r = await run(async () => { await api.saveCustomer({ actorId: c.user.id, id: initial.id, name, phone, notes, measurements }); await c.refresh(); }, "تم حفظ ملف العميلة ومقاساتها");
          if (r !== null) onClose();
        }}>{busy ? "جارٍ الحفظ…" : "حفظ في المحفظة"}</button>
        {initial.id && c.can("manage_settings") && (
          <button type="button" className="btn btn-danger w-full" disabled={busy} onClick={async () => {
            const r = await run(async () => { await api.deleteCustomer({ actorId: c.user.id, id: initial.id }); await c.refresh(); }, "تم حذف ملف العميلة (فواتيرها محفوظة)");
            if (r !== null) onClose();
          }}>حذف الملف</button>
        )}
      </div>
    </Modal>
  );
}

export function Orders({ c }: Any) {
  const { state } = c;
  const [q, setQ] = useState("");
  /* عزل كامل: طلبات المشغل (تفصيل/تعديلات) لحالها، وطلبات المتاجر لحالها،
     وداخل المتاجر كل متجر طلباته لحاله — لا خلط في القوائم أو العدّادات أو الفلاتر */
  const [tab, setTab] = useState<null | "workshop" | "stores">(null); // خانة تفتح شاشة كاملة لحالها
  const [filterW, setFilterW] = useState("all");
  const [filterS, setFilterS] = useState("all");
  const workshopInvoices = state.invoices.filter((i: Any) => i.type !== "store");
  const storeInvoices = state.invoices.filter((i: Any) => i.type === "store");
  const [storeId, setStoreId] = useState<number>(0); // 0 = مجلدات المتاجر، واختيار متجر يفتح طلباته وحده
  const lateDays = Number(state.settings.lateDays) || 7;
  const matchQ = (i: Any) => !q || i.customerName.includes(q) || i.phone.includes(q)
    || i.number.toLowerCase().includes(q.toLowerCase()) || i.barcode.includes(q);
  const statusMatch = (i: Any, filter: string) => {
    switch (filter) {
      case "all": return !i.cancelled;
      case "unprinted": return !i.cancelled && !i.payload?.printed;
      case "printed": return !i.cancelled && !!i.payload?.printed;
      case "portal": return !i.cancelled && i.payload?.source === "store_portal";
      case "tailoring": case "alteration": return i.type === filter && !i.cancelled;
      case "in_progress": return !i.cancelled && i.productionStatus !== "ready" && i.receiptStatus !== "received";
      case "ready": return !i.cancelled && i.productionStatus === "ready" && i.receiptStatus !== "received";
      case "received": return !i.cancelled && i.receiptStatus === "received";
      case "debt": return !i.cancelled && i.remaining > 0;
      case "late": return !!lateCategory(i, lateDays);
      case "cancelled": return i.cancelled;
      default: return true;
    }
  };
  const workshopList = workshopInvoices.filter((i: Any) => matchQ(i) && statusMatch(i, filterW));
  const myStoreInvoices = storeInvoices.filter((i: Any) => i.storeId === storeId);
  const storeList = myStoreInvoices.filter((i: Any) => matchQ(i) && statusMatch(i, filterS));
  const workshopCount = workshopInvoices.filter((i: Any) => !i.cancelled).length;
  const storeCount = storeInvoices.filter((i: Any) => !i.cancelled).length;
  const unprintedTotal = storeInvoices.filter((i: Any) => !i.cancelled && i.payload?.source === "store_portal" && !i.payload?.printed).length;
  const selectedStore = state.stores.find((x: Any) => x.id === storeId);
  const filtersW: [string, string][] = [["all", "الكل"], ["tailoring", "تفصيل"], ["alteration", "تعديلات"],
    ["in_progress", "قيد التنفيذ"], ["ready", "جاهزة"], ["received", "مستلمة"], ["debt", "عليها متبقي"], ["late", "متأخرة"], ["cancelled", "ملغاة"]];
  const filtersS: [string, string][] = [["all", "الكل"], ["unprinted", "لم تُطبع"], ["printed", "طُبعت"], ["portal", "من بوابتها"],
    ["in_progress", "قيد التنفيذ"], ["ready", "جاهزة"], ["received", "مستلمة"], ["debt", "عليها متبقي"], ["late", "متأخرة"], ["cancelled", "ملغاة"]];

  const orderCard = (i: Any) => {
    const lc = lateCategory(i, lateDays);
    const modelImg = i.type === "store"
      ? (i.payload?.modelSnapshot?.imageUrl || state.models.find((m: Any) => m.id === i.modelId)?.imageUrl || null) : null;
    return (
      <article key={i.id} className="card3d p-4 text-right">
        {modelImg && (
          <button type="button" onClick={() => c.openInvoice(i.id)} aria-label={`صورة موديل طلب ${i.number}`} className="block w-full mb-3">
            <img src={modelImg} alt={`صورة عباية ${i.payload?.modelSnapshot?.name || "الموديل"}`} className="w-full h-44 sm:h-52 object-cover rounded-2xl" loading="lazy" />
          </button>
        )}
        <button type="button" onClick={() => c.openInvoice(i.id)} className="block w-full text-right">
          <span className="flex justify-between items-start gap-2">
            <span><b className="text-[17px]">{i.customerName}</b>
              <span className="block text-sm text-[#68766D]"><span className="num">{i.number}</span> · {TYPE_AR[i.type]}
                {i.type === "store" && i.payload?.modelSnapshot?.name ? ` · ${i.payload.modelSnapshot.name}` : ""}</span></span>
            <span className="font-bold num text-lg">{fmt(i.total, state.settings.currency)}</span>
          </span>
          <span className="flex flex-wrap items-center gap-1.5 mt-3"><StatusBadges inv={i} />
            {lc && <span className="badge b-danger">{lc.cat === "unprinted" ? `تأخير طباعة ${lc.days} يوم` : `تأخير تسليم ${lc.days} يوم`}</span>}
            {i.type === "store" && <PrintDot payload={i.payload} />}</span>
          {i.type === "store" && <span className="block mt-2.5"><NeutralChips payload={i.payload} cfg={invoiceCfg(state.settings)} /></span>}
          <span className="flex justify-between text-sm mt-3 text-[#4A5A51]">
            <span>{i.dueDate ? `التسليم: ${dateAr(i.dueDate)}` : dateAr(i.createdAt)}</span>
            {i.remaining > 0 && !i.cancelled && <span className="font-bold text-[#B07C24]">متبقي <span className="num">{fmt(i.remaining, state.settings.currency)}</span></span>}
          </span>
        </button>
        {i.type === "store" && !i.cancelled && (
          <button type="button" aria-label={`طباعة مباشرة ${i.number}`} className="btn btn-gold w-full mt-3 !min-h-[44px]" onClick={() => quickPrint(c, i)}>
            <Printer size={17} /> طباعة مباشرة
          </button>
        )}
      </article>
    );
  };

  return (
    <div>
      {tab === null && (<>
        <SectionHead title="الطلبات والفواتير" sub="اختر خانة وستفتح شاشة كاملة لحالها — طلبات المشغل معزولة عن طلبات المتاجر"
          action={<button type="button" className="btn btn-ink" onClick={() => c.openScan()}><ScanBarcode size={18} /> مسح باركود</button>} />
        <div className="grid gap-3">
          <button type="button" onClick={() => { setTab("workshop"); window.scrollTo({ top: 0 }); }} aria-label="فتح طلبات المشغل"
            className="card3d p-6 text-right w-full cursor-pointer">
            <span className="font-bold text-2xl block">طلبات المشغل</span>
            <span className="text-[#68766D]">تفصيل وتعديلات لعميلات المشغل · <span className="num font-bold text-[#0E1F18]">{workshopCount}</span> طلب</span>
          </button>
          <button type="button" onClick={() => { setTab("stores"); setStoreId(0); window.scrollTo({ top: 0 }); }} aria-label="فتح طلبات المتاجر"
            className="rounded-3xl shadow-xl p-6 text-right w-full cursor-pointer text-white" style={{ background: "linear-gradient(160deg,#16302A,#0E1F18 65%)" }}>
            <span className="font-bold text-2xl flex flex-wrap items-center gap-2">طلبات المتاجر
              {unprintedTotal > 0 && <span className="badge b-danger"><span className="w-2 h-2 rounded-full bg-[#D32F2F] inline-block" /> {unprintedTotal} لم تُطبع</span>}</span>
            <span className="text-white/65">كل متجر مجلده لحاله · <span className="num font-bold text-white">{storeCount}</span> طلب</span>
          </button>
        </div>
      </>)}

      {tab === "workshop" && (<>
        <div className="flex items-center gap-3 mb-3">
          <button type="button" className="btn btn-ghost !min-h-[44px] !px-3.5 shrink-0" aria-label="رجوع لخانات الطلبات"
            onClick={() => { setTab(null); window.scrollTo({ top: 0 }); }}>رجوع</button>
          <h2 className="font-bold text-2xl">طلبات المشغل</h2>
          <span className="badge b-gold">{workshopCount} طلب</span>
        </div>
        <SearchBox value={q} onChange={setQ} placeholder="ابحث في طلبات المشغل فقط…" />
        <div className="flex flex-wrap gap-2 py-3">
          {filtersW.map(([v, l]) => <button key={v} type="button" className={`chip shrink-0 ${filterW === v ? "on" : ""}`} onClick={() => setFilterW(v)}>{l}</button>)}
        </div>
        {workshopList.length === 0
          ? <Empty icon={<ClipboardList size={28} />} title="لا طلبات مشغل هنا" hint="طلبات التفصيل والتعديلات لعميلات المشغل تظهر هنا فقط، دون طلبات المتاجر."
              action={<button type="button" className="btn btn-gold" onClick={() => c.newInvoice("tailoring")}>فاتورة جديدة</button>} />
          : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">{workshopList.map(orderCard)}</div>}
      </>)}

      {tab === "stores" && storeId === 0 && (<>
        <div className="flex items-center gap-3 mb-3">
          <button type="button" className="btn btn-ghost !min-h-[44px] !px-3.5 shrink-0" aria-label="رجوع لخانات الطلبات"
            onClick={() => { setTab(null); window.scrollTo({ top: 0 }); }}>رجوع</button>
          <h2 className="font-bold text-2xl">طلبات المتاجر</h2>
          {unprintedTotal > 0 && <span className="badge b-danger">{unprintedTotal} لم تُطبع</span>}
        </div>
        <p className="text-sm text-[#68766D] mb-3">اضغط مجلد أي متجر وستفتح طلباته وحده شاشة كاملة.</p>
        {state.stores.length === 0
          ? <Empty icon={<Store size={28} />} title="لا متاجر بعد" hint="أضف مصممة/متجراً من قسم المصممات والمتاجر، وستظهر طلباتها هنا معزولة لحالها."
              action={<button type="button" className="btn btn-gold" onClick={() => c.go("stores")}>المصممات والمتاجر</button>} />
          : <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5" aria-label="مجلدات المتاجر">
              {state.stores.map((st: Any) => {
                const mine = storeInvoices.filter((i: Any) => i.storeId === st.id && !i.cancelled);
                const unprinted = mine.filter((i: Any) => i.payload?.source === "store_portal" && !i.payload?.printed).length;
                const balance = mine.reduce((a: number, i: Any) => a + i.remaining, 0) + (state.advances || []).filter((x: Any) => x.storeId === st.id).reduce((a: number, x: Any) => a + (x.remaining ?? Math.max(0, x.amount - x.paidAmount)), 0);
                return (
                  <button key={st.id} type="button" aria-label={`فتح طلبات ${st.name}`}
                    onClick={() => { setStoreId(st.id); window.scrollTo({ top: 0 }); }}
                    className="card3d px-4 py-5 text-right cursor-pointer">
                    <span className="font-bold text-lg flex flex-wrap items-center gap-2">{st.name}
                      {unprinted > 0 && <span className="badge b-danger"><span className="w-2 h-2 rounded-full bg-[#D32F2F] inline-block" /> {unprinted} لم تُطبع</span>}</span>
                    <span className="text-sm block mt-1 text-[#68766D]">
                      <span className="num">{mine.length}</span> طلب · المتبقي <span className="num">{fmt(balance, state.settings.currency)}</span>
                    </span>
                  </button>
                );
              })}
            </div>}
      </>)}

      {tab === "stores" && storeId !== 0 && (<>
        <div className="flex items-center gap-3 mb-3">
          <button type="button" className="btn btn-ghost !min-h-[44px] !px-3.5 shrink-0" aria-label="رجوع لمجلدات المتاجر"
            onClick={() => { setStoreId(0); window.scrollTo({ top: 0 }); }}>رجوع</button>
          <h2 className="font-bold text-2xl truncate">طلبات {selectedStore?.name || ""} فقط</h2>
        </div>
        <p className="text-sm text-[#68766D] mb-3">لا تظهر هنا طلبات أي متجر آخر ولا طلبات المشغل.</p>
        <SearchBox value={q} onChange={setQ} placeholder="ابحث في طلبات هذا المتجر فقط…" />
        <div className="flex flex-wrap gap-2 py-3">
          {filtersS.map(([v, l]) => <button key={v} type="button" className={`chip shrink-0 ${filterS === v ? "on" : ""}`} onClick={() => setFilterS(v)}>{l}</button>)}
        </div>
        {storeList.length === 0
          ? <Empty icon={<ClipboardList size={28} />} title={`لا طلبات لـ${selectedStore?.name || "هذا المتجر"} هنا`} hint="طلبات هذا المتجر وحده تظهر هنا عند وصولها من بوابته أو تسجيلها من قسم المصممات." />
          : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">{storeList.map(orderCard)}</div>}
      </>)}
    </div>
  );
}

export function Stores({ c }: Any) {
  const { state } = c;
  const [storeForm, setStoreForm] = useState<Any>(null);
  const [modelForm, setModelForm] = useState<Any>(null);
  const [openStoreId, setOpenStoreId] = useState<number>(c.designerPreset?.storeId || 0);
  const [storeView, setStoreView] = useState<null | "models" | "account" | "statement">(null); // كل خانة شاشة كاملة لحالها
  const [invoiceFor, setInvoiceFor] = useState<Any>(null); // {store, model, edit?}
  const [period, setPeriod] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [settleAmount, setSettleAmount] = useState(0);
  const [settleDate, setSettleDate] = useState(todayStr());
  const [settleMethod, setSettleMethod] = useState("cash");
  const [settleNote, setSettleNote] = useState("");
  const [settleBusy, setSettleBusy] = useState(false);
  const [settleError, setSettleError] = useState("");
  const [confirmReverse, setConfirmReverse] = useState<number | null>(null);
  const [advForm, setAdvForm] = useState<Any>(null);
  const [advBusy, setAdvBusy] = useState(false);
  const [confirmDeleteAdv, setConfirmDeleteAdv] = useState<number | null>(null);
  const store = state.stores.find((s: Any) => s.id === openStoreId) || null;
  const models = store ? state.models.filter((m: Any) => m.storeId === store.id) : [];
  const storeStock = store ? state.inventory.filter((i: Any) => i.ownerType === "store" && i.storeId === store.id) : [];
  const storeInvoices = store ? state.invoices.filter((i: Any) => i.storeId === store.id && !i.cancelled) : [];
  const storeAdvances = store ? (state.advances || []).filter((x: Any) => x.storeId === store.id) : [];
  const advRemaining = (x: Any) => x.remaining ?? Math.max(0, x.amount - x.paidAmount);
  const acctInvoiced = storeInvoices.reduce((a: number, i: Any) => a + i.total, 0);
  const acctAdvances = storeAdvances.reduce((a: number, x: Any) => a + x.amount, 0);
  const acctSettled = storeInvoices.reduce((a: number, i: Any) => a + i.paid, 0)
    + storeAdvances.reduce((a: number, x: Any) => a + x.paidAmount, 0);
  const acctRemaining = Math.max(0, acctInvoiced + acctAdvances - acctSettled);
  const storeSettlements = store ? (state.settlements || []).filter((x: Any) => x.storeId === store.id) : [];
  const inPeriod = (d: string) => {
    if (period === "all") return true;
    if (period === "custom") return (!fromDate || d >= fromDate) && (!toDate || d <= toDate);
    const cutoff = new Date(Date.now() - Number(period) * 86400000).toISOString().slice(0, 10);
    return d >= cutoff;
  };
  const periodInvoices = storeInvoices.filter((i: Any) => inPeriod(i.createdAt.slice(0, 10)));
  const periodAdvances = storeAdvances.filter((x: Any) => inPeriod(x.date || x.createdAt.slice(0, 10)));
  const periodSettlements = storeSettlements.filter((x: Any) => inPeriod(x.date));
  const periodInvoiced = periodInvoices.reduce((a: number, i: Any) => a + i.total, 0);
  const periodSettled = periodSettlements.reduce((a: number, x: Any) => a + x.amount, 0);
  const statement = [
    ...periodInvoices.map((i: Any) => ({ ...i, kind: "invoice", sortDate: i.createdAt })),
    ...periodAdvances.map((x: Any) => ({ ...x, kind: "advance", sortDate: (x.date || x.createdAt.slice(0, 10)) + "T" + x.createdAt.slice(11) })),
    ...periodSettlements.map((x: Any) => ({ ...x, kind: "settlement", sortDate: x.date + "T" + x.createdAt.slice(11) })),
  ].sort((a: Any, b: Any) => b.sortDate.localeCompare(a.sortDate));
  async function recordSettlement() {
    if (!store) return;
    setSettleError("");
    if (!(settleAmount > 0)) { setSettleError("أدخل مبلغ الدفعة"); return; }
    setSettleBusy(true);
    try {
      const res: Any = await api.recordStoreSettlement({ actorId: c.user.id, storeId: store.id, amount: settleAmount,
        method: settleMethod, date: settleDate || todayStr(), note: settleNote });
      setSettleAmount(0); setSettleNote("");
      await c.refresh();
      c.toast(res?.queued ? "حُفظت الدفعة على الجهاز وستُزامَن عند عودة الاتصال" : `تم تسجيل دفعة ${store.name} وإنقاصها من المتبقي`);
    } catch (e) { setSettleError(errMsg(e)); }
    setSettleBusy(false);
  }

  // تعديل فاتورة مصممة قادم من الطلبات يفتح هنا مباشرة
  const editInv = c.designerEditInvoice;
  if (editInv && !invoiceFor) {
    const st = state.stores.find((s: Any) => s.id === editInv.storeId);
    const md = state.models.find((m: Any) => m.id === editInv.modelId) || null;
    if (st) return (
      <DesignerInvoiceForm state={state} user={c.user} store={st} model={md} editInvoice={editInv} toast={c.toast}
        onCancel={() => { c.clearDesignerEdit(); setOpenStoreId(st.id); }}
        onSaved={async (res: Any) => { await c.refresh(); c.clearDesignerEdit(); c.afterDesignerSave(res); }} />
    );
  }
  if (invoiceFor) return (
    <DesignerInvoiceForm state={state} user={c.user} store={invoiceFor.store} model={invoiceFor.model} toast={c.toast}
      onCancel={() => setInvoiceFor(null)}
      onSaved={async (res: Any) => { await c.refresh(); setInvoiceFor(null); c.afterDesignerSave(res); }} />
  );

  return (
    <div>
      {!store ? (
        <>
          <section className="relative overflow-hidden rounded-3xl mb-4 shadow-lg">
            <img src={abayaImg} alt="عباية سوداء حقيقية" className="absolute inset-0 w-full h-full object-cover object-[70%_30%]" />
            <div className="absolute inset-0 bg-gradient-to-l from-black/75 via-black/35 to-transparent" />
            <div className="relative p-5 sm:p-7 text-white">
              <h2 className="text-2xl sm:text-3xl font-bold">المصممات والمتاجر الإلكترونية</h2>
              <p className="text-white/85 text-sm mt-1 max-w-md">قسم مستقل تماماً عن كاشير عميلات المشغل: مصممات ننفّذ أعمالهن بالجملة. اضغط على أي مصممة لتظهر موديلاتها الخاصة بها فقط.</p>
              {c.can("manage_stores") && <button type="button" className="btn btn-gold mt-4" onClick={() => setStoreForm({})}><Plus size={18} /> إضافة مصممة</button>}
            </div>
          </section>
          <AppLinkCard toast={c.toast} />
          {state.stores.length === 0
            ? <Empty icon={<Store size={28} />} title="لا مصممات بعد" hint="أضف أول مصممة أو متجر تتعامل معه بالجملة، ثم ابنِ مكتبة موديلاتها بالصورة والقماش والشكل والإضافات."
                action={c.can("manage_stores") ? <button type="button" className="btn btn-gold" onClick={() => setStoreForm({})}>إضافة مصممة</button> : undefined} />
            : <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {state.stores.map((s: Any) => {
                  const mc = state.models.filter((m: Any) => m.storeId === s.id).length;
                  const ic = state.invoices.filter((i: Any) => i.storeId === s.id && !i.cancelled).length;
                  const stock = state.inventory.filter((i: Any) => i.ownerType === "store" && i.storeId === s.id)
                    .reduce((a: number, i: Any) => a + i.qty, 0);
                  const cover = state.models.find((m: Any) => m.storeId === s.id && m.imageUrl);
                  return (
                    <button key={s.id} type="button" onClick={() => { setOpenStoreId(s.id); setStoreView(null); window.scrollTo({ top: 0 }); }}
                      className="card3d overflow-hidden text-right hover:shadow-xl transition" aria-label={`فتح موديلات ${s.name}`}>
                      {cover?.imageUrl
                        ? <img src={cover.imageUrl} alt="" className="w-full h-36 object-cover" />
                        : <span className="w-full h-36 grid place-items-center bg-[#0E1F18] text-[#0B5C46]"><Store size={36} /></span>}
                      <span className="block p-4">
                        <span className="flex items-center gap-2">
                          {s.logoUrl && <img src={s.logoUrl} alt="" className="w-8 h-8 rounded-full object-cover" />}
                          <span className="font-bold text-lg flex-1 truncate">{s.name}</span>
                          {s.status !== "active" && <span className="badge b-danger">معطّلة</span>}
                        </span>
                        <span className="block text-sm text-[#68766D] mt-1">
                          {s.manager ? `المسؤولة: ${s.manager}` : ""}{s.manager && s.phone ? " · " : ""}{s.phone && <span className="num">{s.phone}</span>}
                        </span>
                        <span className="flex gap-4 mt-3 text-sm">
                          <span>موديلاتها <b className="num">{mc}</b></span>
                          <span>فواتيرها <b className="num">{ic}</b></span>
                          <span>قماشها <b className="num">{fmtN(stock)} م</b></span>
                        </span>
                        <span className="flex justify-between items-center mt-3 bg-[#0E1F18] text-white rounded-xl px-3.5 py-2.5">
                          <span className="text-sm font-bold text-[#BFD9CC]">حسابها حتى اليوم — المتبقي</span>
                          <b className="num text-lg">{fmt(Math.max(0, state.invoices.filter((i: Any) => i.storeId === s.id && !i.cancelled).reduce((a: number, i: Any) => a + i.remaining, 0) + (state.advances || []).filter((x: Any) => x.storeId === s.id).reduce((a: number, x: Any) => a + (x.remaining ?? Math.max(0, x.amount - x.paidAmount)), 0)), state.settings.currency)}</b>
                        </span>
                        {(() => { const inc = state.invoices.filter((i: Any) => i.storeId === s.id && !i.cancelled && i.payload?.source === "store_portal" && !i.payload?.printed).length;
                          return inc ? <span className="badge b-danger mt-3"><span className="w-2 h-2 rounded-full bg-[#D32F2F] inline-block" /> {inc} طلب وارد لم يُطبع</span> : null; })()}
                        <span className="block text-[#084A38] font-bold text-sm mt-3">عرض موديلاتها ←</span>
                      </span>
                    </button>
                  );
                })}
              </div>}
        </>
      ) : (
        <>
          {storeView === null ? (<>
          <button type="button" className="btn btn-ghost !min-h-[44px] !px-3.5 mb-3" aria-label="رجوع لكل المصممات" title="رجوع لكل المصممات" onClick={() => setOpenStoreId(0)}><ChevronRight size={18} /> رجوع</button>
          <div className="card3d p-4 sm:p-5">
            <div className="flex items-center gap-3">
              {store.logoUrl
                ? <img src={store.logoUrl} alt="" className="w-14 h-14 rounded-2xl object-cover shrink-0" />
                : <span className="w-14 h-14 rounded-2xl bg-[#0E1F18] text-[#0B5C46] grid place-items-center shrink-0"><Store size={26} /></span>}
              <div className="min-w-0 flex-1">
                <h2 className="font-bold text-2xl">{store.name}</h2>
                <p className="text-sm text-[#68766D]">{store.manager ? `المسؤولة: ${store.manager} · ` : ""}{store.phone && <span className="num">{store.phone}</span>}
                  {store.notes ? ` · ${store.notes}` : ""}</p>
                <p className="text-sm mt-0.5">مخزون قماشها: <b className="num">{fmtN(storeStock.reduce((a: number, i: Any) => a + i.qty, 0))} متر</b> في {storeStock.length} صنف ·
                  فواتيرها: <b className="num">{state.invoices.filter((i: Any) => i.storeId === store.id && !i.cancelled).length}</b></p>
              </div>
            </div>
            <div className={`grid gap-2 mt-4 ${c.can("manage_stores") ? "grid-cols-3" : "grid-cols-2"}`}>
              {c.can("manage_stores") && (
                <button type="button" className="icon-action" aria-label="إعدادات المصممة" title="إعدادات المصممة" onClick={() => setStoreForm(store)}>
                  <span className="ia-icon"><SettingsIcon size={19} /></span>إعدادات
                </button>)}
              <button type="button" className="icon-action" aria-label="مشاركة كتالوج الموديلات" title="مشاركة كتالوج الموديلات" onClick={async () => {
                c.toast("جارٍ تجهيز الكتالوج…");
                try {
                  c.toast(await shareCatalog(store, state.models, !!store.shareShowPrice, state.settings.currency));
                } catch {
                  c.toast("تعذّر تجهيز الكتالوج — حاول مرة أخرى");
                }
              }}>
                <span className="ia-icon"><Share2 size={19} /></span>الكتالوج
              </button>
              <button type="button" className="icon-action" aria-label="مخزون قماشها" title="مخزون قماشها" onClick={() => c.go("inventory")}>
                <span className="ia-icon"><Boxes size={19} /></span>مخزونها
              </button>
            </div>
          </div>
          <div className="grid gap-3 mt-4">
            <button type="button" aria-label={`فتح موديلات ${store.name}`} onClick={() => { setStoreView("models"); window.scrollTo({ top: 0 }); }}
              className="card3d p-5 text-right w-full cursor-pointer">
              <span className="font-bold text-xl block">موديلاتها <span className="badge b-gold mr-1">{models.length} موديل</span></span>
              <span className="text-sm text-[#68766D]">صور موديلاتها وتسجيل فاتورة باختيار الموديل</span>
            </button>
            <button type="button" aria-label={`فتح حساب ${store.name} والدفع`} onClick={() => { setStoreView("account"); window.scrollTo({ top: 0 }); }}
              className="rounded-3xl shadow-xl p-5 text-right w-full cursor-pointer text-white" style={{ background: "linear-gradient(160deg,#16302A,#0E1F18 65%)" }}>
              <span className="font-bold text-xl block">حسابها والدفع
                <span className="badge b-gold mr-2">المتبقي: <span className="num">{fmt(acctRemaining, state.settings.currency)}</span></span></span>
              <span className="text-sm text-white/65">المشتريات المقدمة من عندي وتسجيل دفعاتها</span>
            </button>
            <button type="button" aria-label={`فتح كشف حساب ${store.name}`} onClick={() => { setStoreView("statement"); window.scrollTo({ top: 0 }); }}
              className="card3d p-5 text-right w-full cursor-pointer">
              <span className="font-bold text-xl block">كشف الحساب وطلباتها</span>
              <span className="text-sm text-[#68766D]">فواتيرها ودفعاتها وفترات الحساب بصور الموديلات</span>
            </button>
          </div>
          </>) : (
            <div className="flex items-center gap-3 mb-4">
              <button type="button" className="btn btn-ghost !min-h-[44px] !px-3.5 shrink-0" aria-label={`رجوع لخانات ${store.name}`}
                onClick={() => { setStoreView(null); window.scrollTo({ top: 0 }); }}>رجوع</button>
              <h2 className="font-bold text-xl truncate">{store.name} — {storeView === "models" ? "موديلاتها" : storeView === "account" ? "حسابها والدفع" : "كشف الحساب وطلباتها"}</h2>
            </div>
          )}

          {storeView === "models" && (<>

          <div className="flex items-center justify-between mt-5 mb-3">
            <div>
              <h3 className="font-bold text-lg">موديلات {store.name} ({models.length})</h3>
              <p className="text-sm text-[#68766D]">اضغط صورة الموديل لتظهر خانة القياسات وخيارات التسجيل.</p>
            </div>
            {c.can("manage_stores") && <button type="button" className="btn btn-ink !min-h-[42px]" onClick={() => setModelForm({ storeId: store.id })}><Plus size={17} /> إضافة موديل</button>}
          </div>
          {models.length === 0
            ? <Empty icon={<Scissors size={28} />} title="لا موديلات لهذه المصممة بعد" hint="أضف موديلاتها بالصورة والقماش والشكل والإضافات والسعر — بعدها تسجيل الفاتورة يكون باختيار الموديل الجاهز وتعديل اسم العميل والقياسات فقط."
                action={c.can("manage_stores") ? <button type="button" className="btn btn-gold" onClick={() => setModelForm({ storeId: store.id })}>إضافة موديل</button> : undefined} />
            : <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {models.map((m: Any) => (
                  <article key={m.id} className="card3d overflow-hidden">
                    <button type="button" aria-label={`فتح تسجيل فاتورة موديل ${m.name}`} className="relative block w-full !min-h-0 cursor-pointer" onClick={() => setInvoiceFor({ store, model: m })}>
                      {m.imageUrl ? <img src={m.imageUrl} alt={m.name} className="w-full h-44 sm:h-56 object-cover" />
                        : <span className="w-full h-44 sm:h-56 grid place-items-center bg-[#EFF3F0] text-[#0B5C46]"><Scissors size={34} /></span>}
                      {(m.extraImageUrls?.length || 0) > 0 && (
                        <span className="absolute bottom-2 right-2 badge b-ink shadow-lg"><Images size={13} /> <span className="num">{(m.extraImageUrls.length + 1)}</span> صور</span>
                      )}
                    </button>
                    {(m.extraImageUrls?.length || 0) > 0 && (
                      <div className="flex gap-1.5 px-3 pt-2.5">
                        {m.extraImageUrls.slice(0, 5).map((u: string, i: number) => (
                          <a key={i} href={u} target="_blank" rel="noreferrer" aria-label={`فتح صورة ${i + 2} لموديل ${m.name}`}
                            className="flex-1 min-w-0">
                            <img src={u} alt={`صورة إضافية لموديل ${m.name}`} className="w-full h-12 object-cover rounded-lg border border-[#DCE4DE]" />
                          </a>
                        ))}
                        {m.extraImageUrls.length > 5 && (
                          <span className="flex-1 min-w-0 grid place-items-center h-12 rounded-lg bg-[#EFF3F0] text-sm font-bold text-[#084A38] num">+{m.extraImageUrls.length - 5}</span>
                        )}
                      </div>
                    )}
                    <div className="p-3.5">
                      <h4 className="font-bold truncate">{m.name}</h4>
                      <p className="text-xs text-[#68766D]"><span className="num">{m.sku || "بدون SKU"}</span>{m.fabric ? ` · ${m.fabric}` : ""}{m.cloosh ? ` · ${m.cloosh}` : ""}</p>
                      {m.basePrice > 0 && <p className="font-bold num mt-1">{fmt(m.basePrice, state.settings.currency)}</p>}
                      <div className="flex gap-2 mt-3">
                        <button type="button" aria-label={`تسجيل فاتورة بهذا الموديل ${m.name}`} className="btn btn-gold flex-1 !min-h-[42px] !px-2 text-sm whitespace-normal leading-snug" onClick={() => setInvoiceFor({ store, model: m })}>تسجيل فاتورة</button>
                        {c.can("manage_stores") && <button type="button" aria-label={`تعديل ${m.name}`} className="btn btn-ghost !min-h-[42px] !px-3" onClick={() => setModelForm(m)}><Pencil size={15} /></button>}
                      </div>
                    </div>
                  </article>
                ))}
              </div>}

          </>)}

          {storeView === "account" && (
          <section className="card3d p-4 sm:p-5">
            <h3 className="font-bold text-lg">حساب {store.name} حتى اليوم</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-center">
              <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-3">
                <div className="text-xs text-[#68766D] font-bold">إجمالي الفواتير</div>
                <div className="font-bold num text-lg">{fmt(acctInvoiced, state.settings.currency)}</div>
              </div>
              <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-3">
                <div className="text-xs text-[#68766D] font-bold">مشتريات قدمتها من عندي</div>
                <div className="font-bold num text-lg">{fmt(acctAdvances, state.settings.currency)}</div>
              </div>
              <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-3">
                <div className="text-xs text-[#68766D] font-bold">المسدد</div>
                <div className="font-bold num text-lg text-[#1E7A52]">{fmt(acctSettled, state.settings.currency)}</div>
              </div>
              <div className="bg-[#0E1F18] rounded-2xl p-3 text-white">
                <div className="text-xs text-[#BFD9CC] font-bold">المتبقي المستحق</div>
                <div className="font-bold num text-xl">{fmt(acctRemaining, state.settings.currency)}</div>
              </div>
            </div>

            <div className="mt-4 border-2 border-[#0B5C46]/50 rounded-2xl p-4 bg-[#FFFFFF]">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-bold flex-1 min-w-[200px]">مشتريات قدمت فلوسها من عندي لـ{store.name}</h4>
                {c.can("record_payment") && (
                  <button type="button" className="btn btn-gold !min-h-[42px]" onClick={() => setAdvForm({ name: "", amount: 0, date: todayStr(), note: "", receiptBlob: "", receiptUrl: null })}>
                    <Plus size={16} /> إضافة شيء اشتريته لها
                  </button>)}
              </div>
              <p className="text-xs text-[#68766D] mt-1">أشياء اشتريتها ودفعت قيمتها من عندك نيابة عنها — تنضاف لحسابها وتظهر لها في بوابتها ضمن المبلغ المتبقي حتى تسددها مع دفعاتها.</p>
              {advForm && (
                <div className="bg-white border border-[#DCE4DE] rounded-2xl p-3.5 mt-3 space-y-3">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Field label="الشيء اللي اشتريته *"><input {...FIELDS.saveStoreAdvance.name} aria-label="اسم المشتريات" value={advForm.name} onChange={(e) => setAdvForm({ ...advForm, name: e.target.value })} placeholder="مثال: قماش كريب 20 متر" /></Field>
                    <Field label="المبلغ اللي دفعته من عندك *"><input {...FIELDS.saveStoreAdvance.amount} aria-label="مبلغ المشتريات" value={advForm.amount || ""} onChange={(e) => setAdvForm({ ...advForm, amount: Number(e.target.value) })} /></Field>
                    <Field label="التاريخ"><input aria-label="تاريخ المشتريات" type="date" value={advForm.date} onChange={(e) => setAdvForm({ ...advForm, date: e.target.value })} /></Field>
                    <Field label="ملاحظة"><input aria-label="ملاحظة المشتريات" value={advForm.note} onChange={(e) => setAdvForm({ ...advForm, note: e.target.value })} /></Field>
                  </div>
                  <ImagePicker label="صورة فاتورة الشراء (اختياري)" url={advForm.receiptUrl} onPick={async (file: Any) => {
                    try { const up = await fileToUpload(api, c.user.id, file); setAdvForm((x: Any) => ({ ...x, receiptBlob: up.key, receiptUrl: up.url })); }
                    catch (e) { c.toast(errMsg(e)); }
                  }} />
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-gold flex-1" disabled={advBusy || !advForm.name.trim() || !(advForm.amount > 0)} onClick={async () => {
                      setAdvBusy(true);
                      try {
                        await api.saveStoreAdvance({ actorId: c.user.id, id: advForm.id, storeId: store.id,
                          name: advForm.name.trim(), amount: advForm.amount, date: advForm.date, note: advForm.note,
                          receiptBlob: advForm.receiptBlob || undefined });
                        setAdvForm(null); await c.refresh();
                        c.toast(`أُضيفت «${advForm.name.trim()}» لحساب ${store.name} وتظهر لها في بوابتها`);
                      } catch (e) { c.toast(errMsg(e)); }
                      setAdvBusy(false);
                    }}>{advBusy ? "جارٍ الحفظ…" : advForm.id ? "حفظ التعديل" : "إضافة لحسابها"}</button>
                    <button type="button" className="btn btn-ghost" onClick={() => setAdvForm(null)}>إلغاء</button>
                  </div>
                </div>
              )}
              {storeAdvances.length === 0
                ? <p className="text-sm text-[#68766D] mt-3">لا مشتريات مقدمة لها بعد.</p>
                : <ul className="space-y-2 mt-3">
                    {storeAdvances.map((x: Any) => (
                      <li key={x.id} className="bg-white border border-[#DCE4DE] rounded-xl px-3.5 py-3">
                        <div className="flex flex-wrap items-center gap-2 justify-between">
                          <span className="min-w-0"><b>{x.name}</b>
                            <span className={`badge ${advRemaining(x) <= 0.001 ? "b-ok" : "b-warn"} mr-2`}>{advRemaining(x) <= 0.001 ? "سُددت" : x.paidAmount > 0 ? "سُدد جزء منها" : "بانتظار السداد"}</span>
                            <span className="block text-xs text-[#68766D]">{dateAr(x.date || x.createdAt.slice(0, 10))} · قدمها {x.employee || "المشغل"}{x.note ? ` · ${x.note}` : ""}
                              {x.paidAmount > 0 ? ` · سُدد منها ${fmt(x.paidAmount, state.settings.currency)} والمتبقي ${fmt(advRemaining(x), state.settings.currency)}` : ""}</span></span>
                          <span className="flex items-center gap-2">
                            {x.receiptUrl && <a href={x.receiptUrl} target="_blank" rel="noreferrer" className="chip !min-h-[36px]">فاتورة الشراء</a>}
                            <b className="num">+{fmt(x.amount, state.settings.currency)}</b>
                          </span>
                        </div>
                        {c.can("record_payment") && (confirmDeleteAdv === x.id ? (
                          <div className="flex flex-wrap items-center gap-2 mt-2.5 bg-[#fbeae6] rounded-xl p-2.5">
                            <span className="font-bold text-[#B3402E] text-sm flex-1">حذف «{x.name}» من حسابها؟</span>
                            <button type="button" className="btn btn-danger !min-h-[40px]" onClick={async () => {
                              try { await api.deleteStoreAdvance({ actorId: c.user.id, id: x.id }); setConfirmDeleteAdv(null); await c.refresh(); c.toast("حُذفت من حسابها"); }
                              catch (e) { c.toast(errMsg(e)); }
                            }}>نعم، احذفها</button>
                            <button type="button" className="btn btn-ghost !min-h-[40px]" onClick={() => setConfirmDeleteAdv(null)}>تراجع</button>
                          </div>
                        ) : (
                          <div className="flex gap-2 mt-2.5">
                            <button type="button" className="btn btn-ghost !min-h-[40px]" onClick={() => setAdvForm({ id: x.id, name: x.name, amount: x.amount, date: x.date, note: x.note, receiptBlob: "", receiptUrl: x.receiptUrl })}><Pencil size={15} /> تعديل</button>
                            {x.paidAmount <= 0.001 && <button type="button" className="btn btn-ghost !min-h-[40px] !text-[#B3402E]" onClick={() => setConfirmDeleteAdv(x.id)}><Trash2 size={15} /> حذف</button>}
                          </div>
                        ))}
                      </li>
                    ))}
                  </ul>}
            </div>

            {c.can("record_payment") && acctRemaining > 0 && (
              <div className="mt-4 bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-4">
                <h4 className="font-bold">تسجيل دفعة من {store.name}</h4>
                <p className="text-xs text-[#68766D] mt-0.5">«دفع لنا اليوم المبلغ الفلاني» — ينقص من المتبقي فوراً ويظهر في كشف الحساب.</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                  <Field label="المبلغ *"><input aria-label="مبلغ الدفعة" type="text" inputMode="decimal" min="0" step="any" value={settleAmount || ""} onChange={(e) => setSettleAmount(Number(e.target.value))} /></Field>
                  <Field label="التاريخ"><input aria-label="تاريخ الدفعة" type="date" value={settleDate} onChange={(e) => setSettleDate(e.target.value)} /></Field>
                  <Field label="الطريقة">
                    <select aria-label="طريقة الدفع" value={settleMethod} onChange={(e) => setSettleMethod(e.target.value)}>
                      <option value="cash">نقداً</option><option value="card">شبكة</option><option value="transfer">تحويل</option>
                    </select>
                  </Field>
                  <Field label="ملاحظة"><input aria-label="ملاحظة الدفعة" value={settleNote} onChange={(e) => setSettleNote(e.target.value)} /></Field>
                </div>
                <div className="flex gap-2 mt-3">
                  <button type="button" className="chip" onClick={() => setSettleAmount(acctRemaining)}>سداد كامل المتبقي</button>
                  <button type="button" className="btn btn-gold flex-1" disabled={settleBusy} onClick={recordSettlement}>
                    {settleBusy ? "جارٍ التسجيل…" : "تسجيل الدفعة"}
                  </button>
                </div>
                {settleError && <p role="alert" className="mt-2 text-sm font-semibold text-[#B3402E]">{settleError}</p>}
              </div>
            )}

          </section>
          )}

          {storeView === "statement" && (
          <section className="card3d p-4 sm:p-5">
            <h4 className="font-bold text-lg">كشف الحساب</h4>
            <div className="flex flex-wrap items-center gap-2 mt-2.5">
              {[["all", "الكل"], ["7", "أسبوع"], ["14", "أسبوعان"], ["30", "شهر"], ["custom", "مخصص"]].map(([v, l]) => (
                <button key={v} type="button" className={`chip shrink-0 ${period === v ? "on" : ""}`} onClick={() => setPeriod(v || "all")}>{l}</button>
              ))}
            </div>
            {period === "custom" && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <Field label="من"><input aria-label="من تاريخ" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} /></Field>
                <Field label="إلى"><input aria-label="إلى تاريخ" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} /></Field>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2 mt-3 text-center">
              <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl px-1.5 py-2.5">
                <div className="text-[11px] sm:text-xs text-[#68766D] font-bold">فواتير الفترة</div>
                <div className="font-bold num text-[15px] sm:text-lg">{fmt(periodInvoiced, state.settings.currency)}</div>
              </div>
              <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl px-1.5 py-2.5">
                <div className="text-[11px] sm:text-xs text-[#68766D] font-bold">مشتريات مقدمة</div>
                <div className="font-bold num text-[15px] sm:text-lg">{fmt(periodAdvances.reduce((a: number, x: Any) => a + x.amount, 0), state.settings.currency)}</div>
              </div>
              <div className="bg-[#eef5f0] border border-[#cfe3d6] rounded-2xl px-1.5 py-2.5">
                <div className="text-[11px] sm:text-xs text-[#5c7a68] font-bold">دفعات الفترة</div>
                <div className="font-bold num text-[15px] sm:text-lg text-[#1E7A52]">{fmt(periodSettled, state.settings.currency)}</div>
              </div>
            </div>
            {statement.length === 0
              ? <p className="text-sm text-[#68766D] mt-3">لا حركات في هذه الفترة.</p>
              : <ul className="space-y-2 mt-3">
                  {statement.map((row: Any) => row.kind === "advance" ? (
                    <li key={`a${row.id}`} className="bg-[#f7ecd4] border border-[#e8d5a8] rounded-xl px-3.5 py-3 flex flex-wrap items-center gap-2 justify-between">
                      <span className="flex-1 min-w-0"><b>{row.name}</b><span className="badge b-gold mr-2">مشتريات قدمها المشغل من عنده</span>
                        <span className="block text-xs text-[#6d5a2e]">{dateAr(row.date || row.createdAt.slice(0, 10))}{row.note ? ` · ${row.note}` : ""}
                          {row.paidAmount > 0 ? ` · سُدد منها ${fmt(row.paidAmount, state.settings.currency)} والمتبقي ${fmt(advRemaining(row), state.settings.currency)}` : " · بانتظار السداد"}</span></span>
                      <b className="num whitespace-nowrap shrink-0">+{fmt(row.amount, state.settings.currency)}</b>
                    </li>
                  ) : row.kind === "invoice" ? (
                    <li key={`i${row.id}`} className="w-full bg-white border border-[#DCE4DE] rounded-2xl px-3.5 py-3.5">
                      <button type="button" onClick={() => c.openInvoice(row.id)} className="w-full text-right flex items-start gap-3">
                        {(row.payload?.modelSnapshot?.imageUrl || state.models.find((m: Any) => m.id === row.modelId)?.imageUrl) &&
                          <img src={row.payload?.modelSnapshot?.imageUrl || state.models.find((m: Any) => m.id === row.modelId)?.imageUrl}
                            alt={`صورة عباية ${row.payload?.modelSnapshot?.name || "الموديل"}`} className="w-16 h-20 rounded-xl object-cover shrink-0" loading="lazy" />}
                        <span className="flex-1 min-w-0">
                          <span className="flex flex-wrap items-baseline gap-x-2">
                            <b className="num whitespace-nowrap">{row.number}</b>
                            <b>{row.customerName}</b>
                          </span>
                          {row.payload?.modelSnapshot?.name && <span className="block text-sm text-[#4A5A51] mt-0.5">{row.payload.modelSnapshot.name}</span>}
                          <span className="block text-[13px] text-[#68766D] mt-0.5">{dateAr(row.createdAt.slice(0, 10))}</span>
                        </span>
                        <b className="num whitespace-nowrap text-[17px] shrink-0">+{fmt(row.total, state.settings.currency)}</b>
                      </button>
                      <p className="text-[13px] text-[#4A5A51] leading-relaxed mt-2.5 bg-[#FFFFFF] border border-[#E8EFEA] rounded-xl px-3 py-2">
                        {[row.payload?.veilType, row.payload?.buttons ? "بطقطق" : "بدون طقطق",
                          row.payload?.kloshChoice ? kloshLabel(row.payload.kloshChoice, invoiceCfg(state.settings)) : "",
                          row.payload?.source === "store_portal" ? "من بوابة المتجر" : ""].filter(Boolean).join(" · ")}
                      </p>
                      <div className="flex items-center gap-2 mt-3">
                        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                          <PrintDot payload={row.payload} />
                          <StatusBadges inv={row} />
                        </div>
                        <button type="button" aria-label={`طباعة مباشرة ${row.number}`} className="btn btn-gold !min-h-[42px] !px-4 shrink-0" onClick={() => quickPrint(c, row)}>
                          <Printer size={17} /> طباعة
                        </button>
                      </div>
                    </li>
                  ) : (
                    <li key={`s${row.id}`} className="bg-[#eef5f0] border border-[#cfe3d6] rounded-xl px-3.5 py-3">
                      <div className="flex flex-wrap items-center gap-2 justify-between">
                        <span className="flex-1 min-w-0"><b>دفعة من {store.name}</b>
                          {row.source === "store_portal" && <span className={`badge ${row.verified ? "b-ok" : "b-warn"} mr-2`}>
                            {row.verified ? "من البوابة — مؤكدة" : "مبلغ عنها من البوابة — بانتظار التأكيد"}</span>}
                          <span className="block text-xs text-[#5c574f]">
                            فترة {row.periodFrom ? `${dateAr(row.periodFrom)} ← ` : ""}{dateAr(row.date)} · {row.method === "cash" ? "نقداً" : row.method === "card" ? "شبكة" : "تحويل"}
                            {row.ordersCount ? ` · ${row.ordersCount} طلب` : ""}{row.upToNumber ? ` · حتى الطلب ${row.upToNumber}` : ""}
                            {row.note ? ` · ${row.note}` : ""} · سجّلها {row.employee}{row.upToNumber ? " · صُفّر الحساب بعدها" : " · دفعة جزئية والمتبقي يرحّل"}
                          </span></span>
                        <b className="num whitespace-nowrap shrink-0 text-[#1E7A52]">-{fmt(row.amount, state.settings.currency)}</b>
                      </div>
                      {c.can("record_payment") && (
                        confirmReverse === row.id ? (
                          <div className="flex flex-wrap items-center gap-2 mt-2.5 bg-[#fbeae6] rounded-xl p-2.5">
                            <span className="font-bold text-[#B3402E] text-sm flex-1">عكس هذه الدفعة؟ يعود مبلغها مستحقاً على فواتيرها ويُحذف سجل الفترة.</span>
                            <button type="button" className="btn btn-danger !min-h-[40px]" onClick={async () => {
                              try { await api.reverseStoreSettlement({ actorId: c.user.id, settlementId: row.id }); setConfirmReverse(null); await c.refresh(); c.toast("تم عكس الدفعة وعاد المبلغ مستحقاً"); }
                              catch (e) { c.toast(errMsg(e)); }
                            }}>نعم، اعكسها</button>
                            <button type="button" className="btn btn-ghost !min-h-[40px]" onClick={() => setConfirmReverse(null)}>تراجع</button>
                          </div>
                        ) : (
                          <div className="flex gap-2 mt-2.5">
                            {row.source === "store_portal" && !row.verified && (
                              <button type="button" className="btn btn-gold flex-1 !min-h-[42px]" onClick={async () => {
                                try { await api.verifyStoreSettlement({ actorId: c.user.id, settlementId: row.id }); await c.refresh(); c.toast(`تم تأكيد استلام دفعة ${store.name}`); }
                                catch (e) { c.toast(errMsg(e)); }
                              }}>تأكيد استلام الدفعة</button>
                            )}
                            <button type="button" className="btn btn-ghost !min-h-[42px]" onClick={() => setConfirmReverse(row.id)}>عكس / تعديل الدفعة</button>
                          </div>
                        )
                      )}
                    </li>
                  ))}
                </ul>}
          </section>
          )}
        </>
      )}
      {storeForm && <StoreForm c={c} initial={storeForm} onClose={() => setStoreForm(null)} />}
      {modelForm && <ModelForm c={c} initial={modelForm} onClose={() => setModelForm(null)} />}
    </div>
  );
}

function StoreForm({ c, initial, onClose }: Any) {
  /* مسودة النموذج تُحفظ على الجهاز أثناء الكتابة: إن انقفل التطبيق أو أُعيد
     تحميله لا يضيع ما كُتب، وتُمسح عند الحفظ أو الإغلاق. */
  const draftKey = `khamila-store-draft-${initial.id || "new"}`;
  const draft = (() => { try { return JSON.parse(localStorage.getItem(draftKey) || "null"); } catch { return null; } })();
  const [f, setF] = useState<Any>({ name: "", phone: "", manager: "", notes: "", status: "active", logoBlob: "", logoUrl: null, ...initial, ...(draft?.f || {}) });
  const [portalCode, setPortalCode] = useState(""); // كلمة المرور لا تُحفظ على الجهاز أبداً
  const [hasCode, setHasCode] = useState(!!initial.hasPortalCode);
  const [uploading, setUploading] = useState(false);
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  useEffect(() => {
    try {
      if (f.name || f.phone || f.manager || f.notes)
        localStorage.setItem(draftKey, JSON.stringify({ f: { name: f.name, phone: f.phone, manager: f.manager, notes: f.notes, status: f.status, logoBlob: f.logoBlob, logoUrl: String(f.logoUrl || "").startsWith("blob:") ? null : f.logoUrl } }));
    } catch { /* ignore */ }
  }, [f]);
  const close = () => { try { localStorage.removeItem(draftKey); } catch { /* ignore */ } onClose(); };
  return (
    <Modal title={initial.id ? `إعدادات المصممة — ${initial.name}` : "إضافة مصممة / متجر"} onClose={close}>
      <div className="space-y-3">
        <Field label="اسم المصممة / المتجر *"><input {...FIELDS.saveStore.name} aria-label="اسم المصممة" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="رقم التواصل"><input aria-label="رقم التواصل" inputMode="tel" dir="ltr" className="text-left" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="اسم المسؤول"><input aria-label="اسم المسؤول" value={f.manager} onChange={(e) => set("manager", e.target.value)} /></Field>
        </div>
        <ImagePicker label="شعار المصممة / المتجر" url={f.logoUrl} busy={uploading} onPick={async (file) => {
          setUploading(true);
          // معاينة محلية فورية من الجهاز نفسه، والحفظ بالمفتاح المرفوع
          const preview = URL.createObjectURL(file);
          setF((x: Any) => ({ ...x, logoUrl: preview }));
          try { const up = await fileToUpload(api, c.user.id, file); setF((x: Any) => ({ ...x, logoBlob: up.key, logoUrl: preview })); }
          catch (e) { c.toast(errMsg(e)); } setUploading(false);
        }} />
        <Field label="الحالة"><select aria-label="الحالة" value={f.status} onChange={(e) => set("status", e.target.value)}>
          <option value="active">نشط</option><option value="inactive">معطّل</option></select></Field>
        <Field label="ملاحظات"><textarea aria-label="ملاحظات" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
        <div className="border-2 border-[#0B5C46]/60 rounded-2xl p-3.5 bg-[#FFFFFF]">
          <h4 className="font-bold flex items-center gap-2"><KeyRound size={17} className="text-[#0B5C46]" /> كلمة مرور المتجر — دخول موحد</h4>
          <p className="text-xs text-[#68766D] mt-1">
            {initial.id
              ? (hasCode ? "كلمة مرورها مضبوطة •••••• — محفوظة مشفّرة ولا تظهر. اكتب كلمة جديدة لتغييرها، أو ألغها لمنع دخولها. تدخل بها من خانة الدخول نفسها فتفتح بوابتها."
                         : "لا كلمة مرور لها بعد — سوِّ كلمتها الخاصة هنا لتدخل بها من خانة الدخول نفسها فتفتح بوابتها وترى موديلاتها فقط.")
              : "سوِّ كلمة مرورها الخاصة من الآن (اختياري) — تدخل بها من خانة الدخول نفسها فتفتح بوابتها. كل متجر كلمته لحاله ولا تتكرر مع موظف."}
          </p>
          <div className="flex gap-2 mt-2.5">
            <input aria-label="كلمة مرور المتجر" dir="ltr" className="text-left flex-1 num" autoComplete="off" autoCapitalize="none" spellCheck={false}
              placeholder={hasCode ? "كلمة جديدة لتغيير الحالية" : "مثال: damj2026"}
              value={portalCode} onChange={(e) => setPortalCode(e.target.value)} />
            {initial.id && (
              <button type="button" className="btn btn-gold shrink-0" disabled={busy} onClick={async () => {
                if (portalCode.trim().replace(/\s+/g, "").length < 4) { c.toast("كلمة مرور المتجر 4 أحرف أو أرقام على الأقل"); return; }
                // تأكيد فعلي: تُزامَن الآن ويُتحقق أنها وصلت الخادم قبل قول
                // «تم» — كلمة معلقة على الجهاز لا يدخل بها المتجر.
                const r = await run(async () => {
                  await api.manageStoreShare({ actorId: c.user.id, storeId: initial.id, op: "setCode", code: portalCode.trim() });
                  await Promise.race([syncOutbox(), new Promise((res) => setTimeout(res, 15000))]);
                  const pending = listOutbox().find((o) => o.action === "manageStoreShare"
                    && (o.args as Any).storeId === initial.id && (o.args as Any).op === "setCode");
                  if (pending?.failed) throw new Error(`لم تصل كلمة المرور للخادم: ${pending.failed}`);
                  await c.refresh();
                  return pending ? "queued" : "synced";
                }, "");
                if (r === "synced") { setHasCode(true); setPortalCode(""); c.toast(`تم ضبط كلمة مرور ${initial.name} — تدخل بها الآن من خانة الدخول`); }
                else if (r === "queued") { setHasCode(true); setPortalCode(""); c.toast("حُفظت كلمة المرور على الجهاز وستُفعَّل فور اكتمال المزامنة — راجع شريط المزامنة أعلى الشاشة"); }
              }}>{hasCode ? "تغيير الكلمة" : "حفظ الكلمة"}</button>
            )}
          </div>
          {initial.id && hasCode && (
            <button type="button" className="btn btn-danger w-full mt-2" disabled={busy} onClick={async () => {
              const r = await run(async () => {
                await api.manageStoreShare({ actorId: c.user.id, storeId: initial.id, op: "revoke" });
                await c.refresh();
              }, `أُلغيت كلمة مرور ${initial.name}`);
              if (r !== null) setHasCode(false);
            }}><Lock size={16} /> إلغاء كلمة المرور</button>
          )}
          {initial.id && (
            <label className="!mb-0 flex items-center justify-between gap-3 bg-white border border-[#DCE4DE] rounded-xl px-3.5 py-2.5 cursor-pointer mt-2.5">
              <span className="font-bold text-sm">إظهار السعر المتفق عليه في بوابتها
                <span className="block text-xs text-[#68766D] font-normal">مخفي افتراضياً</span></span>
              <input type="checkbox" aria-label="إظهار السعر في بوابة المتجر" className="!w-6 !h-6 accent-[#0B5C46]"
                checked={!!f.shareShowPrice} onChange={async (e) => {
                  set("shareShowPrice", e.target.checked);
                  await api.manageStoreShare({ actorId: c.user.id, storeId: initial.id, op: "setShowPrice", showPrice: e.target.checked });
                  await c.refresh();
                }} />
            </label>
          )}
        </div>
        <Err error={error} />
        <button type="button" className="btn btn-ink w-full" disabled={busy} onClick={async () => {
          const r = await run(async () => {
            const code = portalCode.trim();
            if (code && code.replace(/\s+/g, "").length < 4) throw new Error("كلمة مرور المتجر 4 أحرف أو أرقام على الأقل");
            if (!f.name?.trim()) throw new Error("اسم المصممة / المتجر مطلوب");
            // عملية واحدة: المتجر وكلمة مروره يُحفظان معاً أو لا يُحفظ شيء،
            // ثم تحقق فعلي من الخادم وإعادة محاولة تلقائية إن لم يظهر السجل
            const payload = { actorId: c.user.id, id: initial.id, name: f.name, phone: f.phone, manager: f.manager,
              notes: f.notes, status: f.status, logoBlob: f.logoBlob || "", portalCode: code || undefined };
            const saved: Any = await api.saveStore(payload);
            if (code) {
              // كلمة مرور مع الحفظ: مزامنة فورية وتأكيد وصول قبل ادعاء جاهزيتها
              await Promise.race([syncOutbox(), new Promise((res) => setTimeout(res, 15000))]);
              const pending = listOutbox().find((o) => o.action === "saveStore"
                && ((o.args as Any).portalCode || (o.args as Any).name === f.name));
              if (pending?.failed) throw new Error(`حُفظ المتجر على الجهاز لكن كلمة مروره لم تصل الخادم: ${pending.failed}`);
              await c.refresh();
              return pending ? "queued" : "synced";
            }
            if (navigator.onLine && !saved?.queued) {
              const verify = async () => {
                const st: Any = await api.getState({ actorId: c.user.id });
                return (st.stores || []).find((x: Any) => x.id === (saved?.id || initial.id)
                  || (x.name === f.name.trim() && (!code || x.hasPortalCode)));
              };
              if (!(await verify())) {
                try { await api.saveStore({ ...payload, id: undefined }); }
                catch (e: Any) { if (!String(e?.message || "").includes("مستخدمة لمتجر")) throw e; }
                if (!(await verify())) throw new Error("تعذّر تأكيد حفظ المصممة — تحقق من الاتصال وحاول مرة أخرى، بياناتك في النموذج محفوظة");
              }
            }
            await c.refresh();
            return "synced";
          }, "");
          if (r === "synced") c.toast(portalCode.trim()
            ? "تم الحفظ وكلمة مرور المتجر مفعّلة — تدخل بها الآن من خانة الدخول"
            : initial.id ? "تم حفظ إعدادات المصممة" : "تمت إضافة المصممة");
          else if (r === "queued") c.toast("حُفظ على الجهاز وكلمة المرور تُفعَّل فور اكتمال المزامنة — راجع شريط المزامنة أعلى الشاشة");
          if (r !== null) close();
        }}>حفظ المصممة</button>
        {initial.id && <button type="button" className="btn btn-danger w-full" disabled={busy} onClick={async () => {
          const r = await run(async () => { await api.deleteStore({ actorId: c.user.id, id: initial.id }); await c.refresh(); }, "تم حذف المصممة");
          if (r !== null) close();
        }}>حذف المصممة</button>}
      </div>
    </Modal>
  );
}

function ModelForm({ c, initial, onClose }: Any) {
  const [f, setF] = useState<Any>({ name: "", sku: "", description: "", fabric: "", color: "", cut: "", sleeve: "", cloosh: "",
    additions: "", fabricQty: 0, basePrice: 0, notes: "", imageBlob: "", imageUrl: null, extraImages: [], ...initial });
  /* صور الموديل كلها في قائمة واحدة: الأولى رئيسية وبقيتها إضافية —
     يقدر يختار أكثر من عشر صور دفعة واحدة وتُحفظ كلها مع الموديل */
  const [images, setImages] = useState<{ key: string; url: string | null }[]>(() => {
    const list: { key: string; url: string | null }[] = [];
    if (initial.imageBlob || initial.imageUrl) list.push({ key: initial.imageBlob || "", url: initial.imageUrl || null });
    const keys: string[] = initial.extraImages || [];
    const urls: (string | null)[] = initial.extraImageUrls || [];
    keys.forEach((k: string, i: number) => list.push({ key: k, url: urls[i] || null }));
    return list;
  });
  const [uploading, setUploading] = useState(false);
  const [uploadText, setUploadText] = useState("");
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  const versions: Any[] = initial.versions || [];
  async function pickImages(files: File[]) {
    const room = MODEL_IMAGES_MAX - images.length;
    if (room <= 0) { c.toast(`الحد الأقصى ${MODEL_IMAGES_MAX} صورة للموديل الواحد`); return; }
    const batch = files.slice(0, room);
    if (files.length > room) c.toast(`أُخذت أول ${room} صورة فقط — الحد الأقصى ${MODEL_IMAGES_MAX} صورة للموديل`);
    setUploading(true);
    const added: { key: string; url: string | null }[] = [];
    for (let i = 0; i < batch.length; i++) {
      setUploadText(`جارٍ رفع الصور… ${i + 1} من ${batch.length}`);
      try { const up = await fileToUpload(api, c.user.id, batch[i]!); added.push({ key: up.key, url: up.url }); }
      catch (e) { c.toast(errMsg(e)); }
    }
    if (added.length) setImages((x) => [...x, ...added].slice(0, MODEL_IMAGES_MAX));
    setUploading(false); setUploadText("");
  }
  return (
    <Modal title={initial.id ? `تعديل موديل ${initial.name}` : "إضافة موديل لهذه المصممة"} onClose={onClose} wide>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="اسم الموديل *"><input {...FIELDS.saveModel.name} aria-label="اسم الموديل" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="رقم الموديل"><input aria-label="رقم الموديل" dir="ltr" className="text-left" value={f.sku} onChange={(e) => set("sku", e.target.value)} /></Field>
        <div className="sm:col-span-2">
          <MultiImagePicker label="صور الموديل" images={images} busy={uploading} busyText={uploadText}
            onPick={pickImages}
            onRemove={(i) => setImages((x) => x.filter((_, j) => j !== i))}
            onMakeMain={(i) => setImages((x) => [x[i]!, ...x.filter((_, j) => j !== i)])} />
        </div>
        <Field label="نوع الكلوش"><input aria-label="نوع الكلوش" value={f.cloosh} onChange={(e) => set("cloosh", e.target.value)} /></Field>
        <Field label="نوع القماش"><input aria-label="نوع القماش" value={f.fabric} onChange={(e) => set("fabric", e.target.value)} /></Field>
        <Field label="سعر الخياطة المتفق عليه شامل الطرحة *"><input aria-label="سعر الخياطة المتفق عليه" type="text" inputMode="decimal" min="0" step="any" value={f.basePrice || ""} onChange={(e) => set("basePrice", Number(e.target.value))} /></Field>
      </div>
      <div className="mt-3"><Field label="ملاحظات — بقية أوصاف الموديل"><textarea aria-label="ملاحظات الموديل" rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field></div>
      {initial.id && <p className="text-xs text-[#68766D] mt-2">عند الحفظ يُحفظ الإصدار الحالي تلقائياً ويمكن استعادته لاحقاً.</p>}
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-3" disabled={busy || uploading} onClick={async () => {
        const r = await run(async () => {
          await api.saveModel({ actorId: c.user.id, id: initial.id, ...f,
            imageBlob: images[0]?.key || "", imageUrl: images[0]?.url || null,
            extraImages: images.slice(1).map((x) => x.key),
            extraImageUrls: images.slice(1).map((x) => x.url) });
          await c.refresh();
        }, images.length > 1 ? `تم حفظ الموديل بصوره (${images.length} صورة) في مكتبة المصممة` : "تم حفظ الموديل في مكتبة المصممة");
        if (r !== null) onClose();
      }}>حفظ الموديل</button>
      {versions.length > 0 && (
        <div className="mt-4">
          <h4 className="font-bold flex items-center gap-2"><History size={17} /> الإصدارات السابقة ({versions.length})</h4>
          <ul className="space-y-2 mt-2">{versions.map((v: Any, i: number) => (
            <li key={i} className="flex items-center justify-between bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-3 py-2.5 text-sm">
              <span>{v.snapshot?.name} · {timeAr(v.at)} · {v.by}</span>
              <button type="button" className="btn btn-ghost !min-h-[38px]" disabled={busy} onClick={async () => {
                const r = await run(async () => { await api.restoreModelVersion({ actorId: c.user.id, id: initial.id, versionIndex: i }); await c.refresh(); }, "تمت استعادة الإصدار");
                if (r !== null) onClose();
              }}>استعادة</button>
            </li>))}</ul>
        </div>
      )}
      {initial.id && <button type="button" className="btn btn-danger w-full mt-3" disabled={busy} onClick={async () => {
        const r = await run(async () => { await api.deleteModel({ actorId: c.user.id, id: initial.id }); await c.refresh(); }, "تم حذف الموديل");
        if (r !== null) onClose();
      }}>حذف الموديل</button>}
    </Modal>
  );
}

export function Inventory({ c }: Any) {
  const { state } = c;
  const [owner, setOwner] = useState<string>("workshop");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Any>(null);
  const [move, setMove] = useState<Any>(null);
  const [showMoves, setShowMoves] = useState(false);
  const storeId = owner.startsWith("store:") ? Number(owner.slice(6)) : null;
  const items = state.inventory.filter((i: Any) =>
    (storeId ? (i.ownerType === "store" && i.storeId === storeId) : i.ownerType === "workshop") &&
    (!q || i.name.includes(q) || i.code.includes(q) || i.color.includes(q)));
  return (
    <div>
      <SectionHead title="المخزون" sub="مخزون المشغل وكل مصممة مستقل — الخصم من المصدر الصحيح فقط"
        action={c.can("manage_inventory") ? <button type="button" className="btn btn-ink" onClick={() => setForm({ ownerType: storeId ? "store" : "workshop", storeId })}><Plus size={18} /> صنف قماش</button> : undefined} />
      <div className="flex flex-wrap gap-2 pb-3">
        <button type="button" className={`chip shrink-0 ${owner === "workshop" ? "on" : ""}`} onClick={() => setOwner("workshop")}>المشغل</button>
        {state.stores.map((s: Any) => (
          <button key={s.id} type="button" className={`chip shrink-0 ${owner === `store:${s.id}` ? "on" : ""}`} onClick={() => setOwner(`store:${s.id}`)}>مخزون {s.name}</button>
        ))}
        <button type="button" className="chip shrink-0" onClick={() => setShowMoves(!showMoves)}><History size={15} /> سجل الحركات</button>
      </div>
      <SearchBox value={q} onChange={setQ} placeholder="ابحث باسم القماش أو الرمز أو اللون…" />
      {items.length === 0
        ? <div className="mt-4"><Empty icon={<Boxes size={28} />} title="لا أصناف في هذا المخزون" hint="أضف أقمشتك بكمياتها وحدّها الأدنى ليخصم النظام الاستهلاك تلقائياً وينبّهك قبل النفاد."
            action={c.can("manage_inventory") ? <button type="button" className="btn btn-gold" onClick={() => setForm({ ownerType: storeId ? "store" : "workshop", storeId })}>إضافة صنف</button> : undefined} /></div>
        : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3 mt-4">
            {items.map((i: Any) => (
              <article key={i.id} className="card3d p-4">
                <div className="flex justify-between items-start gap-2">
                  <div><h3 className="font-bold">{i.name}</h3>
                    <p className="text-sm text-[#68766D]">{[i.type, i.color, i.code && `رمز ${i.code}`, i.location].filter(Boolean).join(" · ")}</p></div>
                  {i.qty <= 0 ? <span className="badge b-danger">غير متوفر</span> : i.qty <= i.minQty ? <span className="badge b-warn">مخزون منخفض</span> : <span className="badge b-ok">متوفر</span>}
                </div>
                <p className="mt-3"><span className="font-bold num text-3xl">{fmtN(i.qty)}</span> <span className="text-[#68766D]">{i.unit}</span>
                  <span className="text-sm text-[#68766D]"> · الحد الأدنى {fmtN(i.minQty)}</span></p>
                <div className="h-2 rounded-full bg-[#EFE9DD] overflow-hidden mt-2" dir="ltr">
                  <div className="h-full rounded-full" style={{ width: `${Math.min(100, i.minQty > 0 ? (i.qty / (i.minQty * 3)) * 100 : 100)}%`,
                    background: i.qty <= i.minQty ? "#B3402E" : "#0B5C46" }} />
                </div>
                {i.purchasePrice > 0 && <p className="text-sm text-[#68766D] mt-2">سعر الشراء: <span className="num">{fmt(i.purchasePrice, state.settings.currency)}</span>/{i.unit}{i.supplierName ? ` · ${i.supplierName}` : ""}</p>}
                <div className="flex gap-2 mt-3">
                  {c.can("adjust_inventory") && <button type="button" className="btn btn-gold flex-1 !min-h-[42px]" onClick={() => setMove(i)}><ArrowLeftRight size={16} /> حركة / جرد</button>}
                  {c.can("manage_inventory") && <button type="button" aria-label={`تعديل ${i.name}`} className="btn btn-ghost !min-h-[42px] !px-3" onClick={() => setForm(i)}><Pencil size={15} /></button>}
                </div>
              </article>
            ))}
          </div>}
      {showMoves && (
        <section className="card3d p-4 mt-4">
          <h3 className="font-bold mb-2">آخر حركات المخزون</h3>
          {state.movements.length === 0 ? <p className="text-sm text-[#68766D]">لا حركات بعد.</p>
            : <ul className="divide-y divide-[#E4ECE6] text-sm">{state.movements.slice(0, 40).map((m: Any) => {
                const item = state.inventory.find((i: Any) => i.id === m.itemId);
                const kindAr: Record<string, string> = { opening: "رصيد افتتاحي", add: "إضافة", issue: "صرف", consumption: "استهلاك فاتورة",
                  return: "إرجاع", transfer_out: "تحويل صادر", transfer_in: "تحويل وارد", adjust: "تسوية", damage: "إتلاف/فاقد", stocktake: "جرد فعلي" };
                return <li key={m.id} className="flex justify-between gap-3 py-2.5">
                  <span><b>{item?.name || "صنف محذوف"}</b> · {kindAr[m.kind] || m.kind}{m.reason ? <span className="block text-xs text-[#68766D]">{m.reason}</span> : null}</span>
                  <span className="text-left"><span className="num font-bold">{fmtN(m.qty)}</span><span className="block text-xs text-[#68766D]">{timeAr(m.createdAt)} · {m.actor}</span></span>
                </li>;
              })}</ul>}
        </section>
      )}
      {form && <InventoryForm c={c} initial={form} onClose={() => setForm(null)} />}
      {move && <MovementForm c={c} item={move} onClose={() => setMove(null)} />}
    </div>
  );
}

function InventoryForm({ c, initial, onClose }: Any) {
  const [f, setF] = useState<Any>({ name: "", code: "", type: "", color: "", width: "", unit: "متر", qty: 0, minQty: 0,
    supplierName: "", purchasePrice: 0, lastSupply: "", location: "", notes: "", ...initial });
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  return (
    <Modal title={initial.id ? "تعديل صنف مخزون" : "صنف قماش جديد"} onClose={onClose} wide>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="اسم القماش *"><input {...FIELDS.saveInventoryItem.name} aria-label="اسم القماش" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="رمز الصنف"><input aria-label="رمز الصنف" value={f.code} onChange={(e) => set("code", e.target.value)} /></Field>
        <Field label="النوع"><input aria-label="النوع" placeholder="كريب / ندا / شيفون…" value={f.type} onChange={(e) => set("type", e.target.value)} /></Field>
        <Field label="اللون"><input aria-label="اللون" value={f.color} onChange={(e) => set("color", e.target.value)} /></Field>
        <Field label="عرض القماش"><input aria-label="عرض القماش" value={f.width} onChange={(e) => set("width", e.target.value)} /></Field>
        <Field label="وحدة القياس"><select aria-label="وحدة القياس" value={f.unit} onChange={(e) => set("unit", e.target.value)}>
          <option>متر</option><option>ياردة</option><option>قطعة</option><option>لفة</option></select></Field>
        {!initial.id && <Field label="الكمية الحالية"><input aria-label="الكمية الحالية" type="text" inputMode="decimal" min="0" step="any" value={f.qty || ""} onChange={(e) => set("qty", Number(e.target.value))} /></Field>}
        <Field label="الحد الأدنى للتنبيه"><input aria-label="الحد الأدنى" type="text" inputMode="decimal" min="0" step="any" value={f.minQty || ""} onChange={(e) => set("minQty", Number(e.target.value))} /></Field>
        <Field label="اسم المورد"><input aria-label="اسم المورد" value={f.supplierName} onChange={(e) => set("supplierName", e.target.value)} /></Field>
        <Field label="سعر الشراء للمتر"><input aria-label="سعر الشراء" type="text" inputMode="decimal" min="0" step="any" value={f.purchasePrice || ""} onChange={(e) => set("purchasePrice", Number(e.target.value))} /></Field>
        <Field label="تاريخ آخر توريد"><input aria-label="آخر توريد" type="date" value={f.lastSupply} onChange={(e) => set("lastSupply", e.target.value)} /></Field>
        <Field label="موقع التخزين"><input aria-label="موقع التخزين" value={f.location} onChange={(e) => set("location", e.target.value)} /></Field>
      </div>
      <div className="mt-3"><Field label="ملاحظات"><textarea aria-label="ملاحظات" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field></div>
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-3" disabled={busy} onClick={async () => {
        const r = await run(async () => { await api.saveInventoryItem({ actorId: c.user.id, id: initial.id, ...f }); await c.refresh(); }, "تم حفظ الصنف");
        if (r !== null) onClose();
      }}>حفظ الصنف</button>
      {initial.id && <button type="button" className="btn btn-danger w-full mt-2" disabled={busy} onClick={async () => {
        const r = await run(async () => { await api.deleteInventoryItem({ actorId: c.user.id, id: initial.id }); await c.refresh(); }, "تم حذف الصنف");
        if (r !== null) onClose();
      }}>حذف الصنف (رصيده صفر فقط)</button>}
    </Modal>
  );
}

function MovementForm({ c, item, onClose }: Any) {
  const [kind, setKind] = useState("add");
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState("");
  const [toItemId, setToItemId] = useState(0);
  const { busy, error, run } = useBusy(c.toast);
  const kinds: [string, string][] = [["add", "إضافة كمية"], ["issue", "صرف كمية"], ["return", "إرجاع كمية"],
    ["transfer_out", "تحويل لمخزن آخر"], ["adjust", "تسوية (+/-)"], ["damage", "إتلاف / فاقد"], ["stocktake", "جرد فعلي"]];
  return (
    <Modal title={`حركة مخزون — ${item.name}`} onClose={onClose}>
      <p className="text-sm text-[#68766D]">الرصيد الحالي: <b className="num text-[#0E1F18]">{fmtN(item.qty)} {item.unit}</b></p>
      <div className="flex flex-wrap gap-2 mt-3">
        {kinds.map(([v, l]) => <button key={v} type="button" className={`chip ${kind === v ? "on" : ""}`} onClick={() => setKind(v)}>{l}</button>)}
      </div>
      <div className="space-y-3 mt-4">
        <Field label={kind === "stocktake" ? "الكمية الفعلية بعد الجرد" : "الكمية"}>
          <input aria-label="الكمية" type="text" inputMode="decimal" step="any" value={qty || ""} onChange={(e) => setQty(Number(e.target.value))} /></Field>
        {kind === "stocktake" && <p className="text-sm bg-[#FFFFFF] rounded-xl p-3">المسجل {fmtN(item.qty)} والفعلي {fmtN(qty)} — الفرق <b className="num">{fmtN(qty - item.qty)}</b> {qty - item.qty < 0 ? "(عجز)" : qty - item.qty > 0 ? "(زيادة)" : ""} وسيُحفظ في سجل الجرد عند الاعتماد.</p>}
        {kind === "transfer_out" && (
          <Field label="الصنف المستقبِل في المخزن الآخر">
            <select aria-label="الصنف المستقبِل" value={toItemId} onChange={(e) => setToItemId(Number(e.target.value))}>
              <option value={0}>اختر الصنف…</option>
              {c.state.inventory.filter((i: Any) => i.id !== item.id).map((i: Any) => (
                <option key={i.id} value={i.id}>{i.name} — {i.ownerType === "store" ? c.state.stores.find((s: Any) => s.id === i.storeId)?.name : "المشغل"}</option>
              ))}
            </select></Field>
        )}
        <Field label="السبب / ملاحظة"><input aria-label="السبب" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-3" disabled={busy} onClick={async () => {
        const r = await run(async () => {
          await api.stockMovement({ actorId: c.user.id, itemId: item.id, kind, qty, reason, toItemId: toItemId || undefined });
          await c.refresh();
        }, "تم تسجيل حركة المخزون");
        if (r !== null) onClose();
      }}>{kind === "stocktake" ? "اعتماد نتيجة الجرد" : "تنفيذ الحركة"}</button>
    </Modal>
  );
}

export function Expenses({ c }: Any) {
  const { state } = c;
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [form, setForm] = useState<Any>(null);
  const month = todayStr().slice(0, 7);
  const list = state.expenses.filter((e: Any) => (cat === "all" || e.category === cat) &&
    (!q || e.name.includes(q) || e.beneficiary.includes(q) || e.employee.includes(q)));
  return (
    <div>
      <SectionHead title="المصروفات" sub="EXPENSES MANAGEMENT — تنعكس على التقارير والإقفال تلقائياً"
        action={<button type="button" className="btn btn-ink" onClick={() => setForm({})}><Plus size={18} /> مصروف</button>} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {[["مصروفات اليوم", state.expenses.filter((e: Any) => e.date === todayStr()).reduce((a: number, e: Any) => a + e.amount, 0)],
          ["مصروفات الشهر", state.expenses.filter((e: Any) => (e.date || "").startsWith(month)).reduce((a: number, e: Any) => a + e.amount, 0)],
          ["نقدي (الشهر)", state.expenses.filter((e: Any) => (e.date || "").startsWith(month) && e.method === "cash").reduce((a: number, e: Any) => a + e.amount, 0)],
          ["بنكي/شبكة (الشهر)", state.expenses.filter((e: Any) => (e.date || "").startsWith(month) && e.method !== "cash").reduce((a: number, e: Any) => a + e.amount, 0)],
        ].map(([l, v]: Any) => (
          <div key={l} className="card3d p-4"><span className="text-[13px] text-[#68766D] font-bold">{l}</span>
            <span className="block font-bold text-xl num mt-1">{fmt(v, state.settings.currency)}</span></div>
        ))}
      </div>
      <SearchBox value={q} onChange={setQ} placeholder="ابحث باسم المصروف أو المستفيد أو الموظف…" />
      <div className="flex flex-wrap gap-2 py-3">
        <button type="button" className={`chip shrink-0 ${cat === "all" ? "on" : ""}`} onClick={() => setCat("all")}>كل التصنيفات</button>
        {(state.settings.expenseCategories || []).map((x: string) => (
          <button key={x} type="button" className={`chip shrink-0 ${cat === x ? "on" : ""}`} onClick={() => setCat(x)}>{x}</button>
        ))}
      </div>
      {list.length === 0
        ? <Empty icon={<WalletCards size={28} />} title="لا مصروفات مسجلة" hint="سجّل الإيجار والكهرباء والمشتريات وكل خارجيات المشغل لتدخل في الإقفال وصافي الربح."
            action={<button type="button" className="btn btn-gold" onClick={() => setForm({})}>تسجيل مصروف</button>} />
        : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {list.map((e: Any) => (
              <article key={e.id} className="card3d p-4">
                <div className="flex justify-between gap-2">
                  <div><h3 className="font-bold">{e.name}</h3><p className="text-sm text-[#68766D]">{e.category} · {dateAr(e.date)}</p></div>
                  <span className="font-bold num text-lg">{fmt(e.amount, state.settings.currency)}</span>
                </div>
                <p className="text-sm text-[#4A5A51] mt-2">{e.method === "cash" ? "نقداً" : "شبكة/بنكي"}{e.beneficiary ? ` · المستفيد: ${e.beneficiary}` : ""} · سجّله {e.employee}</p>
                {e.description && <p className="kh-copyable text-sm mt-1">{e.description}</p>}
                {e.receiptUrl && <img src={e.receiptUrl} alt="إيصال المصروف" className="w-full h-36 object-cover rounded-xl mt-3" />}
                <button type="button" className="btn btn-ghost w-full mt-3 !min-h-[42px]" onClick={() => setForm(e)}><Pencil size={15} /> تعديل</button>
              </article>
            ))}
          </div>}
      {form && <ExpenseForm c={c} initial={form} onClose={() => setForm(null)} />}
    </div>
  );
}

function ExpenseForm({ c, initial, onClose }: Any) {
  const [f, setF] = useState<Any>({ name: "", category: c.state.settings.expenseCategories?.[0] || "أخرى", amount: 0,
    date: todayStr(), method: "cash", beneficiary: "", description: "", receiptBlob: "", receiptUrl: null, ...initial });
  const [uploading, setUploading] = useState(false);
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  return (
    <Modal title={initial.id ? "تعديل مصروف" : "تسجيل مصروف"} onClose={onClose}>
      <div className="space-y-3">
        <Field label="اسم المصروف *"><input {...FIELDS.saveExpense.name} aria-label="اسم المصروف" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="التصنيف"><select aria-label="التصنيف" value={f.category} onChange={(e) => set("category", e.target.value)}>
            {(c.state.settings.expenseCategories || []).map((x: string) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="المبلغ *"><input {...FIELDS.saveExpense.amount} aria-label="المبلغ" type="text" inputMode="decimal" step="any" value={f.amount || ""} onChange={(e) => set("amount", Number(e.target.value))} /></Field>
          <Field label="التاريخ"><input aria-label="التاريخ" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
          <Field label="طريقة الدفع"><select aria-label="طريقة الدفع" value={f.method} onChange={(e) => set("method", e.target.value)}>
            <option value="cash">نقداً</option><option value="card">شبكة / بنكي</option></select></Field>
        </div>
        <Field label="المستفيد"><input aria-label="المستفيد" value={f.beneficiary} onChange={(e) => set("beneficiary", e.target.value)} /></Field>
        <Field label="الوصف"><textarea aria-label="الوصف" rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
        <ImagePicker label="صورة الإيصال أو الفاتورة" url={f.receiptUrl} busy={uploading} onPick={async (file) => {
          setUploading(true);
          try { const up = await fileToUpload(api, c.user.id, file); setF((x: Any) => ({ ...x, receiptBlob: up.key, receiptUrl: up.url })); }
          catch (e) { c.toast(errMsg(e)); } setUploading(false);
        }} />
        <Err error={error} />
        <button type="button" className="btn btn-ink w-full" disabled={busy} onClick={async () => {
          const r = await run(async () => { await api.saveExpense({ actorId: c.user.id, id: initial.id, ...f }); await c.refresh(); }, "تم حفظ المصروف وانعكس على التقارير");
          if (r !== null) onClose();
        }}>حفظ المصروف</button>
        {initial.id && <button type="button" className="btn btn-danger w-full" disabled={busy} onClick={async () => {
          const r = await run(async () => { await api.deleteExpense({ actorId: c.user.id, id: initial.id }); await c.refresh(); }, "تم حذف المصروف");
          if (r !== null) onClose();
        }}>حذف المصروف</button>}
      </div>
    </Modal>
  );
}

const STAFF_KIND_AR: Record<string, string> = { salary: "راتب", withdrawal: "سحب", tip: "إكرامية", bonus: "مكافأة", incentive: "حافز إنتاج", deduction: "خصم", advance: "سلفة", other: "مستحق آخر" };
export function staffSummary(state: Any, staffId: number, month?: string) {
  const txs = state.staffTx.filter((t: Any) => t.staffId === staffId && (!month || (t.date || "").startsWith(month)));
  const sum = (k: string) => txs.filter((t: Any) => t.kind === k).reduce((a: number, t: Any) => a + t.amount, 0);
  const member = state.staff.find((s: Any) => s.id === staffId);
  const salary = member?.salary || 0;
  const withdrawals = sum("withdrawal") + sum("advance");
  const extras = sum("tip") + sum("bonus") + sum("incentive") + sum("other");
  const deductions = sum("deduction");
  const paidSalary = sum("salary");
  return { salary, withdrawals, extras, deductions, paidSalary,
    remaining: salary + extras - deductions - withdrawals - paidSalary, txs };
}

/* قسم العمال: مرجع الخياط — كل موديلات المتاجر المسجلة بصورتها وبياناتها
   الكاملة، بحث برقم/اسم الموديل، وعرض كبير واضح عند الفتح. للقراءة فقط. */
export function WorkersSection({ c }: Any) {
  const { state } = c;
  const [q, setQ] = useState("");
  const [storeFilter, setStoreFilter] = useState<string>("all");
  const [open, setOpen] = useState<Any>(null);
  const [workerCode, setWorkerCode] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const isAdmin = !!(c.user?.id && c.can && c.can("manage_stores"));
  const hasWorkerCode = !!state.settings?.hasWorkerCode;
  const storeName = (id: Any) => state.stores.find((s: Any) => s.id === id)?.name || "";
  const norm = (v: Any) => String(v || "").toLowerCase();
  const query = norm(q).trim();
  const models = (state.models || []).filter((m: Any) =>
    (storeFilter === "all" || String(m.storeId) === storeFilter) &&
    (!query || [m.name, m.sku, m.fabric, m.cloosh, m.description, m.notes, storeName(m.storeId)]
      .some((v) => norm(v).includes(query))));
  const specRows = (m: Any): [string, string][] => ([
    ["المتجر / المصممة", storeName(m.storeId)],
    ["رقم الموديل", m.sku],
    ["وصف الموديل", m.description],
    ["نوع القماش", m.fabric],
    ["اللون", m.color],
    ["القصّة", m.cut],
    ["الكم", m.sleeve],
    ["الكلوش", m.cloosh],
    ["الإضافات", m.additions],
    ["كمية القماش", m.fabricQty > 0 ? `${fmtN(m.fabricQty)} متر` : ""],
    ["ملاحظات الخياطة", m.notes],
  ] as [string, string][]).filter(([, v]) => String(v || "").trim());
  return (
    <div>
      <SectionHead title="قسم العمال" sub="مرجع الخياط: كل موديلات المتاجر المسجلة بصورتها وبياناتها — ابحث برقم الموديل أو اسمه وافتحه لتراه كاملاً" />
      {isAdmin && (
        <section className="card3d p-4 sm:p-5 mb-4" aria-label="رمز دخول العمال">
          <h3 className="font-bold flex items-center gap-2"><KeyRound size={18} /> رمز دخول العمال
            <span className={`badge ${hasWorkerCode ? "b-ok" : "b-warn"}`}>{hasWorkerCode ? "مفعّل" : "غير معيّن بعد"}</span></h3>
          <p className="text-sm text-[#68766D] mt-1">رمز خاص تعطيه للخياط: يدخله في خانة كلمة المرور عند فتح التطبيق فيدخل مباشرة على قسم الموديلات للقراءة فقط، دون أي صلاحية تعديل أو رؤية أسعار.</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <input aria-label="رمز العمال الجديد" dir="ltr" className="!w-auto flex-1 min-w-[180px] text-left"
              placeholder={hasWorkerCode ? "رمز جديد لاستبداله" : "مثال: kh2026"} value={workerCode}
              onChange={(e) => setWorkerCode(e.target.value)} />
            <button type="button" className="btn btn-gold" disabled={codeBusy || workerCode.trim().length < 4} onClick={async () => {
              setCodeBusy(true);
              try {
                await api.setWorkerCode({ actorId: c.user.id, code: workerCode.trim() });
                setWorkerCode(""); await c.refresh();
                c.toast("تم تعيين رمز العمال — أعطه للخياط ليدخل به على قسم الموديلات");
              } catch (e) { c.toast(errMsg(e)); }
              setCodeBusy(false);
            }}>{codeBusy ? "جارٍ الحفظ…" : "حفظ الرمز"}</button>
            {hasWorkerCode && (
              <button type="button" className="btn btn-danger" disabled={codeBusy} onClick={async () => {
                setCodeBusy(true);
                try { await api.setWorkerCode({ actorId: c.user.id, code: "" }); await c.refresh(); c.toast("أُلغي رمز العمال وأُغلقت جلساتهم"); }
                catch (e) { c.toast(errMsg(e)); }
                setCodeBusy(false);
              }}>إلغاء الرمز</button>
            )}
          </div>
        </section>
      )}
      <div className="flex flex-wrap gap-2 pb-3">
        <button type="button" className={`chip shrink-0 ${storeFilter === "all" ? "on" : ""}`} onClick={() => setStoreFilter("all")}>
          كل المتاجر <span className="badge b-gold">{(state.models || []).length}</span>
        </button>
        {state.stores.map((s: Any) => (
          <button key={s.id} type="button" className={`chip shrink-0 ${storeFilter === String(s.id) ? "on" : ""}`}
            onClick={() => setStoreFilter(String(s.id))}>{s.name}</button>
        ))}
      </div>
      <SearchBox value={q} onChange={setQ} placeholder="ابحث برقم الموديل أو اسمه أو القماش…" />
      {models.length === 0
        ? <div className="mt-4"><Empty icon={<Scissors size={28} />}
            title={(state.models || []).length === 0 ? "لا موديلات مسجلة بعد" : "لا موديل يطابق بحثك"}
            hint={(state.models || []).length === 0
              ? "الموديلات التي تسجلها لكل متجر في قسم المصممات والمتاجر تظهر هنا تلقائياً بصورتها وبياناتها مرجعاً للخياط."
              : "جرّب رقم الموديل كما هو مكتوب على الفاتورة، أو امسح البحث لعرض الكل."} /></div>
        : <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 mt-4 stagger">
            {models.map((m: Any) => (
              <article key={m.id} className="model-card">
                <button type="button" aria-label={`فتح موديل ${m.name} ببياناته الكاملة`}
                  className="block w-full !min-h-0 cursor-pointer text-right" onClick={() => setOpen(m)}>
                  <span className="relative block">
                    {m.imageUrl
                      ? <img src={m.imageUrl} alt={`صورة موديل ${m.name}`} className="model-img w-full aspect-[3/4] object-cover" loading="lazy" />
                      : <span className="w-full aspect-[3/4] grid place-items-center bg-[#EFF3F0] text-[#0B5C46]"><Scissors size={40} /></span>}
                    {(m.extraImageUrls?.length || 0) > 0 && (
                      <span className="absolute bottom-2 right-2 badge b-ink shadow-lg"><Images size={13} /> <span className="num">{m.extraImageUrls.length + 1}</span> صور</span>
                    )}
                  </span>
                  <span className="block p-3.5">
                    <span className="flex items-start justify-between gap-2">
                      <b className="text-base leading-snug">{m.name}</b>
                      {m.sku ? <span className="badge b-ink num shrink-0">{m.sku}</span> : null}
                    </span>
                    <span className="block text-sm text-[#68766D] mt-1">{storeName(m.storeId)}</span>
                    {(m.fabric || m.cloosh) && (
                      <span className="flex flex-wrap gap-1.5 mt-2">
                        {m.fabric ? <span className="badge b-gold">{m.fabric}</span> : null}
                        {m.cloosh ? <span className="badge b-dim">كلوش {m.cloosh}</span> : null}
                      </span>
                    )}
                  </span>
                </button>
              </article>
            ))}
          </div>}
      {open && (
        <Modal title={`${open.name}${open.sku ? ` · ${open.sku}` : ""}`} onClose={() => setOpen(null)} wide>
          {open.imageUrl
            ? <a href={open.imageUrl} target="_blank" rel="noreferrer" aria-label="فتح صورة الموديل بحجمها الكامل" className="block">
                <img src={open.imageUrl} alt={`صورة موديل ${open.name} كاملة`}
                  className="w-full max-h-[62vh] object-contain rounded-2xl bg-[#EFF3F0]" />
              </a>
            : <div className="w-full h-44 grid place-items-center rounded-2xl bg-[#EFF3F0] text-[#0B5C46]"><Scissors size={44} /></div>}
          <p className="text-xs text-[#68766D] mt-2 text-center">اضغط الصورة لفتحها بحجمها الكامل</p>
          {(open.extraImageUrls?.length || 0) > 0 && (
            <div className="mt-3">
              <h4 className="font-bold flex items-center gap-2 mb-2"><Images size={17} className="text-[#0B5C46]" /> كل صور الموديل ({open.extraImageUrls.length + 1})</h4>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {open.extraImageUrls.map((u: string, i: number) => (
                  <a key={i} href={u} target="_blank" rel="noreferrer" aria-label={`فتح صورة ${i + 2} لموديل ${open.name} بحجمها الكامل`} className="block">
                    <img src={u} alt={`صورة إضافية ${i + 2} لموديل ${open.name}`} className="w-full h-28 sm:h-36 object-cover rounded-xl border border-[#DCE4DE]" loading="lazy" />
                  </a>
                ))}
              </div>
            </div>
          )}
          <dl className="mt-4 divide-y divide-[#E4ECE6]">
            {specRows(open).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[110px_1fr] sm:grid-cols-[160px_1fr] gap-3 py-2.5">
                <dt className="font-bold text-[#43564B] text-sm">{k}</dt>
                <dd className={`text-base whitespace-pre-wrap ${(k === "وصف الموديل" || k === "ملاحظات الخياطة") ? "kh-copyable" : ""}`}>{v}</dd>
              </div>
            ))}
          </dl>
          {specRows(open).length === 0 && (
            <p className="text-sm text-[#68766D] mt-3">لا بيانات إضافية مسجلة لهذا الموديل بعد — تُضاف من تعديل الموديل في قسم المصممات والمتاجر.</p>
          )}
        </Modal>
      )}
    </div>
  );
}

export function Staff({ c }: Any) {
  const { state } = c;
  const [form, setForm] = useState<Any>(null);
  const [txFor, setTxFor] = useState<Any>(null);
  const [detail, setDetail] = useState<Any>(null);
  const month = todayStr().slice(0, 7);
  const canMoney = c.can("view_salaries");
  return (
    <div>
      <SectionHead title="الموظفون والعمال" sub="KH STAFF MANAGEMENT — رواتب وسحبيات وإكراميات بحساب تلقائي"
        action={c.can("manage_staff") ? <button type="button" className="btn btn-ink" onClick={() => setForm({})}><Plus size={18} /> موظف</button> : undefined} />
      {state.staff.length === 0
        ? <Empty icon={<Users size={28} />} title="لا موظفين بعد" hint="أضف فريق المشغل برواتبهم لتسجّل السحبيات والإكراميات والمتبقي تلقائياً."
            action={c.can("manage_staff") ? <button type="button" className="btn btn-gold" onClick={() => setForm({})}>إضافة موظف</button> : undefined} />
        : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {state.staff.map((s: Any) => {
              const sum = staffSummary(state, s.id, month);
              return (
                <article key={s.id} className="card3d p-4">
                  <div className="flex items-center gap-3">
                    <span className="w-12 h-12 rounded-2xl grid place-items-center bg-[#0E1F18] text-[#BFD9CC] font-bold text-lg">{s.name.slice(0, 1)}</span>
                    <div><h3 className="font-bold">{s.name}</h3>
                      <p className="text-sm text-[#68766D]">{s.job || "—"}{s.code ? ` · رقم ${s.code}` : ""}{s.status !== "active" ? " · موقوف" : ""}</p></div>
                  </div>
                  {canMoney ? (
                    <dl className="grid grid-cols-2 gap-2 mt-3 text-sm">
                      <div className="bg-[#FFFFFF] rounded-xl p-2.5">الراتب الشهري<div className="font-bold num">{fmt(sum.salary, state.settings.currency)}</div></div>
                      <div className="bg-[#FFFFFF] rounded-xl p-2.5">سحبيات الشهر<div className="font-bold num">{fmt(sum.withdrawals, state.settings.currency)}</div></div>
                      <div className="bg-[#FFFFFF] rounded-xl p-2.5">إكراميات ومكافآت<div className="font-bold num">{fmt(sum.extras, state.settings.currency)}</div></div>
                      <div className="bg-[#0E1F18] text-[#EFF3F0] rounded-xl p-2.5">المتبقي<div className="font-bold num">{fmt(sum.remaining, state.settings.currency)}</div></div>
                    </dl>
                  ) : <p className="text-sm text-[#68766D] mt-3">بيانات الرواتب محجوبة حسب صلاحياتك.</p>}
                  <div className="flex gap-2 mt-3">
                    {canMoney && <button type="button" className="btn btn-gold flex-1 !min-h-[42px]" onClick={() => setTxFor(s)}>سحب / راتب / إكرامية</button>}
                    <button type="button" className="btn btn-ghost !min-h-[42px]" onClick={() => setDetail(s)}>السجل</button>
                    {c.can("manage_staff") && <button type="button" aria-label={`تعديل ${s.name}`} className="btn btn-ghost !min-h-[42px] !px-3" onClick={() => setForm(s)}><Pencil size={15} /></button>}
                  </div>
                </article>
              );
            })}
          </div>}
      {form && <StaffForm c={c} initial={form} onClose={() => setForm(null)} />}
      {txFor && <StaffTxForm c={c} member={txFor} onClose={() => setTxFor(null)} />}
      {detail && (
        <Modal title={`سجل ${detail.name}`} onClose={() => setDetail(null)} wide>
          <p className="text-sm text-[#68766D]">{detail.job} · {detail.phone && <span className="num">{detail.phone}</span>} · بدأ {dateAr(detail.startDate)}</p>
          {canMoney && (() => { const sum = staffSummary(state, detail.id); return (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-center text-sm">
              {[["الراتب", sum.salary], ["إجمالي السحبيات", sum.withdrawals], ["إكراميات ومكافآت", sum.extras], ["خصومات", sum.deductions]].map(([l, v]: Any) => (
                <div key={l} className="bg-[#FFFFFF] rounded-xl p-3">{l}<div className="font-bold num">{fmt(v, state.settings.currency)}</div></div>
              ))}
            </div>); })()}
          <ul className="divide-y divide-[#E4ECE6] mt-3">
            {state.staffTx.filter((t: Any) => t.staffId === detail.id).map((t: Any) => (
              <li key={t.id} className="flex items-center justify-between py-2.5 text-sm">
                <span><b>{STAFF_KIND_AR[t.kind] || t.kind}</b> · {dateAr(t.date)} · {t.method === "cash" ? "نقداً" : "شبكة"}
                  {t.notes && <span className="block text-xs text-[#68766D]">{t.notes}</span>}</span>
                <span className="flex items-center gap-2"><span className="num font-bold">{fmt(t.amount, state.settings.currency)}</span>
                  {canMoney && <button type="button" aria-label="حذف العملية" className="text-[#B3402E] w-9 h-9 grid place-items-center"
                    onClick={async () => { try { await api.deleteStaffTx({ actorId: c.user.id, id: t.id }); await c.refresh(); c.toast("تم حذف العملية"); } catch (e) { c.toast(errMsg(e)); } }}>
                    <Trash2 size={16} /></button>}</span>
              </li>
            ))}
          </ul>
          {state.staffTx.filter((t: Any) => t.staffId === detail.id).length === 0 && <p className="text-sm text-[#68766D] mt-2">لا عمليات مسجلة بعد.</p>}
        </Modal>
      )}
    </div>
  );
}

function StaffForm({ c, initial, onClose }: Any) {
  const [f, setF] = useState<Any>({ name: "", code: "", phone: "", job: "", startDate: todayStr(), salary: 0, status: "active", notes: "", ...initial });
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  return (
    <Modal title={initial.id ? "تعديل موظف" : "إضافة موظف"} onClose={onClose}>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="اسم الموظف *"><input {...FIELDS.saveStaff.name} aria-label="اسم الموظف" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="رقم الموظف"><input aria-label="رقم الموظف" value={f.code} onChange={(e) => set("code", e.target.value)} /></Field>
        <Field label="رقم الجوال"><input aria-label="رقم الجوال" inputMode="tel" dir="ltr" className="text-left" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label="الوظيفة"><input aria-label="الوظيفة" placeholder="خياط / قصّاص / كاشير…" value={f.job} onChange={(e) => set("job", e.target.value)} /></Field>
        <Field label="تاريخ بداية العمل"><input aria-label="بداية العمل" type="date" value={f.startDate} onChange={(e) => set("startDate", e.target.value)} /></Field>
        <Field label="الراتب الأساسي الشهري"><input aria-label="الراتب الأساسي" type="text" inputMode="decimal" min="0" step="any" value={f.salary || ""} onChange={(e) => set("salary", Number(e.target.value))} /></Field>
        <Field label="الحالة الوظيفية"><select aria-label="الحالة" value={f.status} onChange={(e) => set("status", e.target.value)}>
          <option value="active">على رأس العمل</option><option value="inactive">موقوف / منتهي</option></select></Field>
      </div>
      <div className="mt-3"><Field label="ملاحظات"><textarea aria-label="ملاحظات" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field></div>
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-3" disabled={busy} onClick={async () => {
        const r = await run(async () => { await api.saveStaff({ actorId: c.user.id, id: initial.id, ...f }); await c.refresh(); }, "تم حفظ ملف الموظف");
        if (r !== null) onClose();
      }}>حفظ الموظف</button>
    </Modal>
  );
}

function StaffTxForm({ c, member, onClose }: Any) {
  const [kind, setKind] = useState("withdrawal");
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState("cash");
  const [date, setDate] = useState(todayStr());
  const [notes, setNotes] = useState("");
  const { busy, error, run } = useBusy(c.toast);
  const sum = staffSummary(c.state, member.id, todayStr().slice(0, 7));
  return (
    <Modal title={`عملية مالية — ${member.name}`} onClose={onClose}>
      <p className="text-sm bg-[#FFFFFF] rounded-xl p-3">راتب الشهر {fmt(sum.salary, c.state.settings.currency)} · سحبيات {fmt(sum.withdrawals, c.state.settings.currency)} ·
        المتبقي الحالي <b className="num">{fmt(sum.remaining, c.state.settings.currency)}</b></p>
      <div className="flex flex-wrap gap-2 mt-3">
        {Object.entries(STAFF_KIND_AR).map(([v, l]) => (
          <button key={v} type="button" className={`chip ${kind === v ? "on" : ""}`} onClick={() => setKind(v)}>{l}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 mt-4">
        <Field label="المبلغ *"><input {...FIELDS.staffTransaction.amount} aria-label="المبلغ" type="text" inputMode="decimal" step="any" value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
        <Field label="طريقة الدفع"><select aria-label="طريقة الدفع" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="cash">نقداً</option><option value="card">شبكة / تحويل</option></select></Field>
        <Field label="التاريخ"><input aria-label="التاريخ" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="ملاحظة"><input aria-label="ملاحظة" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-3" disabled={busy} onClick={async () => {
        const r = await run(async () => {
          await api.staffTransaction({ actorId: c.user.id, staffId: member.id, kind, amount, method, date, notes });
          await c.refresh();
        }, `تم تسجيل ${STAFF_KIND_AR[kind]} لـ${member.name}`);
        if (r !== null) onClose();
      }}>تأكيد العملية</button>
    </Modal>
  );
}

export function Suppliers({ c }: Any) {
  const { state } = c;
  const [form, setForm] = useState<Any>(null);
  const [purchaseFor, setPurchaseFor] = useState<Any>(null);
  const [payFor, setPayFor] = useState<Any>(null);
  const [detail, setDetail] = useState<Any>(null);
  return (
    <div>
      <SectionHead title="الموردون والتجار" sub="SUPPLIERS MANAGEMENT — مشتريات وديون ودفعات لكل تاجر"
        action={c.can("manage_suppliers") ? <button type="button" className="btn btn-ink" onClick={() => setForm({})}><Plus size={18} /> مورد</button> : undefined} />
      {state.suppliers.length === 0
        ? <Empty icon={<Truck size={28} />} title="لا موردين بعد" hint="أضف تجار الأقمشة لتسجّل مشترياتك وديونك ودفعاتك، ويتحدث مخزون القماش تلقائياً."
            action={c.can("manage_suppliers") ? <button type="button" className="btn btn-gold" onClick={() => setForm({})}>إضافة مورد</button> : undefined} />
        : <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {state.suppliers.map((s: Any) => {
              const ps = state.purchases.filter((p: Any) => p.supplierId === s.id);
              const total = ps.reduce((a: number, p: Any) => a + p.total, 0);
              const paid = ps.reduce((a: number, p: Any) => a + p.paid, 0);
              const due = ps.reduce((a: number, p: Any) => a + p.remaining, 0);
              return (
                <article key={s.id} className="card3d p-4">
                  <div className="flex justify-between gap-2">
                    <div><h3 className="font-bold">{s.name}</h3>
                      <p className="text-sm text-[#68766D]">{s.company || s.goods || ""}{s.phone ? <> · <span className="num">{s.phone}</span></> : null}</p></div>
                    {due > 0 ? <span className="badge b-warn">مستحق {fmt(due, state.settings.currency)}</span> : <span className="badge b-ok">مسدد</span>}
                  </div>
                  <dl className="grid grid-cols-3 gap-2 mt-3 text-center text-sm">
                    <div className="bg-[#FFFFFF] rounded-xl p-2.5">المشتريات<div className="font-bold num">{fmt(total, state.settings.currency)}</div></div>
                    <div className="bg-[#FFFFFF] rounded-xl p-2.5">المدفوع<div className="font-bold num">{fmt(paid, state.settings.currency)}</div></div>
                    <div className="bg-[#FFFFFF] rounded-xl p-2.5">المتبقي<div className="font-bold num">{fmt(due, state.settings.currency)}</div></div>
                  </dl>
                  <div className="flex gap-2 mt-3">
                    {c.can("manage_suppliers") && <button type="button" className="btn btn-gold flex-1 !min-h-[42px]" onClick={() => setPurchaseFor(s)}>شراء قماش</button>}
                    {due > 0 && c.can("manage_suppliers") && <button type="button" className="btn btn-ink !min-h-[42px]" onClick={() => setPayFor(s)}>دفعة</button>}
                    <button type="button" className="btn btn-ghost !min-h-[42px]" onClick={() => setDetail(s)}>الحساب</button>
                    {c.can("manage_suppliers") && <button type="button" aria-label={`تعديل ${s.name}`} className="btn btn-ghost !min-h-[42px] !px-3" onClick={() => setForm(s)}><Pencil size={15} /></button>}
                  </div>
                </article>
              );
            })}
          </div>}
      {form && <SupplierForm c={c} initial={form} onClose={() => setForm(null)} />}
      {purchaseFor && <PurchaseForm c={c} supplier={purchaseFor} onClose={() => setPurchaseFor(null)} />}
      {payFor && <SupplierPayForm c={c} supplier={payFor} onClose={() => setPayFor(null)} />}
      {detail && (
        <Modal title={`حساب ${detail.name}`} onClose={() => setDetail(null)} wide>
          <h4 className="font-bold mb-2">فواتير الشراء</h4>
          {state.purchases.filter((p: Any) => p.supplierId === detail.id).length === 0
            ? <p className="text-sm text-[#68766D]">لا مشتريات بعد.</p>
            : <ul className="space-y-2">{state.purchases.filter((p: Any) => p.supplierId === detail.id).map((p: Any) => (
                <li key={p.id} className="bg-white border border-[#DCE4DE] rounded-xl p-3 text-sm">
                  <div className="flex justify-between"><b>{p.fabric || "قماش"}</b><span className="num font-bold">{fmt(p.total, state.settings.currency)}</span></div>
                  <p className="text-[#68766D]">{dateAr(p.date)} · {fmtN(p.qty)} متر × {fmt(p.pricePerMeter, state.settings.currency)}
                    {p.invoiceNo ? ` · فاتورة ${p.invoiceNo}` : ""} · مدفوع {fmt(p.paid, state.settings.currency)} · متبقي {fmt(p.remaining, state.settings.currency)}</p>
                  {p.imageUrl && <img src={p.imageUrl} alt="فاتورة المورد" className="w-full h-40 object-cover rounded-xl mt-2" />}
                </li>))}</ul>}
          <h4 className="font-bold mt-4 mb-2">الدفعات السابقة</h4>
          {state.supplierPayments.filter((p: Any) => p.supplierId === detail.id).length === 0
            ? <p className="text-sm text-[#68766D]">لا دفعات إضافية مسجلة.</p>
            : <ul className="divide-y divide-[#E4ECE6] text-sm">{state.supplierPayments.filter((p: Any) => p.supplierId === detail.id).map((p: Any) => (
                <li key={p.id} className="flex justify-between py-2"><span>{timeAr(p.createdAt)} · {p.method === "cash" ? "نقداً" : "شبكة"}</span>
                <span className="num font-bold">{fmt(p.amount, state.settings.currency)}</span></li>))}</ul>}
        </Modal>
      )}
    </div>
  );
}

function SupplierForm({ c, initial, onClose }: Any) {
  const [f, setF] = useState<Any>({ name: "", phone: "", company: "", goods: "", notes: "", ...initial });
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  return (
    <Modal title={initial.id ? "تعديل مورد" : "إضافة مورد / تاجر"} onClose={onClose}>
      <div className="space-y-3">
        <Field label="اسم التاجر *"><input {...FIELDS.saveSupplier.name} aria-label="اسم التاجر" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="رقم الجوال"><input aria-label="رقم الجوال" inputMode="tel" dir="ltr" className="text-left" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label="اسم المؤسسة"><input aria-label="اسم المؤسسة" value={f.company} onChange={(e) => set("company", e.target.value)} /></Field>
        </div>
        <Field label="نوع البضاعة"><input aria-label="نوع البضاعة" placeholder="أقمشة كريب وندا…" value={f.goods} onChange={(e) => set("goods", e.target.value)} /></Field>
        <Field label="ملاحظات"><textarea aria-label="ملاحظات" rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
        <Err error={error} />
        <button type="button" className="btn btn-ink w-full" disabled={busy} onClick={async () => {
          const r = await run(async () => { await api.saveSupplier({ actorId: c.user.id, id: initial.id, ...f }); await c.refresh(); }, "تم حفظ المورد");
          if (r !== null) onClose();
        }}>حفظ المورد</button>
      </div>
    </Modal>
  );
}

function PurchaseForm({ c, supplier, onClose }: Any) {
  const [f, setF] = useState<Any>({ fabric: "", qty: 0, pricePerMeter: 0, paid: 0, method: "cash", invoiceNo: "", date: todayStr(), imageBlob: "", imageUrl: null, inventoryItemId: 0 });
  const [uploading, setUploading] = useState(false);
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  const total = (Number(f.qty) || 0) * (Number(f.pricePerMeter) || 0);
  return (
    <Modal title={`مشتريات من ${supplier.name}`} onClose={onClose} wide>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="نوع القماش"><input aria-label="نوع القماش" value={f.fabric} onChange={(e) => set("fabric", e.target.value)} /></Field>
        <Field label="رقم فاتورة المورد"><input aria-label="رقم فاتورة المورد" value={f.invoiceNo} onChange={(e) => set("invoiceNo", e.target.value)} /></Field>
        <Field label="الكمية بالمتر"><input aria-label="الكمية" type="text" inputMode="decimal" min="0" step="any" value={f.qty || ""} onChange={(e) => set("qty", Number(e.target.value))} /></Field>
        <Field label="سعر المتر"><input aria-label="سعر المتر" type="text" inputMode="decimal" min="0" step="any" value={f.pricePerMeter || ""} onChange={(e) => set("pricePerMeter", Number(e.target.value))} /></Field>
        <Field label="المبلغ المدفوع الآن"><input aria-label="المدفوع" type="text" inputMode="decimal" min="0" step="any" value={f.paid || ""} onChange={(e) => set("paid", Number(e.target.value))} /></Field>
        <Field label="طريقة الدفع"><select aria-label="طريقة الدفع" value={f.method} onChange={(e) => set("method", e.target.value)}>
          <option value="cash">نقداً</option><option value="card">شبكة / تحويل</option></select></Field>
        <Field label="تاريخ الشراء"><input aria-label="تاريخ الشراء" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
        <Field label="إضافة الكمية إلى مخزون">
          <select aria-label="صنف المخزون" value={f.inventoryItemId} onChange={(e) => set("inventoryItemId", Number(e.target.value))}>
            <option value={0}>بدون تحديث مخزون</option>
            {c.state.inventory.map((i: Any) => <option key={i.id} value={i.id}>{i.name} — {i.ownerType === "store" ? c.state.stores.find((s: Any) => s.id === i.storeId)?.name : "المشغل"}</option>)}
          </select></Field>
      </div>
      <div className="mt-3"><ImagePicker label="صورة فاتورة المورد" url={f.imageUrl} busy={uploading} onPick={async (file) => {
        setUploading(true);
        try { const up = await fileToUpload(api, c.user.id, file); setF((x: Any) => ({ ...x, imageBlob: up.key, imageUrl: up.url })); }
        catch (e) { c.toast(errMsg(e)); } setUploading(false);
      }} /></div>
      <p className="mt-3 bg-[#FFFFFF] rounded-xl p-3 text-[15px]">إجمالي الفاتورة <b className="num">{fmt(total, c.state.settings.currency)}</b> ·
        المتبقي على الحساب <b className="num">{fmt(Math.max(0, total - (Number(f.paid) || 0)), c.state.settings.currency)}</b></p>
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-3" disabled={busy} onClick={async () => {
        const r = await run(async () => {
          await api.savePurchase({ actorId: c.user.id, supplierId: supplier.id, ...f, total, inventoryItemId: f.inventoryItemId || undefined });
          await c.refresh();
        }, "تم تسجيل المشتريات وتحديث حساب المورد والمخزون");
        if (r !== null) onClose();
      }}>تسجيل المشتريات</button>
    </Modal>
  );
}

function SupplierPayForm({ c, supplier, onClose }: Any) {
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState("cash");
  const { busy, error, run } = useBusy(c.toast);
  const due = c.state.purchases.filter((p: Any) => p.supplierId === supplier.id).reduce((a: number, p: Any) => a + p.remaining, 0);
  return (
    <Modal title={`دفعة لمورد — ${supplier.name}`} onClose={onClose}>
      <p className="bg-[#FFFFFF] rounded-xl p-3 text-[15px]">إجمالي المستحقات: <b className="num">{fmt(due, c.state.settings.currency)}</b> — تُوزّع الدفعة على أقدم الفواتير الآجلة.</p>
      <div className="grid grid-cols-2 gap-3 mt-3">
        <Field label="مبلغ الدفعة *"><input {...FIELDS.supplierPayment.amount} aria-label="مبلغ الدفعة" type="text" inputMode="decimal" step="any" value={amount || ""} onChange={(e) => setAmount(Number(e.target.value))} /></Field>
        <Field label="طريقة الدفع"><select aria-label="طريقة الدفع" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="cash">نقداً</option><option value="card">شبكة / تحويل</option></select></Field>
      </div>
      <button type="button" className="chip mt-3" onClick={() => setAmount(due)}>سداد كامل المستحقات</button>
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-3" disabled={busy} onClick={async () => {
        const r = await run(async () => { await api.supplierPayment({ actorId: c.user.id, supplierId: supplier.id, amount, method }); await c.refresh(); }, "تم تسجيل دفعة المورد");
        if (r !== null) onClose();
      }}>تأكيد الدفعة</button>
    </Modal>
  );
}

export function periodSummary(state: Any, from: string, to: string) {
  const inRange = (d: string) => d >= from && d <= to;
  const invs = state.invoices.filter((i: Any) => !i.cancelled && inRange(i.createdAt.slice(0, 10)));
  const pays = state.payments.filter((p: Any) => inRange(p.createdAt.slice(0, 10)));
  const expenses = state.expenses.filter((e: Any) => inRange(e.date || ""));
  const staffTxs = state.staffTx.filter((t: Any) => inRange(t.date || ""));
  const purchases = state.purchases.filter((p: Any) => inRange(p.date || ""));
  const sales = invs.reduce((a: number, i: Any) => a + i.total, 0);
  const cashIn = pays.reduce((a: number, p: Any) => a + p.cash, 0);
  const cardIn = pays.reduce((a: number, p: Any) => a + p.card, 0);
  // Collections on invoices created before the period = debt collection, not new sales.
  const oldInvoiceIds = new Set(state.invoices.filter((i: Any) => i.createdAt.slice(0, 10) < from).map((i: Any) => i.id));
  const debtCollected = pays.filter((p: Any) => oldInvoiceIds.has(p.invoiceId)).reduce((a: number, p: Any) => a + p.cash + p.card, 0);
  const expensesTotal = expenses.reduce((a: number, e: Any) => a + e.amount, 0);
  const staffPaid = staffTxs.reduce((a: number, t: Any) => a + (t.kind === "deduction" ? 0 : t.amount), 0);
  const purchasesPaid = purchases.reduce((a: number, p: Any) => a + p.paid, 0)
    + state.supplierPayments.filter((p: Any) => inRange(p.createdAt.slice(0, 10))).reduce((a: number, p: Any) => a + p.amount, 0);
  const materialCost = state.movements.filter((m: Any) => m.kind === "consumption" && inRange(m.createdAt.slice(0, 10)))
    .reduce((a: number, m: Any) => {
      const item = state.inventory.find((i: Any) => i.id === m.itemId);
      return a + m.qty * (item?.purchasePrice || 0);
    }, 0);
  return {
    from, to, invoicesCount: invs.length, sales, cashIn, cardIn, collected: cashIn + cardIn, debtCollected,
    uncollected: state.invoices.filter((i: Any) => !i.cancelled).reduce((a: number, i: Any) => a + i.remaining, 0),
    expensesTotal, expensesCash: expenses.filter((e: Any) => e.method === "cash").reduce((a: number, e: Any) => a + e.amount, 0),
    expensesCard: expenses.filter((e: Any) => e.method !== "cash").reduce((a: number, e: Any) => a + e.amount, 0),
    staffPaid, purchasesPaid, materialCost,
    netCashFlow: cashIn + cardIn - expensesTotal - staffPaid - purchasesPaid,
    grossProfit: sales - materialCost,
    netProfit: sales - materialCost - expensesTotal - staffPaid,
    byType: ["tailoring", "alteration", "store"].map((t) => ({ type: t,
      count: invs.filter((i: Any) => i.type === t).length,
      sum: invs.filter((i: Any) => i.type === t).reduce((a: number, i: Any) => a + i.total, 0) })),
  };
}

export function Closing({ c }: Any) {
  const { state } = c;
  const [periodType, setPeriodType] = useState("day");
  const [anchor, setAnchor] = useState(todayStr());
  const { busy, error, run } = useBusy(c.toast);
  const [reopenFor, setReopenFor] = useState<Any>(null);
  const [reason, setReason] = useState("");
  const range = useMemo(() => {
    const d = new Date(`${anchor}T12:00:00`);
    const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    if (periodType === "day") return { from: anchor, to: anchor, key: anchor };
    if (periodType === "week") {
      const start = new Date(d); start.setDate(d.getDate() - ((d.getDay() + 1) % 7));
      const end = new Date(start); end.setDate(start.getDate() + 6);
      return { from: iso(start), to: iso(end), key: `${iso(start)}_${iso(end)}` };
    }
    const start = new Date(d.getFullYear(), d.getMonth(), 1);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return { from: iso(start), to: iso(end), key: anchor.slice(0, 7) };
  }, [periodType, anchor]);
  const s = periodSummary(state, range.from, range.to);
  const cur = state.settings.currency;
  const closed = state.closings.find((x: Any) => x.periodType === periodType && x.periodKey === range.key && x.status === "closed");
  const rows: [string, number, boolean?][] = [
    ["إجمالي مبيعات الفترة", s.sales, true], ["عدد الفواتير", s.invoicesCount],
    ["تحصيل نقدي", s.cashIn], ["تحصيل شبكة", s.cardIn],
    ["منه تحصيل ديون سابقة (ليس مبيعة جديدة)", s.debtCollected],
    ["مبالغ غير محصلة لدى العملاء (إجمالي)", s.uncollected],
    ["المصروفات النقدية", -s.expensesCash], ["المصروفات البنكية", -s.expensesCard],
    ["رواتب وسحبيات وإكراميات مدفوعة", -s.staffPaid], ["مشتريات قماش ودفعات موردين", -s.purchasesPaid],
    ["تكلفة المواد المستهلكة", -s.materialCost],
    ["مجمل الربح التقديري", s.grossProfit, true], ["صافي نتيجة التشغيل التقديرية", s.netProfit, true],
    ["صافي التدفق النقدي", s.netCashFlow, true],
  ];
  return (
    <div>
      <SectionHead title="الإقفال المالي" sub="يومي وأسبوعي وشهري — المبيعات منفصلة عن التحصيلات دائماً" />
      <div className="flex flex-wrap gap-2 items-center mb-4">
        {[["day", "إقفال يومي"], ["week", "إقفال أسبوعي"], ["month", "إقفال شهري"]].map(([v, l]) => (
          <button key={v} type="button" className={`chip ${periodType === v ? "on" : ""}`} onClick={() => setPeriodType(v || "day")}>{l}</button>
        ))}
        <input aria-label="تاريخ الفترة" type="date" className="!w-auto" value={anchor} onChange={(e) => setAnchor(e.target.value)} />
        <span className="text-sm text-[#68766D]">{dateAr(range.from)} — {dateAr(range.to)}</span>
        {closed && <span className="badge b-ink">مقفلة بواسطة {closed.actor}</span>}
      </div>
      <section className="card3d p-5">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg flex items-center gap-2"><LockKeyhole size={19} className="text-[#0B5C46]" /> ملخص الفترة</h3>
          <Logo size={36} />
        </div>
        <dl className="mt-4 divide-y divide-[#E4ECE6]">
          {rows.map(([label, value, bold]) => (
            <div key={label} className={`flex justify-between py-2.5 ${bold ? "font-bold text-[17px]" : ""}`}>
              <dt className={bold ? "" : "text-[#4A5A51]"}>{label}</dt>
              <dd className="num">{label === "عدد الفواتير" ? fmtN(value) : fmt(value, cur)}</dd>
            </div>
          ))}
        </dl>
        <div className="grid grid-cols-3 gap-2 mt-4 text-center">
          {s.byType.map((b: Any) => (
            <div key={b.type} className="bg-[#FFFFFF] rounded-xl p-3"><span className="block text-xs text-[#68766D] font-bold">{TYPE_AR[b.type]}</span>
              <b className="num">{b.count}</b><span className="block text-sm num">{fmt(b.sum, cur)}</span></div>
          ))}
        </div>
        <Err error={error} />
        <div className="flex flex-wrap gap-2 mt-4">
          {!closed && c.can("close_day") && (
            <button type="button" className="btn btn-ink flex-1" disabled={busy} onClick={() =>
              run(async () => { await api.saveClosing({ actorId: c.user.id, periodType, periodKey: range.key, summary: s }); await c.refresh(); },
                "تم اعتماد الإقفال وحفظ ملخصه")}>
              <LockKeyhole size={18} /> اعتماد إقفال الفترة
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => exportCsv(`إقفال-${range.key}.csv`,
            [["البند", "القيمة"], ...rows.map(([l, v]) => [l, v])])}><FileDown size={17} /> تصدير CSV</button>
          <button type="button" className="btn btn-ghost" onClick={() => window.print()}><Printer size={17} /> طباعة التقرير</button>
        </div>
      </section>
      <section className="card3d p-4 mt-4">
        <h3 className="font-bold mb-2">سجل الإقفالات المعتمدة</h3>
        {state.closings.length === 0 ? <p className="text-sm text-[#68766D]">لا إقفالات معتمدة بعد.</p>
          : <ul className="divide-y divide-[#E4ECE6]">{state.closings.map((x: Any) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span><b>{x.periodType === "day" ? "يومي" : x.periodType === "week" ? "أسبوعي" : "شهري"}</b> · <span className="num">{x.periodKey}</span>
                  <span className="block text-xs text-[#68766D]">{timeAr(x.createdAt)} · {x.actor}
                    {x.status === "reopened" ? ` · أُعيد فتحه: ${x.reopenedReason}` : ""}</span></span>
                <span className="flex items-center gap-2">
                  <span className="num font-bold">{fmt(x.summary?.sales || 0, cur)}</span>
                  {x.status === "closed" && c.user.role === "super_admin" && (
                    <button type="button" className="btn btn-ghost !min-h-[38px]" onClick={() => setReopenFor(x)}>إعادة فتح</button>
                  )}
                </span>
              </li>))}</ul>}
      </section>
      {reopenFor && (
        <Modal title="إعادة فتح إقفال معتمد" onClose={() => setReopenFor(null)}>
          <Field label="سبب إعادة الفتح *"><input {...FIELDS.reopenClosing.reason} aria-label="سبب إعادة الفتح" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <Err error={error} />
          <button type="button" className="btn btn-danger w-full mt-3" disabled={busy} onClick={async () => {
            const r = await run(async () => { await api.reopenClosing({ actorId: c.user.id, id: reopenFor.id, reason }); await c.refresh(); }, "تمت إعادة فتح الإقفال مع توثيق السبب");
            if (r !== null) { setReopenFor(null); setReason(""); }
          }}>تأكيد إعادة الفتح</button>
        </Modal>
      )}
    </div>
  );
}

export function Reports({ c }: Any) {
  const { state } = c;
  const cur = state.settings.currency;
  const [from, setFrom] = useState(todayStr().slice(0, 8) + "01");
  const [to, setTo] = useState(todayStr());
  const s = periodSummary(state, from, to);
  const invs = state.invoices.filter((i: Any) => !i.cancelled && i.createdAt.slice(0, 10) >= from && i.createdAt.slice(0, 10) <= to);
  const byEmployee = useMemo(() => {
    const map = new Map<string, { count: number; sum: number }>();
    for (const i of invs) { const e = map.get(i.employee || "—") || { count: 0, sum: 0 }; e.count++; e.sum += i.total; map.set(i.employee || "—", e); }
    return [...map.entries()];
  }, [state.invoices, from, to]);
  const byStore = state.stores.map((st: Any) => ({ name: st.name,
    count: invs.filter((i: Any) => i.storeId === st.id).length,
    sum: invs.filter((i: Any) => i.storeId === st.id).reduce((a: number, i: Any) => a + i.total, 0) }));
  const debtors = state.customers.map((cust: Any) => ({ name: cust.name, phone: cust.phone,
    debt: state.invoices.filter((i: Any) => i.customerId === cust.id && !i.cancelled).reduce((a: number, i: Any) => a + i.remaining, 0) }))
    .filter((d: Any) => d.debt > 0).sort((a: Any, b: Any) => b.debt - a.debt);
  const invoiceRows = [["رقم الفاتورة", "النوع", "العميل", "الجوال", "التاريخ", "الإجمالي", "المدفوع", "المتبقي", "حالة الإنتاج", "الاستلام", "الدفع", "الموظف"],
    ...invs.map((i: Any) => [i.number, TYPE_AR[i.type], i.customerName, i.phone, i.createdAt.slice(0, 10), i.total, i.paid, i.remaining,
      PROD_AR[i.productionStatus] || i.productionStatus, i.receiptStatus === "received" ? "مستلم" : "لم يستلم",
      i.paymentStatus === "paid" ? "مكتمل مالياً" : i.paymentStatus === "partial" ? "جزئي" : "غير مدفوع", i.employee])];
  const summaryRows = [["البند", "القيمة"], ["المبيعات", s.sales], ["التحصيل", s.collected], ["تحصيل ديون سابقة", s.debtCollected],
    ["تكلفة المواد", s.materialCost], ["المصروفات", s.expensesTotal], ["رواتب وسحبيات", s.staffPaid],
    ["مجمل الربح", s.grossProfit], ["صافي الربح التقديري", s.netProfit], ["غير المحصل لدى العملاء", s.uncollected]];
  return (
    <div>
      <SectionHead title="التقارير والمحاسبة" sub="كل رقم قابل للتدقيق والرجوع لعمليته الأصلية — المبيعات ليست أرباحاً" />
      <div className="card3d p-4 flex flex-wrap items-end gap-3 mb-4">
        <Field label="من تاريخ"><input aria-label="من تاريخ" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="إلى تاريخ"><input aria-label="إلى تاريخ" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="flex gap-2 flex-wrap">
          <button type="button" className="chip" onClick={() => { setFrom(todayStr()); setTo(todayStr()); }}>اليوم</button>
          <button type="button" className="chip" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 6);
            setFrom(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); setTo(todayStr()); }}>آخر 7 أيام</button>
          <button type="button" className="chip" onClick={() => { setFrom(todayStr().slice(0, 8) + "01"); setTo(todayStr()); }}>هذا الشهر</button>
          <button type="button" className="chip" onClick={() => { setFrom(todayStr().slice(0, 5) + "01-01"); setTo(todayStr()); }}>هذه السنة</button>
        </div>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[["إجمالي المبيعات", s.sales], ["تكلفة المواد", s.materialCost], ["مجمل الربح", s.grossProfit], ["صافي الربح التقديري", s.netProfit],
          ["التحصيل الفعلي", s.collected], ["المصروفات", s.expensesTotal], ["رواتب وسحبيات", s.staffPaid], ["ديون العملاء", s.uncollected],
        ].map(([l, v]: Any) => (
          <div key={l} className="card3d p-4"><span className="text-[13px] text-[#68766D] font-bold">{l}</span>
            <span className="block font-bold text-xl num mt-1">{fmt(v, cur)}</span></div>
        ))}
      </div>
      <div className="grid lg:grid-cols-3 gap-4 mt-4 items-start">
        <section className="card3d p-4">
          <h3 className="font-bold mb-2">المبيعات حسب القسم</h3>
          {s.byType.map((b: Any) => (
            <div key={b.type} className="flex justify-between py-2 border-b border-[#E4ECE6] last:border-0">
              <span>{TYPE_AR[b.type]} <span className="text-[#68766D] text-sm">({b.count} فاتورة)</span></span><b className="num">{fmt(b.sum, cur)}</b></div>
          ))}
          <h3 className="font-bold mt-4 mb-2">حسب طريقة الدفع (تحصيل)</h3>
          <div className="flex justify-between py-2 border-b border-[#E4ECE6]"><span>نقداً</span><b className="num">{fmt(s.cashIn, cur)}</b></div>
          <div className="flex justify-between py-2"><span>شبكة</span><b className="num">{fmt(s.cardIn, cur)}</b></div>
        </section>
        <section className="card3d p-4">
          <h3 className="font-bold mb-2">حسب الموظف</h3>
          {byEmployee.length === 0 ? <p className="text-sm text-[#68766D]">لا فواتير في الفترة.</p>
            : byEmployee.map(([name, v]: Any) => (
              <div key={name} className="flex justify-between py-2 border-b border-[#E4ECE6] last:border-0">
                <span>{name} <span className="text-[#68766D] text-sm">({v.count})</span></span><b className="num">{fmt(v.sum, cur)}</b></div>))}
          <h3 className="font-bold mt-4 mb-2">أداء المصممات والمتاجر</h3>
          {byStore.length === 0 ? <p className="text-sm text-[#68766D]">لا مصممات بعد.</p>
            : byStore.map((b: Any) => (
              <div key={b.name} className="flex justify-between py-2 border-b border-[#E4ECE6] last:border-0">
                <span>{b.name} <span className="text-[#68766D] text-sm">({b.count})</span></span><b className="num">{fmt(b.sum, cur)}</b></div>))}
        </section>
        <section className="card3d p-4">
          <h3 className="font-bold mb-2">أكبر مديونيات العملاء</h3>
          {debtors.length === 0 ? <p className="text-sm text-[#68766D]">لا مبالغ متبقية على العملاء.</p>
            : debtors.slice(0, 8).map((d: Any) => (
              <div key={d.phone} className="flex justify-between py-2 border-b border-[#E4ECE6] last:border-0">
                <span>{d.name}<span className="block text-xs num text-[#68766D]">{d.phone}</span></span><b className="num">{fmt(d.debt, cur)}</b></div>))}
          <h3 className="font-bold mt-4 mb-2">مستحقات الموردين</h3>
          <p className="num font-bold text-lg">{fmt(state.purchases.reduce((a: number, p: Any) => a + p.remaining, 0), cur)}</p>
        </section>
      </div>
      <section className="card3d p-4 mt-4">
        <h3 className="font-bold mb-3">تصدير التقارير</h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => exportCsv(`فواتير-${from}-${to}.csv`, invoiceRows)}><FileDown size={17} /> فواتير CSV</button>
          <button type="button" className="btn btn-ghost" onClick={() => exportExcel(`فواتير-${from}-${to}.xls`, "فواتير خميلة", invoiceRows)}><FileDown size={17} /> فواتير Excel</button>
          <button type="button" className="btn btn-ghost" onClick={() => exportCsv(`ملخص-محاسبي-${from}-${to}.csv`, summaryRows)}><FileDown size={17} /> ملخص CSV</button>
          <button type="button" className="btn btn-ghost" onClick={() => exportExcel(`ملخص-محاسبي-${from}-${to}.xls`, "ملخص محاسبي خميلة", summaryRows)}><FileDown size={17} /> ملخص Excel</button>
          <button type="button" className="btn btn-ink" onClick={() => window.print()}><Printer size={17} /> طباعة / PDF</button>
        </div>
        <p className="text-xs text-[#68766D] mt-2">للحصول على PDF اختر «حفظ كـ PDF» من نافذة طباعة جهازك.</p>
      </section>
      <section className="card3d p-4 mt-4 overflow-x-auto">
        <h3 className="font-bold mb-2">فواتير الفترة ({invs.length})</h3>
        {invs.length === 0 ? <p className="text-sm text-[#68766D]">لا فواتير في هذه الفترة.</p>
          : <div className="space-y-1">{invs.slice(0, 30).map((i: Any) => (
              <button key={i.id} type="button" onClick={() => c.openInvoice(i.id)} className="w-full flex justify-between gap-3 py-2.5 border-b border-[#E4ECE6] last:border-0 text-right">
                <span><span className="num font-bold">{i.number}</span> · {i.customerName}<span className="block text-xs text-[#68766D]">{TYPE_AR[i.type]} · {dateAr(i.createdAt)} · {i.employee}</span></span>
                <span className="text-left"><span className="num font-bold block">{fmt(i.total, cur)}</span>
                  {i.remaining > 0 && <span className="text-xs text-[#B07C24] font-bold">متبقي {fmt(i.remaining, cur)}</span>}</span>
              </button>))}</div>}
      </section>
    </div>
  );
}

export function GlobalSearch({ c }: Any) {
  const { state } = c;
  const [q, setQ] = useState("");
  const query = q.trim().toLowerCase();
  const results = useMemo(() => {
    if (query.length < 2) return null;
    const hit = (...vals: Any[]) => vals.some((v) => String(v ?? "").toLowerCase().includes(query));
    return {
      invoices: state.invoices.filter((i: Any) => hit(i.customerName, i.phone, i.number, i.barcode, TYPE_AR[i.type])),
      customers: state.customers.filter((x: Any) => hit(x.name, x.phone)),
      models: state.models.filter((m: Any) => hit(m.name, m.sku, m.fabric)),
      stores: state.stores.filter((s: Any) => hit(s.name, s.manager, s.phone)),
      staff: state.staff.filter((s: Any) => hit(s.name, s.job, s.phone, s.code)),
      suppliers: state.suppliers.filter((s: Any) => hit(s.name, s.company, s.phone)),
      inventory: state.inventory.filter((i: Any) => hit(i.name, i.code, i.color, i.type)),
    };
  }, [query, state]);
  const group = (title: string, items: Any[], render: (x: Any) => Any) => items.length > 0 && (
    <section className="card3d p-4 mt-3"><h3 className="font-bold mb-1">{title} ({items.length})</h3>
      <div className="divide-y divide-[#E4ECE6]">{items.slice(0, 10).map(render)}</div></section>
  );
  const row = (key: Any, main: Any, sub: string, onClick: () => void) => (
    <button key={key} type="button" onClick={onClick} className="w-full flex justify-between gap-3 py-2.5 text-right">
      <span className="font-semibold">{main}</span><span className="text-sm text-[#68766D]">{sub}</span></button>
  );
  return (
    <div>
      <SectionHead title="البحث الذكي الموحد" sub="عميل، جوال، فاتورة، موديل، مصممة، موظف، مورد، قماش…" />
      <SearchBox value={q} onChange={setQ} placeholder="اكتب حرفين على الأقل للبحث في كل النظام…" />
      {!results && <div className="mt-4"><Empty icon={<Search size={28} />} title="ابحث في كل شيء من مكان واحد" hint="جرّب اسم عميلة، رقم جوال، رقم فاتورة، SKU موديل، أو نوع قماش." /></div>}
      {results && Object.values(results).every((a) => a.length === 0) &&
        <div className="mt-4"><Empty icon={<Search size={28} />} title={`لا نتائج عن «${q}»`} hint="تحقق من الإملاء أو جرّب رقم الجوال أو جزءاً من الاسم." /></div>}
      {results && <>
        {group("الفواتير والطلبات", results.invoices, (i: Any) => row(i.id, <>{i.customerName} <span className="num text-sm text-[#68766D]">{i.number}</span></>, `${TYPE_AR[i.type]} · ${fmt(i.total, state.settings.currency)}`, () => c.openInvoice(i.id)))}
        {group("محفظة المقاسات", results.customers, (x: Any) => row(x.id, x.name, x.phone, () => c.go("wallet")))}
        {group("الموديلات", results.models, (m: Any) => row(m.id, m.name, `${m.sku} · ${state.stores.find((s: Any) => s.id === m.storeId)?.name || ""}`, () => c.go("stores")))}
        {group("المصممات والمتاجر", results.stores, (s: Any) => row(s.id, s.name, s.manager || s.phone, () => c.go("stores")))}
        {group("الموظفون", results.staff, (s: Any) => row(s.id, s.name, s.job, () => c.go("staff")))}
        {group("الموردون", results.suppliers, (s: Any) => row(s.id, s.name, s.company || s.phone, () => c.go("suppliers")))}
        {group("المخزون", results.inventory, (i: Any) => row(i.id, i.name, `${fmtN(i.qty)} ${i.unit}`, () => c.go("inventory")))}
      </>}
    </div>
  );
}

export function AiAssistant({ c }: Any) {
  const { state } = c;
  const [messages, setMessages] = useState<Any[]>([{ role: "ai", text: "أنا مساعد خميلة الذكي. اسألني أي سؤال دون حصر: بيانات نظامك وطلباتك ومتاجرك وربط سلة، الخياطة والأقمشة والمقاسات بالإنش، التسويق وإدارة المشغل، أو أي موضوع آخر — وأحلّل صورة موديل ترفقها. أرقام النظام من بياناتك الحقيقية فقط، والتقديرات أذكر أساسها." }]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<Any>(null);
  const [height, setHeight] = useState(""); const [weight, setWeight] = useState("");
  const [known, setKnown] = useState("");
  const [aiError, setAiError] = useState("");
  const [inlineAsk, setInlineAsk] = useState<Any>(null); const [inlineVal, setInlineVal] = useState("");
  const [sizeOpen, setSizeOpen] = useState(false);
  const push = (m: Any) => setMessages((x) => [...x, m]);
  const dataQ = ["كم مبيعات اليوم؟", "ما الطلبات المتأخرة؟", "ما القماش الذي اقترب من النفاد؟", "كم مستحقات الموردين؟"];
  async function askData(q: string) {
    if (busy) return;
    if (!q.trim()) { setAiError("اكتب سؤالك أولاً"); return; } setAiError("");
    push({ role: "user", text: q }); setInput(""); setBusy(true);
    try { const r = await api.aiAsk({ actorId: c.user.id, question: q });
      push({ role: "ai", text: r.answer, basis: "أرقام حقيقية من قاعدة بيانات نظامك الآن", confidence: "عالية" });
    } catch (e) { push({ role: "ai", text: `تعذّر الوصول للمساعد: ${errMsg(e)}` }); }
    setBusy(false);
  }
  async function askExpert(q: string) {
    if (busy) return;
    const question = q.trim() || (photo ? "حلّل صورة هذا الموديل: ما القماش الأفضل له طايح أم واقف خفيف أم ثقيل مع أنواع محددة وبدائل، والقصّة والكلوش المناسب، وكمية القماش التقديرية، والإضافات والتطريز، وخطوات التنفيذ" : "");
    if (!question) { push({ role: "ai", text: "اكتب سؤالك أو أرفق صورة موديل أولاً." }); return; }
    push({ role: "user", text: photo ? `صورة موديل — ${question}` : question }); setInput(""); setBusy(true);
    try {
      const history = messages.slice(-8).map((m: Any) => ({ role: m.role, text: String(m.text || "").slice(0, 300) }));
      const r = await api.aiExpert({ actorId: c.user.id, question, history, ...(photo ? { image: photo } : {}) });
      push({ role: "ai", text: r.answer, basis: r.basis, confidence: r.confidence, saveable: true });
      if (r.needsClearer) push({ role: "ai", text: "الصورة/المعلومات غير كافية لحكم دقيق — أرسل صورة أوضح من الأمام بإضاءة جيدة، أو أضف قياسات معروفة، وسأعيد التحليل دون تخمين." });
    } catch (e) { push({ role: "ai", text: `تعذّر التحليل: ${errMsg(e)}` }); }
    setPhoto(null); setBusy(false);
  }
  function estimateSize() {
    const rawH = Number(height), W = Number(weight);
    // الطول بالإنش، ولو كُتب بالسنتيمتر (>90) يُحوَّل تلقائياً — النتائج كلها بالإنش
    const H = rawH > 90 ? rawH / 2.54 : rawH;
    if (!(H >= 36 && H <= 90) || !(W >= 15 && W <= 350)) {
      push({ role: "ai", text: "أدخل طولاً صحيحاً بالإنش (أو بالسنتيمتر وسأحوّله) ووزناً بالكيلو حتى لا أعطيك تقديراً خاطئاً." }); return;
    }
    const bmi = W / Math.pow((H * 2.54) / 100, 2);
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const length = H - 9, shoulder = H * 0.235, sleeve = H * 0.36;
    const width = (52 + Math.max(0, bmi - 20) * 1.6) / 2.54;
    // مقاس رقمي زوجي ممتد بلا قيد: أصغر من 50 أو أكبر من 60 حسب الطول والوزن
    const size = Math.round(length / 2) * 2 + (width >= 27 ? 2 : 0);
    const fabric = Math.round(((length * 2.54 / 100) * 2 + 0.6) * 10) / 10;
    push({ role: "user", text: `اقتراح مقاس: الطول ${r1(H)} إنش، الوزن ${W} كجم${known ? `، معروف: ${known}` : ""}` });
    push({ role: "ai", saveable: true, confidence: "متوسطة",
      basis: `حساب ثابت بالإنش: طول العباية=الطول الكلي−9 إنش (من الكتف للكاحل تقريباً)، المقاس الرقمي=طول العباية بالإنش مقرّباً لأقرب رقم زوجي بلا قيد 50–60 (يمتد أصغر وأكبر) مع +2 عند عرض كبير، الكتف=الطول×0.235، الكم=الطول×0.36، العرض من مؤشر كتلة الجسم (${bmi.toFixed(1)}). قماش=طول العباية×2+0.6م هامش كلوش/قص.`,
      text: `مقاس العباية المقترح: ${size} (تقدير — يُؤكَّد بالمقاس الفعلي)
• الطول: ${r1(length - 1)}–${r1(length + 1)} إنش
• العرض: ${r1(width - 1)}–${r1(width + 1)} إنش
• الكتف: ${r1(shoulder - 0.5)}–${r1(shoulder + 0.5)} إنش
• طول الكم: ${r1(sleeve - 1)}–${r1(sleeve + 1)} إنش
• الكلوش: ${bmi >= 28 ? "واسع (دبل كلوش) لانسيابية أفضل" : bmi >= 23 ? "كلوش متوسط" : "كلوش خفيف/قصّة مستقيمة"}
• فتحة الكم: ${bmi >= 28 ? "9.5–10.5" : "8.5–9.5"} إنش
• قماش تقديري: ${fabric}–${Math.round((fabric + 0.5) * 10) / 10} متر
ملاحظة: هذه نطاقات تقديرية بالإنش من الطول والوزن فقط؛ المقاس النهائي يُؤخذ فعلياً على العميلة قبل القص.` });
  }
  async function saveRec(text: string, target: string) {
    if (!target.trim()) { c.toast("اكتب اسم الموديل أو العميلة أولاً"); return; }
    const model = state.models.find((m: Any) => m.name.includes(target.trim()));
    const cust = state.customers.find((x: Any) => x.name.includes(target.trim()));
    try {
      if (model) { await api.saveModel({ actorId: c.user.id, ...model, notes: `${model.notes || ""}\n[KH AI] ${text}`.trim() }); c.toast(`حُفظت التوصية في ملاحظات موديل ${model.name}`); }
      else if (cust) { await api.saveCustomer({ actorId: c.user.id, id: cust.id, name: cust.name, phone: cust.phone, notes: `${cust.notes || ""}\n[KH AI] ${text}`.trim(), measurements: cust.measurements }); c.toast(`حُفظت التوصية في ملف ${cust.name}`); }
      else c.toast("لم أجد موديلاً أو عميلة بهذا الاسم — لم يُحفظ شيء");
      await c.refresh();
    } catch (e) { c.toast(errMsg(e)); }
  }
  return (
    <div className="flex flex-col" style={{ height: "calc(100dvh - 128px)" }}>
      <div className="flex items-center gap-2 shrink-0">
        <span className="w-10 h-10 rounded-2xl grid place-items-center bg-[#0E1F18] text-[#BFD9CC] shrink-0"><Sparkles size={19} /></span>
        <div className="min-w-0">
          <h2 className="font-bold text-xl leading-tight">مساعد خميلة الذكي</h2>
          <p className="text-xs text-[#68766D] truncate">اسأل أي سؤال دون حصر — بياناتك الحقيقية وخبرة خياطة ومعرفة عامة</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 mt-3 shrink-0 pb-1">
        <label className="chip cursor-pointer shrink-0"><Camera size={16} /> صورة موديل من المعرض أو الكاميرا
          <input type="file" accept="image/*" className="hidden" aria-label="إرفاق صورة موديل من المعرض أو الكاميرا لتحليل القماش"
            onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
              try { setPhoto(await photoForAi(f));
                push({ role: "ai", text: "استلمت الصورة. اضغط «تحليل الصورة الآن» وسأعطيك القماش الأفضل (طايح/واقف، خفيف/ثقيل) بأنواع محددة، والقصّة والكلوش، وكمية القماش، والإضافات والتطريز — أو اكتب سؤالك عنها." });
              } catch (err) { push({ role: "ai", text: errMsg(err) }); } }} />
        </label>
        {photo && (
          <span className="chip on shrink-0 !py-1">
            <img src={photo.previewUrl} alt="صورة الموديل المرفقة" className="w-8 h-8 rounded-lg object-cover" />
            <button type="button" onClick={() => askExpert("")} disabled={busy}>تحليل الصورة الآن</button>
            <button type="button" aria-label="إزالة الصورة المرفقة" onClick={() => setPhoto(null)}><X size={15} /></button>
          </span>
        )}
        <button type="button" className={`chip shrink-0 ${sizeOpen ? "on" : ""}`} aria-expanded={sizeOpen} onClick={() => setSizeOpen(!sizeOpen)}>اقتراح مقاس</button>
        <button type="button" className="chip shrink-0" onClick={() => askExpert("ما أفضل قماش لعباية صيفية خفيفة لا يشفّ، ولماذا؟ وما بدائله؟")}>اختيار قماش</button>
        {dataQ.map((q) => <button key={q} type="button" className="chip shrink-0" onClick={() => askData(q)}>{q}</button>)}
      </div>
      {sizeOpen && <section className="card3d p-4 mb-3 shrink-0">
        <h3 className="font-bold flex items-center gap-2"><Ruler size={18} className="text-[#0B5C46]" /> اقتراح مقاس من الطول والوزن</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
          <div><label>الطول (إنش)</label><input aria-label="الطول بالإنش" inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} placeholder="65" /></div>
          <div><label>الوزن (كجم)</label><input aria-label="الوزن بالكيلو" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="65" /></div>
          <div className="col-span-2"><label>قياسات معروفة (اختياري)</label><input aria-label="قياسات معروفة" value={known} onChange={(e) => setKnown(e.target.value)} placeholder="مثال: كتف 42" /></div>
        </div>
        <button type="button" className="btn btn-ink mt-3" onClick={estimateSize}>احسب المقاس المقترح</button>
        <span className="text-xs text-[#68766D] mr-2">تقدير بنطاقات ومعادلات موضحة — يُؤكَّد بالمقاس الفعلي قبل القص.</span>
      </section>}
      <div className="space-y-3 flex-1 min-h-0 overflow-y-auto pe-1">
        {messages.map((m, i) => (
          <div key={i} className={`max-w-[92%] sm:max-w-[78%] rounded-3xl px-4 py-3 leading-relaxed fade-up ${
            m.role === "user" ? "bg-[#0E1F18] text-[#EFF3F0] mr-auto rounded-bl-md" : "card3d rounded-br-md"}`}>
            {m.role === "ai" && <span className="badge b-gold mb-1.5"><Sparkles size={12} /> KH AI{m.confidence ? ` · ثقة ${m.confidence}` : ""}</span>}
            <p className="whitespace-pre-wrap">{m.text}</p>
            {m.basis && <p className="text-xs text-[#68766D] mt-2 border-t border-dashed border-[#DCE4DE] pt-1.5">الأساس: {m.basis}</p>}
            {m.role === "ai" && (
              <div className="flex gap-2 mt-2">
                {m.saveable && <button type="button" className="chip !min-h-[34px] text-xs" onClick={() => { setInlineAsk({ kind: "save", text: m.text }); setInlineVal(""); }}>حفظ التوصية</button>}
                <button type="button" className="chip !min-h-[34px] text-xs" onClick={() => { setInlineAsk({ kind: "feedback", text: m.text }); setInlineVal(""); }}>تصحيح الإجابة</button>
              </div>
            )}
          </div>
        ))}
        {busy && <p className="text-sm text-[#68766D]">المساعد يحلّل…</p>}
      </div>
      {inlineAsk && (
        <form className="card3d p-3 mt-3 flex gap-2 shrink-0" onSubmit={async (e) => { e.preventDefault();
          if (!inlineVal.trim()) { c.toast("اكتب النص أولاً"); return; }
          if (inlineAsk.kind === "save") await saveRec(inlineAsk.text, inlineVal);
          else { await api.aiFeedback({ actorId: c.user.id, note: `${inlineVal} | الإجابة: ${String(inlineAsk.text).slice(0, 300)}` }); c.toast("حُفظ تصحيحك للمراجعة — شكراً"); }
          setInlineAsk(null); }}>
          <input aria-label={inlineAsk.kind === "save" ? "اسم الموديل أو العميلة" : "نص التصحيح"} autoFocus value={inlineVal} onChange={(e) => setInlineVal(e.target.value)}
            placeholder={inlineAsk.kind === "save" ? "اسم موديل أو عميلة لحفظ التوصية في ملاحظاته" : "ما التصحيح؟ سيُحفظ لمراجعته"} />
          <button type="submit" className="btn btn-ink shrink-0">حفظ</button>
          <button type="button" className="btn btn-ghost shrink-0" onClick={() => setInlineAsk(null)}>إلغاء</button>
        </form>
      )}
      <form className="flex gap-2 mt-3 shrink-0 pb-safe" onSubmit={(e) => { e.preventDefault();
        /مبيعات|متأخر|مخزون|موردين|مصروفات|جاهز|مستحقات/.test(input) && !photo ? askData(input) : askExpert(input); }}>
        <input {...FIELDS.aiExpert.question} aria-label="سؤال للمساعد الذكي" placeholder="اسأل أي سؤال، أو أرفق صورة موديل…" value={input} onChange={(e) => setInput(e.target.value)} className="!rounded-2xl !py-3.5 shadow-lg" />
        <button type="submit" className="btn btn-gold !px-6" disabled={busy}>إرسال</button>
        {aiError && <p role="alert" className="text-sm text-[#B3402E] self-center">{aiError}</p>}
      </form>
    </div>
  );
}

/* إعدادات ربط سلة للمشغل: بيانات التطبيق مرة واحدة، وحالة ربط كل متجر،
   وأحداث سلة الواصلة والمنتجات بانتظار الربط بموديل. الربط نفسه يقوم به
   كل متجر بنفسه من بوابته بموافقته. */
function SallaSettingsPanel({ c }: Any) {
  const [data, setData] = useState<Any>(null);
  const [form, setForm] = useState<Any>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [mapChoice, setMapChoice] = useState<Any>({});
  async function load() {
    try {
      const r: Any = await (api as Any).sallaAdminStatus({ actorId: c.user.id });
      setData(r);
      setForm((f: Any) => ({ clientId: r.config.clientId || "", appId: r.config.appId || "",
        redirectUri: r.config.redirectUri || "", webhookUrl: r.config.webhookUrl || "",
        clientSecret: f.clientSecret || "", webhookSecret: f.webhookSecret || "" }));
    } catch (e) { setError(errMsg(e)); }
  }
  useEffect(() => { void load(); }, []);
  async function save() {
    setBusy("save"); setError(""); setMsg("");
    try {
      const r: Any = await (api as Any).sallaAdminConfig({ actorId: c.user.id, op: "set", ...form });
      setMsg(r.config.configured
        ? "حُفظت بيانات تطبيق سلة — الربط مفعّل الآن، وكل متجر يربط حسابه بنفسه من بوابته."
        : "حُفظ ما أُدخل. يكتمل التفعيل بإدخال Client ID وClient Secret ورابط الرجوع.");
      setForm((f: Any) => ({ ...f, clientSecret: "", webhookSecret: "" }));
      await load();
    } catch (e) { setError(errMsg(e)); }
    setBusy("");
  }
  async function syncAll() {
    setBusy("sync"); setError(""); setMsg("");
    try {
      const r: Any = await (api as Any).sallaSyncAll({ actorId: c.user.id });
      setMsg(`مزامنة كل المتاجر المربوطة (${r.stores}): فُحص ${r.checked} طلب وسُجّل ${r.created} طلب جديد.${r.errors?.length ? ` تنبيهات: ${r.errors.join("؛ ")}` : ""}`);
      await load(); await c.refresh();
    } catch (e) { setError(errMsg(e)); }
    setBusy("");
  }
  async function retry(ev: Any) {
    setBusy(`retry-${ev.id}`); setError(""); setMsg("");
    try {
      await (api as Any).sallaRetryEvent({ actorId: c.user.id, eventId: ev.id });
      setMsg("أُعيدت معالجة الحدث بنجاح.");
      await load(); await c.refresh();
    } catch (e) { setError(errMsg(e)); await load(); }
    setBusy("");
  }
  async function mapProduct(m: Any) {
    const modelId = Number(mapChoice[m.id] || 0);
    if (!modelId) { setError("اختر الموديل المقابل أولاً"); return; }
    setBusy(`map-${m.id}`); setError(""); setMsg("");
    try {
      const r: Any = await (api as Any).sallaMapProduct({ actorId: c.user.id, storeId: m.storeId, mapId: m.id, modelId });
      setMsg(`رُبط منتج «${m.productName || m.sku}» (${m.storeName}) بموديل «${r.modelName}»${r.repriced ? ` وسُعّرت ${r.repriced} فاتورة` : ""}.`);
      await load(); await c.refresh();
    } catch (e) { setError(errMsg(e)); }
    setBusy("");
  }
  const cfg = data?.config || {};
  const field = (label: string, key: string, hint: string, secret = false) => (
    <Field label={label}>
      <input aria-label={label} dir="ltr" className="text-left" type={secret ? "password" : "text"}
        autoComplete="off" value={form[key] || ""} placeholder={hint}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </Field>
  );
  return (
    <section className="card3d p-5 space-y-5" aria-label="ربط متاجر سلة">
      <div>
        <h3 className="font-bold text-xl flex items-center gap-2"><Store size={21} className="text-[#0B5C46]" /> ربط متاجر سلة</h3>
        <p className="text-sm text-[#68766D] mt-1 leading-relaxed">
          كل متجر عندك يربط حسابه في سلة بنفسه من بوابته برمز دخوله وبموافقته هو — لا تربط أنت عنه ولا تحتاج كلمة مروره.
          بعد ربطه، كل طلب يصله في سلة يتسجل تلقائياً فاتورة في خانة متجره هو بكل مواصفاته، وطلبات كل متجر مفروزة في خانته وحده.
          دورك هنا مرة واحدة: إدخال بيانات تطبيق خميلة في سلة Partners بالأسفل.
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          {cfg.configured
            ? <span className="badge b-ok !text-sm !py-1.5">تطبيق سلة مفعّل — المتاجر تربط بنفسها من بواباتها</span>
            : <span className="badge b-warn !text-sm !py-1.5">بانتظار بيانات تطبيق سلة بالأسفل</span>}
          {cfg.hasWebhookSecret && <span className="badge b-dim !text-sm !py-1.5">سر توقيع الإشعارات محفوظ</span>}
        </div>
      </div>
      {error && <p role="alert" className="bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
      {msg && <p role="status" className="bg-[#DFF0E4] text-[#1E7A52] rounded-xl px-3 py-2.5 text-sm font-semibold">{msg}</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        {field("Client ID (من سلة Partners)", "clientId", "مثال: 1234567890")}
        {field("App ID (اختياري)", "appId", "رقم التطبيق في Partners")}
        {field(cfg.hasClientSecret ? "Client Secret (محفوظ — اتركه فارغاً للإبقاء)" : "Client Secret", "clientSecret", "سر التطبيق", true)}
        {field(cfg.hasWebhookSecret ? "Webhook Secret (محفوظ — اتركه فارغاً للإبقاء)" : "Webhook Secret (سر توقيع الإشعارات)", "webhookSecret", "سر التوقيع من Partners", true)}
        {field("رابط الرجوع Redirect URI (المسجل في التطبيق)", "redirectUri", "https://…/salla/callback")}
        {field("رابط إشعارات سلة Webhook URL", "webhookUrl", "https://…/salla/webhook")}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-ink flex-1" disabled={!!busy} onClick={save}>
          {busy === "save" ? "جارٍ الحفظ…" : "حفظ بيانات تطبيق سلة"}
        </button>
        <button type="button" className="btn btn-gold flex-1" disabled={!!busy} onClick={syncAll}>
          {busy === "sync" ? "جارٍ المزامنة…" : "مزامنة كل متاجر سلة الآن"}
        </button>
        <button type="button" className="btn btn-ghost" disabled={!!busy} onClick={load}>تحديث</button>
      </div>
      <p className="text-xs text-[#68766D] leading-relaxed">
        الصلاحيات المطلوبة في التطبيق: orders.read وproducts.read وwebhooks.read_write وoffline_access.
        أحداث الإشعار: order.created وorder.updated وorder.status.updated وorder.payment.updated.
        حتى لو فات إشعار، المزامنة الدورية واليدوية تسجّل الطلب دون تكرار.
      </p>

      {data?.stores?.length > 0 && (
        <div>
          <h4 className="font-bold text-lg">حالة ربط كل متجر</h4>
          <ul className="space-y-2 mt-2.5">
            {data.stores.map((s: Any) => (
              <li key={s.id} className="rounded-2xl border border-[#DCE4DE] bg-[#FFFFFF] p-3.5 flex flex-wrap items-center gap-2 justify-between">
                <div className="min-w-0">
                  <p className="font-bold">{s.name}</p>
                  <p className="text-xs text-[#68766D]">
                    {s.sallaOrders} طلب سلة مسجل{s.needsReview ? ` · ${s.needsReview} بانتظار ربط منتج` : ""}
                    {s.connection.lastSyncAt ? ` · آخر مزامنة ${dateAr(s.connection.lastSyncAt)}` : ""}
                    {!s.hasPortalCode ? " · لا رمز بوابة له بعد" : ""}
                  </p>
                  {s.connection.lastError && <p className="text-xs text-[#B3402E] mt-0.5">{s.connection.lastError}</p>}
                </div>
                {s.connection.status === "connected"
                  ? <span className="badge b-ok">مربوط في سلة{s.connection.merchantName ? ` — ${s.connection.merchantName}` : ""}</span>
                  : s.connection.status === "pending"
                    ? <span className="badge b-warn">بدأ الربط وبانتظار موافقته</span>
                    : <span className="badge b-dim">غير مربوط — يربط بنفسه من بوابته</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {data?.unmapped?.length > 0 && (
        <div>
          <h4 className="font-bold text-lg">منتجات سلة بانتظار الربط بموديل</h4>
          <p className="text-sm text-[#68766D] mt-1">طلباتها مسجلة بمواصفاتها، والربط يضبط سعر تنفيذها. يقدر المتجر يربطها بنفسه من بوابته أيضاً.</p>
          <ul className="space-y-2.5 mt-2.5">
            {data.unmapped.map((m: Any) => (
              <li key={m.id} className="rounded-2xl border border-[#DCE4DE] bg-[#FFFFFF] p-3.5">
                <p className="font-bold">{m.productName || "منتج سلة"} <span className="text-sm text-[#68766D]">— {m.storeName}{m.sku ? ` · ${m.sku}` : ""}</span></p>
                <div className="flex gap-2 mt-2.5">
                  <select aria-label={`اختيار موديل مقابل لمنتج ${m.productName || m.sku}`} className="flex-1 min-w-0"
                    value={mapChoice[m.id] || ""} onChange={(e) => setMapChoice({ ...mapChoice, [m.id]: e.target.value })}>
                    <option value="">اختر الموديل…</option>
                    {(m.models || []).map((md: Any) => (
                      <option key={md.id} value={md.id}>{md.name}{md.sku ? ` (${md.sku})` : ""}</option>
                    ))}
                  </select>
                  <button type="button" className="btn btn-ink shrink-0" disabled={busy === `map-${m.id}`} onClick={() => mapProduct(m)}>اربط</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data?.events?.length > 0 && (
        <div>
          <h4 className="font-bold text-lg">آخر أحداث سلة الواصلة</h4>
          <ul className="space-y-2 mt-2.5">
            {data.events.slice(0, 20).map((ev: Any) => (
              <li key={ev.id} className="rounded-2xl border border-[#DCE4DE] bg-[#FFFFFF] p-3.5 flex flex-wrap items-center gap-2 justify-between">
                <div className="min-w-0">
                  <p className="font-bold text-sm"><span className="num">{ev.event}</span>{ev.referenceId ? <> · طلب <span className="num">{ev.referenceId}</span></> : null}{ev.storeName ? ` · ${ev.storeName}` : ""}</p>
                  <p className="text-xs text-[#68766D]">{dateAr(ev.createdAt)}{ev.error ? ` · ${ev.error}` : ""}</p>
                </div>
                <span className="flex items-center gap-2">
                  {ev.status === "processed" ? <span className="badge b-ok">سُجّل</span>
                    : ev.status === "failed" ? <span className="badge b-danger">فشل — يحتاج إعادة</span>
                    : ev.status === "ignored" ? <span className="badge b-dim">لا يخص متجراً مربوطاً</span>
                    : <span className="badge b-warn">{ev.status}</span>}
                  {ev.status === "failed" && (
                    <button type="button" className="btn btn-gold !min-h-[38px] !px-3 text-sm" disabled={busy === `retry-${ev.id}`} onClick={() => retry(ev)}>
                      إعادة المعالجة
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function SettingsSection({ c }: Any) {
  const { state, user } = c;
  // خانات الإعدادات: كل خانة شاشة كاملة لحالها — والتوجيه لربط الطابعة يفتح «الأجهزة المتصلة» مباشرة
  const [tab, setTab] = useState<string | null>(c.initialSettingsTab || null);
  const [introPlaying, setIntroPlaying] = useState(false);
  const [formType, setFormType] = useState("store");
  const [s, setS] = useState<Any>({ ...state.settings });
  const { busy, error, run } = useBusy(c.toast);
  const [userForm, setUserForm] = useState<Any>(null);
  const [branchName, setBranchName] = useState("");
  const set = (k: string, v: Any) => setS({ ...s, [k]: v });
  const inv = invoiceCfg(s); const prn = printCfg(s); const scn = scannerCfg(s);
  const setInv = (k: string, v: Any) => setS({ ...s, invoice: { ...inv, [k]: v } });
  const setPrn = (k: string, v: Any) => setS({ ...s, print: { ...prn, [k]: v }, ...(k === "size" ? { printSize: v } : {}) });
  const setScn = (k: string, v: Any) => setS({ ...s, scanner: { ...scn, [k]: v } });
  const [testCode, setTestCode] = useState("");
  const [testResult, setTestResult] = useState<Any>(null);
  const [testMsg, setTestMsg] = useState("");
  const testKeysRef = useRef<number[]>([]);
  const [deviceForm, setDeviceForm] = useState<Any>({ name: "", type: "thermal_printer", isDefault: false });
  const [gmailEmail, setGmailEmail] = useState(state.settings.gmailLink?.email || "");
  const [gmailPw, setGmailPw] = useState("");
  const [gmailAuto, setGmailAuto] = useState(state.settings.gmailLink?.autoBackup || "off");
  const [notifPerm, setNotifPerm] = useState(notificationPermission());
  const [backupPw, setBackupPw] = useState("");
  const [logoBusy, setLogoBusy] = useState(false);
  const [restorePw, setRestorePw] = useState("");
  const [resetCodeUser, setResetCodeUser] = useState("");
  const [resetCodeOut, setResetCodeOut] = useState("");
  const [pairMsg, setPairMsg] = useState("");
  const [drawer, setDrawerState] = useState<Any>(() => drawerCfg(state.settings));
  const [drawerMsg, setDrawerMsg] = useState("");
  /* إعداد درج الكاشير يُحفظ فور تغييره (طريقة التوصيل + الفتح عند الطباعة) */
  async function updateDrawer(patch: Any) {
    const next = { ...drawer, ...patch };
    setDrawerState(next);
    setS((x: Any) => ({ ...x, cashDrawer: next }));
    await run(async () => { await api.saveSettings({ actorId: user.id, settings: { cashDrawer: next } }); await c.refresh(); },
      "تم حفظ إعداد درج الكاشير");
  }
  const [renameMap, setRenameMap] = useState<Any>({});
  const [, setBtTick] = useState(0);
  const [remembered, setRemembered] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => subscribeBt(() => setBtTick((t) => t + 1)), []);
  useEffect(() => { rememberedDevices().then(setRemembered).catch(() => {}); }, [tab]);
  useEffect(() => onBleScan((code) => { setTestCode(code); setTestMsg(`وصل مسح عبر بلوتوث: ${code} — اضغط «اختبار» للتحقق دون تغيير حالة الطلب`); }), []);
  async function pairBt(kind: "printer" | "scanner" | "drawer") {
    setPairMsg("");
    try {
      const st = await connectBluetooth(kind);
      const type = kind === "printer" ? "thermal_printer" : kind === "drawer" ? "cash_drawer" : "bluetooth_scanner";
      const rest = (s.registeredDevices || []).filter((d: Any) => !(d.connection === "webbluetooth" && d.btId === st.id));
      const list = [...rest, { id: `bt-${st.id}`, btId: st.id, name: st.name, type, connection: "webbluetooth",
        isDefault: true, lastConnected: st.lastConnected }];
      const merged = list.map((d: Any) => d.type === type && d.id !== `bt-${st.id}` ? { ...d, isDefault: false } : d);
      setS({ ...s, registeredDevices: merged });
      await run(async () => { await api.saveSettings({ actorId: user.id, settings: { registeredDevices: merged } }); await c.refresh(); },
        kind === "printer" ? "تم ربط طابعة البلوتوث وحفظها" : kind === "drawer" ? "تم ربط درج الكاشير وحفظه" : "تم ربط ماسح البلوتوث وحفظه");
      setPairMsg(st.error || (kind === "printer"
        ? `متصل فعلياً: «${st.name}» — جرّب «طباعة اختبار» الآن للتأكد من الطباعة.`
        : kind === "drawer"
          ? `متصل فعلياً: «${st.name}» — جرّب «فتح الدرج الآن» بالأسفل للتأكد.`
          : `متصل فعلياً: «${st.name}» — امسح باركوداً وسيصل لحقل الاختبار بالأسفل.`));
      rememberedDevices().then(setRemembered).catch(() => {});
    } catch (e) { setPairMsg(errMsg(e)); }
  }
  const previewState = { ...state, settings: { ...state.settings, ...s } };
  const sampleInv = state.invoices.find((i: Any) => i.type === "store" && !i.cancelled) || {
    id: 0, number: "KH-S-0000", type: "store", customerName: "عميلة (معاينة)", phone: "",
    storeId: state.stores[0]?.id ?? null,
    dueDate: "", createdAt: new Date().toISOString(), subtotal: 300, discount: 0, taxAmount: 0, total: 300,
    paid: 0, remaining: 300, barcode: "KH000000", trackingToken: "preview-token",
    payload: { measurements: { length: "56", width: "24", shoulder: "15", sleeveLength: "24", sleeveOpening: "8" },
      fabricName: "كريب ملكي", fabricColor: "أسود", basePrice: 300, modelPrice: 300, veilPrice: 0,
      veil: true, veilType: "طرحة طرفية", buttons: true, kloshChoice: "نص كلوش", cloosh: "نص كلوش",
      modelSnapshot: { name: "موديل معاينة", sku: "KH-01" }, notes: "ملاحظة معاينة" },
  };
  const tabs: [string, string, string][] = [
    ["sounds", "الأصوات", "صوت ماكينة التطريز في الافتتاحية وأصوات الإشعارات وحجمها"],
    ["background", "محرك الخلفية", "إذن الإشعارات والتنبيه المجدول واستثناء البطارية وحالة النسخة الأصلية"],
    ["business", "بيانات المنشأة", "الاسم والجوال والعنوان والعملة"],
    ["invoice", "إعدادات الفاتورة", "عناصر الفاتورة وألوانها ومعاينتها"],
    ["forms", "نماذج الفواتير", "خانات التسجيل وإلزاميتها وترتيبها"],
    ["print", "حجم الفاتورة والطباعة", "مقاسات الورق والهوامش"],
    ["scanner", "الماسح الضوئي", "الكاميرا والماسح الخارجي وصوت المسح"],
    ["devices", "الأجهزة المتصلة", "الطابعات والماسحات ودرج الكاشير والبلوتوث"],
    ["tax", "الضريبة وZATCA", "الضريبة والرقم الضريبي والتجهيز"],
    ["ops", "التشغيل", "إشعار التأخير وواتساب والأنواع الجاهزة"],
    ["users", "المستخدمون والصلاحيات", "الموظفون وكلمات مرورهم"],
    ["branches", "الفروع", "الفروع والجلسات والأجهزة"],
    ["salla", "ربط متاجر سلة", "كل متجر يربط سلة بنفسه وطلباته تتسجل فواتيرها وحدها"],
    ["backup", "Gmail والنسخ الاحتياطي", "الربط والتصدير والاستعادة"],
    ["audit", "سجل النشاط", "كل عملية ومن قام بها"],
  ];
  const snd = normalizeSoundCfg(s.soundCfg);
  const setSnd = (patch: Any) => {
    const next = normalizeSoundCfg({ ...snd, ...patch });
    setS({ ...s, soundCfg: next, notificationSound: next.notificationEnabled });
    storeSoundCfg(next); // ينطبق على هذا الجهاز فوراً (المقدمة قبل الدخول)
    return next;
  };
  async function saveSettings(keys: string[]) {
    const payload: Any = {};
    for (const k of keys) payload[k] = s[k];
    await run(async () => { await api.saveSettings({ actorId: user.id, settings: payload }); await c.refresh(); }, "تم حفظ الإعدادات");
  }
  const toggle = (label: string, key: string, hint?: string) => (
    <label className="!mb-0 flex items-center justify-between gap-3 bg-white border border-[#DCE4DE] rounded-xl px-4 py-3 cursor-pointer">
      <span><span className="font-bold text-[15px] text-[#0E1F18]">{label}</span>{hint && <span className="block text-xs text-[#68766D] font-normal">{hint}</span>}</span>
      <input type="checkbox" aria-label={label} className="!w-6 !h-6 accent-[#0B5C46]" checked={!!s[key]} onChange={(e) => set(key, e.target.checked)} />
    </label>
  );
  const toggleObj = (label: string, obj: Any, setter: (k: string, v: Any) => void, key: string, hint?: string) => (
    <label className="!mb-0 flex items-center justify-between gap-3 bg-white border border-[#DCE4DE] rounded-xl px-4 py-3 cursor-pointer">
      <span><span className="font-bold text-[15px] text-[#0E1F18]">{label}</span>{hint && <span className="block text-xs text-[#68766D] font-normal">{hint}</span>}</span>
      <input type="checkbox" aria-label={label} className="!w-6 !h-6 accent-[#0B5C46]" checked={!!obj[key]} onChange={(e) => setter(key, e.target.checked)} />
    </label>
  );
  return (
    <div>
      {tab === null ? (<>
        <SectionHead title="إعدادات النظام" sub="اختر خانة وستفتح شاشة كاملة لحالها، ولا تظهر بقية الخانات إلا بالرجوع" />
        <AppLinkCard toast={c.toast} />
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {tabs.map(([v, l, desc]) => (
            <button key={v} type="button" aria-label={`فتح إعدادات ${l}`}
              onClick={() => { setTab(v); window.scrollTo({ top: 0 }); }}
              className={v === "sounds"
                ? "rounded-3xl shadow-xl p-5 text-right text-white cursor-pointer"
                : "card3d p-5 text-right cursor-pointer"}
              style={v === "sounds" ? { background: "linear-gradient(160deg,#16302A,#0E1F18 65%)" } : undefined}>
              <span className="flex items-center gap-2.5">
                <span className={`w-11 h-11 rounded-2xl grid place-items-center shrink-0 ${v === "sounds" ? "bg-white/10 text-[#BFD9CC] border border-[#0B5C46]/50" : "bg-[#0E1F18] text-[#BFD9CC]"}`}>
                  {v === "sounds" ? <Music4 size={21} /> : v === "background" ? <BellRing size={21} /> : <SettingsIcon size={20} />}
                </span>
                <span className="font-bold text-lg">{l}</span>
              </span>
              <span className={`block text-sm mt-2 ${v === "sounds" ? "text-white/65" : "text-[#68766D]"}`}>{desc}</span>
            </button>
          ))}
        </div>
      </>) : (
        <div className="flex items-center gap-3 mb-4">
          <button type="button" className="btn btn-ghost !min-h-[44px] !px-3.5 shrink-0" aria-label="رجوع لخانات الإعدادات"
            onClick={() => { stopIntroSound(); setIntroPlaying(false); setTab(null); window.scrollTo({ top: 0 }); }}>رجوع</button>
          <h2 className="font-bold text-2xl truncate">{tabs.find(([v]) => v === tab)?.[1] || "الإعدادات"}</h2>
        </div>
      )}
      <Err error={error} />

      {tab === "background" && <BackgroundEnginePanel toast={c.toast} />}

      {tab === "business" && (
        <section className="card3d p-5">
          <div className="flex justify-center mb-4">{s.invoiceLogoUrl
            ? <img src={s.invoiceLogoUrl} alt="لوقو المنشأة" className="max-h-24 w-auto max-w-[240px] object-contain" />
            : <Logo size={64} />}</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="اسم المنشأة"><input aria-label="اسم المنشأة" value={s.businessName || ""} onChange={(e) => set("businessName", e.target.value)} /></Field>
            <Field label="رقم الجوال"><input aria-label="رقم الجوال" inputMode="tel" dir="ltr" className="text-left" value={s.phone || ""} onChange={(e) => set("phone", e.target.value)} /></Field>
            <Field label="العنوان"><input aria-label="العنوان" value={s.address || ""} onChange={(e) => set("address", e.target.value)} /></Field>
            <Field label="الموقع الإلكتروني"><input aria-label="الموقع" dir="ltr" className="text-left" value={s.website || ""} onChange={(e) => set("website", e.target.value)} /></Field>
            <Field label="العملة"><input aria-label="العملة" value={s.currency || ""} onChange={(e) => set("currency", e.target.value)} /></Field>
          </div>
          <div className="mt-3"><Field label="نص أسفل الفاتورة"><input aria-label="نص أسفل الفاتورة" value={s.footerText || ""} onChange={(e) => set("footerText", e.target.value)} /></Field></div>
          {toggle("إظهار المبلغ المتبقي في رابط متابعة العميل", "showRemainingInTracking")}
          <button type="button" className="btn btn-ink w-full mt-4" disabled={busy}
            onClick={() => saveSettings(["businessName", "phone", "address", "website", "currency", "footerText", "showRemainingInTracking"])}>
            حفظ بيانات المنشأة
          </button>
        </section>
      )}

      {tab === "invoice" && (
        <div className="grid xl:grid-cols-2 gap-4 items-start">
          <section className="card3d p-5 space-y-4">
            <h3 className="font-bold text-lg flex items-center gap-2"><ReceiptText size={20} className="text-[#0B5C46]" /> إعدادات الفاتورة</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="اسم المنشأة على الفاتورة"><input aria-label="اسم المنشأة على الفاتورة" value={s.businessName || ""} onChange={(e) => set("businessName", e.target.value)} /></Field>
              <Field label="رقم الجوال"><input aria-label="جوال الفاتورة" inputMode="tel" dir="ltr" className="text-left" value={s.phone || ""} onChange={(e) => set("phone", e.target.value)} /></Field>
              <Field label="العنوان"><input aria-label="عنوان الفاتورة" value={s.address || ""} onChange={(e) => set("address", e.target.value)} /></Field>
              <Field label="الموقع الإلكتروني"><input aria-label="موقع الفاتورة" dir="ltr" className="text-left" value={s.website || ""} onChange={(e) => set("website", e.target.value)} /></Field>
              <Field label="الرقم الضريبي"><input aria-label="الرقم الضريبي على الفاتورة" dir="ltr" className="text-left" value={s.vatNumber || ""} onChange={(e) => set("vatNumber", e.target.value)} /></Field>
              <Field label="حجم خط الفاتورة %"><input aria-label="حجم خط الفاتورة" type="text" inputMode="decimal" min="70" max="150" step="5" value={inv.fontScale ?? 100} onChange={(e) => setInv("fontScale", Number(e.target.value))} /></Field>
              <Field label="عدد النسخ عند الطباعة"><input aria-label="عدد نسخ الفاتورة" type="text" inputMode="numeric" dir="ltr" min="1" max="5" value={inv.copies ?? 1} onChange={(e) => setInv("copies", Math.max(1, Math.min(5, Number(e.target.value) || 1)))} /></Field>
            </div>
            <Field label="نص أسفل الفاتورة"><input aria-label="نص أسفل الفاتورة" value={s.footerText || ""} onChange={(e) => set("footerText", e.target.value)} /></Field>
            <div className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-3.5">
              <h4 className="font-bold mb-1">لوقو الفاتورة</h4>
              <p className="text-xs text-[#68766D] mb-2.5">ارفع لوقو منشأتك فيظهر أعلى كل فاتورة مطبوعة (تفصيل، تعديلات، مصممات، جملة، وطابعة البلوتوث) بدل شعار KH الافتراضي. يُحفظ فوراً على الجهاز ويعمل دون نت، ويُزامَن تلقائياً.</p>
              <div className="flex flex-wrap items-center gap-3">
                <div className="bg-white border border-[#DCE4DE] rounded-2xl px-4 py-3 grid place-items-center min-w-[132px] min-h-[76px]">
                  {s.invoiceLogoUrl
                    ? <img src={s.invoiceLogoUrl} alt="معاينة لوقو الفاتورة" className="max-h-16 w-auto max-w-[180px] object-contain" />
                    : <Logo size={44} />}
                </div>
                <div className="flex-1 min-w-[180px] space-y-2">
                  <ImagePicker label={s.invoiceLogoUrl ? "استبدال لوقو الفاتورة" : "رفع لوقو الفاتورة"} url={null} busy={logoBusy} contain
                    onPick={async (file) => {
                      setLogoBusy(true);
                      try {
                        const up = await fileToUpload(api, user.id, file);
                        setS((x: Any) => ({ ...x, invoiceLogoBlob: up.key, invoiceLogoUrl: up.url }));
                        await api.saveSettings({ actorId: user.id, settings: { invoiceLogoBlob: up.key, invoiceLogoUrl: up.url } });
                        c.toast("تم حفظ لوقو الفاتورة — يظهر الآن في كل الفواتير المطبوعة");
                      } catch (e) { c.toast(errMsg(e)); }
                      setLogoBusy(false);
                    }} />
                  {s.invoiceLogoUrl && (
                    <button type="button" className="btn btn-danger w-full !min-h-[42px]" disabled={logoBusy}
                      onClick={async () => {
                        setLogoBusy(true);
                        setS((x: Any) => ({ ...x, invoiceLogoBlob: "", invoiceLogoUrl: null }));
                        await api.saveSettings({ actorId: user.id, settings: { invoiceLogoBlob: "", invoiceLogoUrl: null } });
                        c.toast("حُذف اللوقو — عاد شعار KH الافتراضي على الفواتير");
                        setLogoBusy(false);
                      }}>حذف اللوقو والرجوع لشعار KH</button>
                  )}
                </div>
              </div>
            </div>
            <div>
              <h4 className="font-bold mb-2">إظهار / إخفاء عناصر الفاتورة</h4>
              <div className="grid sm:grid-cols-2 gap-2">
                {toggleObj("اللوقو أعلى الفاتورة", inv, setInv, "showLogo")}
                {toggleObj("رقم جوال المنشأة", inv, setInv, "showPhone")}
                {toggleObj("العنوان", inv, setInv, "showAddress")}
                {toggleObj("الموقع الإلكتروني", inv, setInv, "showWebsite")}
                {toggleObj("الرقم الضريبي", inv, setInv, "showTaxNumber", "يظهر عند تفعيل الضريبة")}
                {toggleObj("الباركود", inv, setInv, "showBarcode")}
                {toggleObj("رمز QR للمتابعة", inv, setInv, "showQr")}
                {toggleObj("المقاسات", inv, setInv, "showMeasurements")}
                {toggleObj("الإضافات", inv, setInv, "showAdditions")}
                {toggleObj("صورة الموديل (المصممات)", inv, setInv, "showModelImage")}
                {toggleObj("جوال العميلة", inv, setInv, "showCustomerPhone")}
                {toggleObj("موعد التسليم", inv, setInv, "showDueDate")}
                {toggleObj("تفاصيل الدفع (المدفوع)", inv, setInv, "showPayment")}
                {toggleObj("المبلغ المتبقي", inv, setInv, "showRemaining")}
                {toggleObj("الملاحظات", inv, setInv, "showNotes")}
              </div>
            </div>
            <div>
              <h4 className="font-bold mb-2">ترتيب أقسام الفاتورة</h4>
              <ul className="space-y-2">
                {(inv.fieldOrder || []).map((k: string, i: number) => {
                  const labels: Any = { customer: "بيانات العميلة", details: "المقاسات والتفاصيل", items: "البنود والإضافات", totals: "الإجمالي والدفع", barcode: "الباركود وQR" };
                  const move = (dir: number) => {
                    const arr = [...inv.fieldOrder]; const j = i + dir;
                    if (j < 0 || j >= arr.length) return;
                    [arr[i], arr[j]] = [arr[j], arr[i]]; setInv("fieldOrder", arr);
                  };
                  return (
                    <li key={k} className="flex items-center justify-between bg-white border border-[#DCE4DE] rounded-xl px-4 py-2">
                      <span className="font-semibold">{i + 1}. {labels[k] || k}</span>
                      <span className="flex gap-1">
                        <button type="button" aria-label={`رفع ${labels[k]}`} className="w-10 h-10 grid place-items-center rounded-lg bg-[#FFFFFF] border border-[#DCE4DE]" onClick={() => move(-1)}><ArrowUp size={16} /></button>
                        <button type="button" aria-label={`إنزال ${labels[k]}`} className="w-10 h-10 grid place-items-center rounded-lg bg-[#FFFFFF] border border-[#DCE4DE]" onClick={() => move(1)}><ArrowDown size={16} /></button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div>
              <h4 className="font-bold mb-2">عند حفظ الفاتورة</h4>
              <div className="grid gap-2">
                {toggleObj("طباعة تلقائية — فواتير التفصيل", inv, setInv, "autoPrintTailoring")}
                {toggleObj("طباعة تلقائية — فواتير التعديلات", inv, setInv, "autoPrintAlteration")}
                {toggleObj("طباعة تلقائية — فواتير المصممات", inv, setInv, "autoPrintStore")}
                {toggleObj("سؤال إرسال واتساب بعد الحفظ (عميلات المشغل)", inv, setInv, "whatsappPrompt")}
              </div>
            </div>
            <div>
              <h4 className="font-bold mb-1">ألوان علامات الفاتورة للخياط</h4>
              <p className="text-xs text-[#68766D] mb-2">علامات لونية بجانب المقاسات في الفاتورة المطبوعة فقط، عمودية تحت بعضها (طرحة ثم طقطق ثم كلوش) حتى يفهم الخياط دون قراءة العربية: طرفية أخضر، سادة أحمر، بطقطق أزرق، بدون طقطق بنفسجي، والكلوش بلونه الخاص. بدون طرحة = بلا لون دائماً. عدّل أي لون وينطبق فوراً على الفاتورة المطبوعة.</p>
              <div className="grid grid-cols-2 gap-2">
                {([["veilEdge", "طرحة طرفية"], ["veilPlain", "طرحة سادة"], ["buttonsYes", "بطقطق"], ["buttonsNo", "بدون طقطق"], ["klosh", "علامة الكلوش"]] as [string, string][]).map(([k, label]) => (
                  <label key={k} className="!mb-0 flex items-center gap-2 bg-white border border-[#DCE4DE] rounded-xl px-3 py-2 cursor-pointer">
                    <input type="color" aria-label={`لون ${label}`} className="!w-10 !h-10 !p-0 !border-0 shrink-0"
                      value={inv.colors?.[k] || "#000000"}
                      onChange={(e) => setInv("colors", { ...(inv.colors || {}), [k]: e.target.value.toUpperCase() })} />
                    <span className="font-bold text-sm">{label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <h4 className="font-bold mb-1">مقاسات القصّة / الكلوش</h4>
              <p className="text-xs text-[#68766D] mb-2">تظهر بجانب كل قصّة في تسجيل المتاجر والفاتورة والطباعة: ستريت — 18، ربع كلوش — 20، نص كلوش — 22، كلوش كامل — 26. اترك الخانة فارغة لإخفاء الرقم.</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {KLOSH_OPTIONS.map((k) => (
                  <Field key={k} label={k}>
                    <input aria-label={`مقاس ${k}`} type="text" min="0" step="any" inputMode="decimal" placeholder="بدون رقم"
                      value={inv.kloshSizes?.[k] || ""}
                      onChange={(e) => {
                        const v = e.target.value.trim();
                        const next = { ...(inv.kloshSizes || {}) };
                        next[k] = v === "" ? 0 : Number(v); // صفر = إخفاء الرقم صراحة
                        setInv("kloshSizes", next);
                      }} />
                  </Field>
                ))}
              </div>
            </div>
            <button type="button" className="btn btn-ink w-full" disabled={busy}
              onClick={() => saveSettings(["businessName", "phone", "address", "website", "vatNumber", "footerText", "invoice"])}>
              حفظ إعدادات الفاتورة
            </button>
          </section>
          <section className="card3d p-5">
            <h3 className="font-bold mb-1">معاينة حية للفاتورة</h3>
            <p className="text-xs text-[#68766D] mb-3">تتحدث فوراً مع كل تعديل قبل الحفظ — بمقاس {PAPER_SIZES.find(([v]) => v === sizeForType(previewState.settings, sampleInv.type))?.[1] || ""} ونسخة واحدة للمعاينة.</p>
            <div className="bg-[#EFE9DD] rounded-2xl p-3 overflow-x-auto">
              <InvoicePrint state={previewState} inv={sampleInv} copies={1} />
            </div>
          </section>
        </div>
      )}


      {tab === "forms" && (() => {
        const all = s.formCfg || {};
        const cfg = { hidden: [], required: [], order: [], custom: [], ...(all[formType] || {}) };
        const put = (next: Any) => set("formCfg", { ...all, [formType]: { ...cfg, ...next } });
        const flip = (list: string, key: string) => {
          const arr: string[] = cfg[list] || [];
          put({ [list]: arr.includes(key) ? arr.filter((x) => x !== key) : [...arr, key] });
        };
        const move = (key: string, dir: number) => {
          const keys = orderedFields(formType, cfg).map(([k]) => k);
          const i = keys.indexOf(key); const j = i + dir;
          if (j < 0 || j >= keys.length) return;
          [keys[i], keys[j]] = [keys[j]!, keys[i]!];
          put({ order: keys });
        };
        return (
        <div className="card3d p-4 space-y-4">
          <div>
            <h3 className="font-bold text-lg">تخصيص نموذج تسجيل الفاتورة</h3>
            <p className="text-sm text-[#68766D]">فعّل أو أوقف أي خانة، واجعلها إلزامية، ورتّبها، وأضف خانات مخصصة — ينطبق فوراً على الفواتير الجديدة والطباعة، والفواتير القديمة تحتفظ بقيمها.</p>
          </div>
          <div className="flex gap-2 flex-wrap">
            {[["store", "فاتورة المتجر"], ["alteration", "فاتورة التعديلات"], ["tailoring", "فاتورة الطلبات (تفصيل)"]].map(([v, l]) => (
              <button key={v} type="button" className={`chip ${formType === v ? "on" : ""}`} onClick={() => setFormType(v!)}>{l}</button>
            ))}
          </div>
          <div className="space-y-2">
            {orderedFields(formType, cfg).map(([key, label]) => (
              <div key={key} className="flex items-center gap-2 bg-white border border-[#DCE4DE] rounded-xl px-3 py-2.5">
                <span className="font-bold flex-1">{label}</span>
                <button type="button" aria-label={`رفع ${label}`} className="btn btn-ghost !min-h-[38px] !px-2.5" onClick={() => move(key, -1)}>↑</button>
                <button type="button" aria-label={`خفض ${label}`} className="btn btn-ghost !min-h-[38px] !px-2.5" onClick={() => move(key, 1)}>↓</button>
                <label className="!mb-0 flex items-center gap-1.5 text-sm font-semibold cursor-pointer">
                  <input type="checkbox" aria-label={`إظهار ${label}`} className="!w-5 !h-5 accent-[#0B5C46]"
                    checked={!(cfg.hidden || []).includes(key)} onChange={() => flip("hidden", key)} /> تظهر
                </label>
                <label className="!mb-0 flex items-center gap-1.5 text-sm font-semibold cursor-pointer">
                  <input type="checkbox" aria-label={`إلزامية ${label}`} className="!w-5 !h-5 accent-[#0B5C46]"
                    checked={(cfg.required || []).includes(key)} onChange={() => flip("required", key)} /> إلزامية
                </label>
              </div>
            ))}
          </div>
          <div>
            <h4 className="font-bold mb-2">خانات مخصصة</h4>
            <div className="space-y-2">
              {(cfg.custom || []).map((f: Any, i: number) => (
                <div key={f.id} className="grid sm:grid-cols-[1fr_130px_1fr_110px_auto] gap-2 items-end bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl p-3">
                  <Field label="اسم الخانة"><input aria-label="اسم الخانة المخصصة" value={f.label}
                    onChange={(e) => put({ custom: cfg.custom.map((x: Any, j: number) => j === i ? { ...x, label: e.target.value } : x) })} /></Field>
                  <Field label="النوع"><select aria-label="نوع الخانة" value={f.kind}
                    onChange={(e) => put({ custom: cfg.custom.map((x: Any, j: number) => j === i ? { ...x, kind: e.target.value } : x) })}>
                    <option value="text">نص</option><option value="number">رقم</option><option value="choice">اختيارات</option></select></Field>
                  <Field label="الاختيارات (سطر لكل خيار)"><textarea aria-label="اختيارات الخانة" rows={2} value={(f.options || []).join("\n")}
                    onChange={(e) => put({ custom: cfg.custom.map((x: Any, j: number) => j === i ? { ...x, options: e.target.value.split("\n").map((y: string) => y.trim()).filter(Boolean) } : x) })} /></Field>
                  <Field label="أثر السعر"><input aria-label="أثر سعر الخانة" type="text" inputMode="decimal" step="any" value={f.price || ""}
                    onChange={(e) => put({ custom: cfg.custom.map((x: Any, j: number) => j === i ? { ...x, price: Number(e.target.value) || 0 } : x) })} /></Field>
                  <button type="button" className="btn btn-danger !min-h-[44px]" onClick={() => put({ custom: cfg.custom.filter((_: Any, j: number) => j !== i) })}>حذف</button>
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-ghost mt-3" onClick={() => put({ custom: [...(cfg.custom || []),
              { id: `cf-${Date.now()}`, label: "خانة جديدة", kind: "choice", options: ["نعم", "لا"], price: 0, required: false }] })}>
              + إضافة خانة مخصصة</button>
          </div>
          <p className="text-xs text-[#68766D]">ألوان الطرحة والأزرار وأسعارها من «إعدادات الفاتورة»، وأنواع التعديلات الجاهزة من «التشغيل والتنبيهات».</p>
          <button type="button" className="btn btn-ink" onClick={() => saveSettings(["formCfg"])}>حفظ نموذج الفاتورة</button>
        </div>);
      })()}

      {tab === "print" && (
        <div className="grid xl:grid-cols-2 gap-4 items-start">
          <section className="card3d p-5 space-y-4">
            <h3 className="font-bold text-lg flex items-center gap-2"><Printer size={20} className="text-[#0B5C46]" /> حجم الفاتورة والطباعة</h3>
            <div>
              <label>المقاس الافتراضي العام</label>
              <div className="flex flex-wrap gap-2">
                {PAPER_SIZES.map(([v, l]) => (
                  <button key={v} type="button" className={`chip ${prn.size === v ? "on" : ""}`} onClick={() => setPrn("size", v)}>{l}</button>
                ))}
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              {([["sizeTailoring", "مقاس فواتير التفصيل"], ["sizeAlteration", "مقاس فواتير التعديلات"], ["sizeStore", "مقاس فواتير المصممات"]] as [string, string][]).map(([k, l]) => (
                <Field key={k} label={l}>
                  <select aria-label={l} value={prn[k] || ""} onChange={(e) => setPrn(k, e.target.value)}>
                    <option value="">المقاس العام</option>
                    {PAPER_SIZES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </select>
                </Field>
              ))}
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="عرض المقاس المخصص (مم)"><input aria-label="عرض المقاس المخصص" type="text" inputMode="decimal" min="40" max="300" value={prn.customWidthMm ?? 80} onChange={(e) => setPrn("customWidthMm", Number(e.target.value))} /></Field>
              <Field label="طول المقاس المخصص (مم، 0 = تلقائي)"><input aria-label="طول المقاس المخصص" type="text" inputMode="decimal" min="0" max="1000" value={prn.customHeightMm ?? 0} onChange={(e) => setPrn("customHeightMm", Number(e.target.value))} /></Field>
              <Field label="الهوامش (مم)"><input aria-label="هوامش الطباعة" type="text" inputMode="decimal" min="0" max="25" step="0.5" value={prn.marginMm ?? 4} onChange={(e) => setPrn("marginMm", Number(e.target.value))} /></Field>
            </div>
            <p className="text-sm text-[#4A5A51] bg-[#FFFFFF] rounded-xl p-3">
              الطباعة تستخدم المقاس المحفوظ افتراضياً لكل نوع فاتورة، ويمكن تغيير المقاس لحظياً من شاشة معاينة الطباعة دون تغيير الإعداد.
              الطابعة الافتراضية تُعيَّن من قسم «الأجهزة المتصلة».
            </p>
            <button type="button" className="btn btn-ink w-full" disabled={busy}
              onClick={() => saveSettings(["print", "printSize"])}>حفظ حجم الفاتورة والطباعة</button>
            <button type="button" className="btn btn-gold w-full" disabled={busy} onClick={async () => {
              // معاينة فاتورة متجر: بلوتوث صامت فقط، بلا نافذة نظام
              if (!(await ensurePrinterConnected(state.settings))) {
                c.toast("اربط طابعة البلوتوث مرة واحدة من «الأجهزة المتصلة»، وبعدها تُطبع صامتاً تلقائياً");
                setTab("devices");
                return;
              }
              await run(async () => {
                await printViaBluetooth(await escposForInvoice(previewState, sampleInv, prn.size, prn.customWidthMm));
              }, "طُبعت المعاينة على طابعة البلوتوث");
            }}>
              <Printer size={18} /> طباعة المعاينة على طابعة البلوتوث
            </button>
          </section>
          <section className="card3d p-5">
            <h3 className="font-bold mb-1">معاينة بالمقاس المختار</h3>
            <p className="text-xs text-[#68766D] mb-3">{PAPER_SIZES.find(([v]) => v === prn.size)?.[1]}{prn.size === "custom" ? ` — ${prn.customWidthMm}×${prn.customHeightMm || "تلقائي"} مم` : ""} · هوامش {prn.marginMm} مم</p>
            <div className="bg-[#EFE9DD] rounded-2xl p-3 overflow-x-auto">
              <InvoicePrint state={previewState} inv={sampleInv} size={prn.size} copies={1} />
            </div>
          </section>
        </div>
      )}

      {tab === "scanner" && (
        <section className="card3d p-5 space-y-4">
          <h3 className="font-bold text-lg flex items-center gap-2"><ScanBarcode size={20} className="text-[#0B5C46]" /> إعدادات الماسح الضوئي</h3>
          <div className="grid sm:grid-cols-2 gap-2">
            {toggleObj("المسح بكاميرا الجوال", scn, setScn, "cameraEnabled")}
            {toggleObj("ماسح USB / Bluetooth (لوحة مفاتيح)", scn, setScn, "wedgeEnabled", "يعمل من أي مكان في التطبيق: المسح يسلّم الطلب فوراً دون تأكيد")}
            {toggleObj("صوت تنبيه عند نجاح المسح", scn, setScn, "beep")}
            {toggleObj("اهتزاز عند نجاح المسح", scn, setScn, "vibrate")}
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="مفتاح إنهاء المسح (Suffix)">
              <select aria-label="مفتاح إنهاء المسح" value={scn.suffix || "enter"} onChange={(e) => setScn("suffix", e.target.value)}>
                <option value="enter">Enter</option><option value="tab">Tab</option><option value="none">بدون — بحث يدوي</option>
              </select>
            </Field>
            <Field label="الكاميرا المفضلة">
              <select aria-label="الكاميرا المفضلة" value={scn.preferredCamera || "environment"} onChange={(e) => setScn("preferredCamera", e.target.value)}>
                <option value="environment">الخلفية</option><option value="user">الأمامية</option>
              </select>
            </Field>
            <Field label="عتبة سرعة الماسح (مللي ثانية/حرف)">
              <input aria-label="عتبة سرعة الماسح" type="text" inputMode="numeric" dir="ltr" min="5" max="300" value={scn.speedThresholdMs ?? 50}
                onChange={(e) => setScn("speedThresholdMs", Number(e.target.value))} />
            </Field>
          </div>
          <p className="text-xs text-[#68766D]">الإدخال الأسرع من العتبة يُعرَف كماسح، والأبطأ ككتابة يدوية. المسح بالماسح أو الكاميرا يحوّل الطلب إلى «تم التسليم» فوراً دون خطوة تأكيد، من أي قسم في التطبيق.</p>
          <button type="button" className="btn btn-ink w-full" disabled={busy}
            onClick={() => saveSettings(["scanner"])}>حفظ إعدادات الماسح</button>
          <div className="stitch pt-4">
            <h4 className="font-bold">اختبار الماسح</h4>
            <p className="text-sm text-[#68766D] mt-1">امسح أي باركود فاتورة هنا أو اكتبه — يظهر الكود والنتيجة <b>دون تغيير حالة الطلب</b>.</p>
            <form className="flex gap-2 mt-3" onSubmit={async (e) => {
              e.preventDefault();
              if (!testCode.trim()) { setTestMsg("امسح أو اكتب رمزاً أولاً"); return; }
              const t = testKeysRef.current;
              const avg = t.length >= 3 ? Math.round(((t[t.length - 1] ?? 0) - (t[0] ?? 0)) / (t.length - 1)) : null;
              const source = avg !== null && avg <= (Number(scn.speedThresholdMs) || 50) ? "ماسح USB/Bluetooth" : "إدخال يدوي/بطيء";
              try {
                const r = await api.scanBarcode({ actorId: user.id, code: testCode.trim() });
                setTestResult(r); scanFeedback(scn);
                setTestMsg(`الكود: ${testCode.trim()} · المصدر: ${source}${avg !== null ? ` (${avg}ms/حرف)` : ""} · لم تتغير حالة الطلب`);
              } catch (err) {
                setTestResult(null);
                setTestMsg(`الكود: ${testCode.trim()} · المصدر: ${source} · ${errMsg(err)}`);
              }
              testKeysRef.current = [];
            }}>
              <input {...FIELDS.scanBarcode.code} data-scan-test="1" aria-label="حقل اختبار الماسح" placeholder="امسح الباركود هنا للاختبار…" value={testCode}
                onChange={(e) => setTestCode(e.target.value)}
                onKeyDown={(e) => { if (e.key.length === 1) testKeysRef.current = [...testKeysRef.current.slice(-24), Date.now()]; }} />
              <button type="submit" className="btn btn-gold shrink-0">اختبار</button>
            </form>
            {testMsg && <p role="status" className="mt-3 bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-3 py-2.5 text-sm font-semibold">{testMsg}</p>}
            {testResult?.invoice && (
              <p className="mt-2 text-sm">الطلب: <b>{testResult.invoice.customerName}</b> · <span className="num">{testResult.invoice.number}</span> ·
                الخطوة التالية عند المسح الفعلي: <b>{({ deliver: "تم التسليم فوراً دون تأكيد", collect: "تحصيل المتبقي", done: "مكتمل", cancelled: "ملغي" } as Any)[testResult.next] || testResult.next}</b></p>
            )}
          </div>
        </section>
      )}

      {tab === "devices" && (
        <section className="space-y-4">
          <div className="card3d p-5">
            <h3 className="font-bold text-lg flex items-center gap-2"><MonitorSmartphone size={20} className="text-[#0B5C46]" /> الأجهزة المسجلة والجلسات</h3>
            <p className="text-sm text-[#68766D] mt-1">كل تسجيل دخول يُسجَّل كجهاز. الجهاز الحالي مميز، ويمكنك تسمية أي جهاز أو إنهاء جلسته.</p>
            <ul className="divide-y divide-[#E4ECE6] mt-2">
              {state.sessions.slice(0, 20).map((x: Any) => {
                const owner = state.users.find((u: Any) => u.id === x.userId);
                const isCurrent = x.id === c.sessionId;
                return (
                  <li key={x.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">{x.name || deviceLabel(x.device)} {isCurrent && <span className="badge b-gold">الجهاز الحالي</span>}</p>
                        <p className="text-xs text-[#68766D]">{owner?.displayName || ""} · {deviceLabel(x.device)} · بدأت {timeAr(x.createdAt)} · آخر نشاط {timeAr(x.lastSeenAt || x.createdAt)}
                          {isCurrent ? ` · الاتصال الآن: ${typeof navigator !== "undefined" && navigator.onLine ? "متصل" : "غير متصل"}` : ""}</p>
                      </div>
                      <span className={`badge ${x.active ? "b-ok" : "b-dim"}`}>{x.active ? "نشطة" : "منتهية"}</span>
                    </div>
                    <div className="flex gap-2 mt-2">
                      <input {...FIELDS.renameSession.name} aria-label={`اسم الجهاز ${x.name || deviceLabel(x.device)}`} placeholder="اسم الجهاز (مثال: كاشير المحل)"
                        value={renameMap[x.id] ?? x.name ?? ""} onChange={(e) => setRenameMap({ ...renameMap, [x.id]: e.target.value })} />
                      <button type="button" className="btn btn-ghost shrink-0 !min-h-[44px]" disabled={busy} onClick={() =>
                        run(async () => { await api.renameSession({ actorId: user.id, targetSessionId: x.id, name: (renameMap[x.id] ?? x.name ?? "").trim() }); await c.refresh(); }, "تمت تسمية الجهاز")}>
                        تسمية</button>
                      {x.active && !isCurrent && (
                        <button type="button" className="btn btn-danger shrink-0 !min-h-[44px]" disabled={busy} onClick={() =>
                          run(async () => { await api.revokeSession({ actorId: user.id, targetSessionId: x.id }); await c.refresh(); }, "تم إنهاء جلسة الجهاز")}>
                          إنهاء الجلسة</button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="btn btn-danger w-full mt-3" disabled={busy} onClick={() =>
              run(async () => { await api.logout({ actorId: user.id, sessionId: c.sessionId, endOthers: true }); await c.refresh(); }, "تم إنهاء كل الجلسات الأخرى")}>
              إنهاء كل الجلسات الأخرى
            </button>
          </div>

          <div className="card3d p-5">
            <h3 className="font-bold text-lg flex items-center gap-2"><Printer size={20} className="text-[#0B5C46]" /> الطابعات والماسحات</h3>
            <p className="text-sm text-[#68766D] mt-1 leading-relaxed">
              المتصفح لا يستطيع تعداد أجهزة USB/Bluetooth تلقائياً دون إذنك. يمكنك الاقتران عبر WebUSB/WebBluetooth إن دعمها متصفحك،
              أو تسجيل الجهاز يدوياً باسمه ونوعه وتعيينه افتراضياً. لا ندّعي اتصالاً فعلياً لجهاز مسجل يدوياً — يتحقق الاتصال عند الاستخدام.
            </p>
            {!bluetoothSupported() && (
              <p role="alert" className="mt-3 bg-[#fdf3e3] text-[#8a5a12] rounded-xl px-4 py-3 text-sm font-semibold leading-relaxed">
                {bluetoothCapabilityNote()}
              </p>
            )}
            <div className="grid sm:grid-cols-2 gap-3 mt-4">
              {(["printer", "scanner"] as const).map((kind) => {
                const st = btState[kind];
                const isPrinter = kind === "printer";
                return (
                  <div key={kind} className="bg-white border border-[#DCE4DE] rounded-2xl p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold flex items-center gap-2">
                        {isPrinter ? <Printer size={18} className="text-[#0B5C46]" /> : <ScanBarcode size={18} className="text-[#0B5C46]" />}
                        {isPrinter ? "طابعة بلوتوث" : "ماسح بلوتوث"}
                      </h4>
                      <span className={`badge ${st.connected ? "b-ok" : "b-dim"}`}>{st.connected ? "متصل فعلياً" : "غير متصل"}</span>
                    </div>
                    {st.name && <p className="text-sm mt-2"><b>{st.name}</b>
                      <span className="block text-xs text-[#68766D] num break-all">{st.id}</span>
                      {st.lastConnected && <span className="block text-xs text-[#68766D]">آخر اتصال: {timeAr(st.lastConnected)}</span>}
                      {st.connected && <span className="block text-xs text-[#68766D]">{isPrinter
                        ? (st.writable ? "قناة الطباعة (كتابة GATT) جاهزة" : "لا قناة كتابة للطباعة في هذا الجهاز")
                        : (st.notify ? "قناة إشعارات المسح جاهزة" : "لا إشعارات BLE — جرّب وضع HID من إعدادات النظام")}</span>}
                    </p>}
                    {st.error && <p className="text-sm text-[#B3402E] mt-2 leading-relaxed">{st.error}</p>}
                    <div className="flex flex-wrap gap-2 mt-3">
                      <button type="button" className="btn btn-ink !min-h-[44px]" disabled={!bluetoothSupported() || busy}
                        onClick={() => pairBt(kind)}>
                        <Bluetooth size={17} /> {isPrinter ? "ربط طابعة بلوتوث" : "ربط ماسح بلوتوث"}
                      </button>
                      {st.connected && (
                        <button type="button" className="btn btn-danger !min-h-[44px]" onClick={() => disconnectBluetooth(kind)}>قطع الاتصال</button>
                      )}
                      {isPrinter && st.connected && st.writable && (
                        <button type="button" className="btn btn-gold !min-h-[44px]" disabled={busy} onClick={() =>
                          run(async () => { await printViaBluetooth(escposTestReceipt(s.businessName)); },
                            "أُرسلت طباعة الاختبار إلى الطابعة — تأكد من خروج الورقة")}>
                          <Printer size={17} /> طباعة اختبار
                        </button>
                      )}
                    </div>
                    {isPrinter && <p className="text-xs text-[#68766D] mt-2">اربطها مرة واحدة هنا فقط: تُحفظ على هذا الجهاز وتصبح هدف طباعة فواتير المتجر تلقائياً وصامتاً (ESC/POS نقطي حتى تظهر العربية صحيحة)، وتُعاد وصلتها وحدها عند فتح التطبيق وعند كل طباعة — بلا نافذة طباعة نظام أبداً.{!st.connected && savedPrinterName() ? ` الطابعة المحفوظة: «${savedPrinterName()}» — شغّلها واجعلها قريبة وستتصل تلقائياً عند الطباعة.` : ""}</p>}
                    {!isPrinter && <p className="text-xs text-[#68766D] mt-2">الماسحات التي تعمل كلوحة مفاتيح HID (الأغلب) تُقترن من إعدادات نظام الجهاز، وبعدها يكفي ضرب باركود الفاتورة بالماسح من أي قسم في التطبيق فيتحول الطلب إلى «تم التسليم» فوراً دون تأكيد.</p>}
                  </div>
                );
              })}
            </div>
            <div className="bg-white border border-[#DCE4DE] rounded-2xl p-4 mt-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold flex items-center gap-2"><Banknote size={19} className="text-[#0B5C46]" /> درج الكاشير</h4>
                <span className={`badge ${drawer.openOnPrint ? "b-ok" : "b-dim"}`}>
                  {drawer.openOnPrint ? "يفتح عند طباعة الفاتورة" : "لا يفتح عند الطباعة"}
                </span>
              </div>
              <p className="text-sm text-[#68766D] mt-1.5 leading-relaxed">
                وصّل الدرج بالجهاز بإحدى طريقتين: بسلك الدرج في الطابعة الحرارية (الأغلب — يُفتح بأمر عبر الطابعة)،
                أو درج بلوتوث مستقل تربطه هنا مرة واحدة ويُعاد وصله تلقائياً. ثم حدّد هل يفتح الدرج عند طباعة الفاتورة أو لا.
              </p>
              <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="طريقة توصيل درج الكاشير">
                <button type="button" aria-pressed={drawer.mode !== "bluetooth"}
                  className={`chip ${drawer.mode !== "bluetooth" ? "on" : ""}`}
                  onClick={() => updateDrawer({ mode: "printer" })}>موصول بالطابعة (سلك الدرج)</button>
                <button type="button" aria-pressed={drawer.mode === "bluetooth"}
                  className={`chip ${drawer.mode === "bluetooth" ? "on" : ""}`}
                  onClick={() => updateDrawer({ mode: "bluetooth" })}>بلوتوث مستقل</button>
              </div>
              {drawer.mode === "bluetooth" && (
                <div className="mt-3 bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-sm">درج بلوتوث</p>
                    <span className={`badge ${btState.drawer.connected ? "b-ok" : "b-dim"}`}>{btState.drawer.connected ? "متصل فعلياً" : "غير متصل"}</span>
                  </div>
                  {btState.drawer.name && <p className="text-sm mt-1.5"><b>{btState.drawer.name}</b>
                    {btState.drawer.lastConnected && <span className="block text-xs text-[#68766D]">آخر اتصال: {timeAr(btState.drawer.lastConnected)}</span>}</p>}
                  {!btState.drawer.connected && savedDrawerName() && (
                    <p className="text-xs text-[#68766D] mt-1.5">الدرج المحفوظ: «{savedDrawerName()}» — شغّله واجعلها قريباً وسيتصل تلقائياً عند فتحه أو عند الطباعة.</p>
                  )}
                  {btState.drawer.error && <p className="text-sm text-[#B3402E] mt-2 leading-relaxed">{btState.drawer.error}</p>}
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button type="button" className="btn btn-ink !min-h-[44px]" disabled={!bluetoothSupported() || busy}
                      onClick={() => pairBt("drawer")}>
                      <Bluetooth size={17} /> ربط درج الكاشير بلوتوث
                    </button>
                    {btState.drawer.connected && (
                      <button type="button" className="btn btn-danger !min-h-[44px]" onClick={() => disconnectBluetooth("drawer")}>قطع الاتصال</button>
                    )}
                  </div>
                </div>
              )}
              {drawer.mode !== "bluetooth" && (
                <p className="text-xs text-[#68766D] mt-2.5">
                  {btState.printer.connected
                    ? `الطابعة متصلة فعلياً («${btState.printer.name}») — الدرج الموصول بسلكها يُفتح عبرها مباشرة.`
                    : savedPrinterName()
                      ? `الطابعة المحفوظة: «${savedPrinterName()}» — تُعاد وصلتها تلقائياً عند الطباعة ويُفتح الدرج عبرها.`
                      : "اربط طابعة البلوتوث أولاً من خانة الطابعة بالأعلى، ووصّل سلك الدرج في منفذ الدرج خلفها."}
                </p>
              )}
              <div className="grid gap-2 mt-3">
                <label className="!mb-0 flex items-center justify-between gap-3 bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-4 py-3 cursor-pointer">
                  <span>
                    <span className="font-bold text-[15px] text-[#0E1F18]">فتح درج الكاشير عند طباعة الفاتورة</span>
                    <span className="block text-xs text-[#68766D] font-normal">مفعّل: يفتح الدرج تلقائياً مع كل طباعة فاتورة. موقّف: يبقى مغلقاً ولا يفتح إلا بزر «فتح الدرج الآن».</span>
                  </span>
                  <input type="checkbox" aria-label="فتح درج الكاشير عند طباعة الفاتورة" className="!w-6 !h-6 accent-[#0B5C46]"
                    checked={!!drawer.openOnPrint} onChange={(e) => updateDrawer({ openOnPrint: e.target.checked })} />
                </label>
                <Field label="منفذ الدرج (إن لم يفتح جرّب المنفذ الآخر)">
                  <select aria-label="منفذ درج الكاشير" value={String(drawer.pin || 2)}
                    onChange={(e) => updateDrawer({ pin: Number(e.target.value) })}>
                    <option value="2">منفذ 2 (الأغلب)</option>
                    <option value="5">منفذ 5</option>
                  </select>
                </Field>
              </div>
              <button type="button" className="btn btn-gold w-full mt-3" disabled={busy} onClick={async () => {
                setDrawerMsg("");
                try {
                  await openCashDrawer({ ...state.settings, registeredDevices: s.registeredDevices, cashDrawer: drawer });
                  setDrawerMsg("أُرسل أمر فتح الدرج — تأكد أنه فتح فعلياً. إن لم يفتح، جرّب المنفذ الآخر أو تأكد من سلك الدرج في الطابعة.");
                } catch (e) { setDrawerMsg(errMsg(e)); }
              }}>
                <Banknote size={18} /> فتح الدرج الآن (اختبار)
              </button>
              {drawerMsg && <p role="status" className="mt-3 bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-3 py-2.5 text-sm font-semibold">{drawerMsg}</p>}
            </div>
            {remembered.length > 0 && (
              <div className="mt-4">
                <h4 className="font-bold text-sm">أجهزة مقترنة سابقاً يسمح المتصفح بتذكّرها</h4>
                <ul className="mt-2 space-y-2">
                  {remembered.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-3 py-2">
                      <span className="font-semibold text-sm">{d.name}</span>
                      <span className="flex gap-2">
                        <button type="button" className="btn btn-ghost !min-h-[38px]" disabled={busy} onClick={async () => {
                          try { await reconnectRemembered("printer", d.id); setPairMsg(`أُعيد الاتصال بـ«${d.name}» كطابعة.`); }
                          catch (e) { setPairMsg(errMsg(e)); }
                        }}>اتصال كطابعة</button>
                        <button type="button" className="btn btn-ghost !min-h-[38px]" disabled={busy} onClick={async () => {
                          try { await reconnectRemembered("scanner", d.id); setPairMsg(`أُعيد الاتصال بـ«${d.name}» كماسح.`); }
                          catch (e) { setPairMsg(errMsg(e)); }
                        }}>اتصال كماسح</button>
                        <button type="button" className="btn btn-ghost !min-h-[38px]" disabled={busy} onClick={async () => {
                          try { await reconnectRemembered("drawer", d.id); setPairMsg(`أُعيد الاتصال بـ«${d.name}» كدرج كاشير.`); }
                          catch (e) { setPairMsg(errMsg(e)); }
                        }}>اتصال كدرج</button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex flex-wrap gap-2 mt-4">
              <button type="button" className="btn btn-ghost" onClick={async () => {
                const usb = (navigator as Any).usb;
                if (!usb) { setPairMsg("هذا المتصفح لا يدعم WebUSB — سجّل الجهاز يدوياً بالأسفل."); return; }
                try {
                  const dev = await usb.requestDevice({ filters: [] });
                  const name = dev.productName || "جهاز USB";
                  const list = [...(s.registeredDevices || []), { id: `d${Date.now()}`, name, type: "usb_scanner", connection: "webusb", isDefault: false }];
                  setS({ ...s, registeredDevices: list });
                  setPairMsg(`اقترن «${name}» عبر WebUSB وأُضيف للقائمة — اضغط حفظ الأجهزة لتثبيته.`);
                } catch { setPairMsg("لم يتم اختيار جهاز USB أو رُفض الإذن."); }
              }}>اقتران جهاز USB</button>
            </div>
            {pairMsg && <p role="status" className="mt-3 bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl px-3 py-2.5 text-sm font-semibold">{pairMsg}</p>}

            <form className="grid sm:grid-cols-4 gap-2 mt-4" onSubmit={(e) => {
              e.preventDefault();
              if (!deviceForm.name.trim()) { c.toast("اكتب اسم الجهاز أولاً"); return; }
              setS({ ...s, registeredDevices: [...(s.registeredDevices || []),
                { id: `d${Date.now()}`, name: deviceForm.name.trim(), type: deviceForm.type, connection: "manual", isDefault: !!deviceForm.isDefault }] });
              setDeviceForm({ name: "", type: "thermal_printer", isDefault: false });
            }}>
              <input aria-label="اسم الجهاز" placeholder="اسم الجهاز (مثال: طابعة الكاشير)" value={deviceForm.name}
                onChange={(e) => setDeviceForm({ ...deviceForm, name: e.target.value })} />
              <select aria-label="نوع الجهاز" value={deviceForm.type} onChange={(e) => setDeviceForm({ ...deviceForm, type: e.target.value })}>
                <option value="thermal_printer">طابعة حرارية</option>
                <option value="cash_drawer">درج كاشير</option>
                <option value="usb_scanner">ماسح USB</option>
                <option value="bluetooth_scanner">ماسح Bluetooth</option>
                <option value="other">جهاز آخر</option>
              </select>
              <label className="!mb-0 flex items-center gap-2 bg-white border border-[#DCE4DE] rounded-xl px-3 cursor-pointer">
                <input type="checkbox" aria-label="تعيينه افتراضياً" className="!w-5 !h-5 accent-[#0B5C46]" checked={!!deviceForm.isDefault}
                  onChange={(e) => setDeviceForm({ ...deviceForm, isDefault: e.target.checked })} />
                <span className="text-sm font-semibold">افتراضي</span>
              </label>
              <button type="submit" className="btn btn-ink"><Plus size={17} /> إضافة جهاز</button>
            </form>

            {(s.registeredDevices || []).length === 0
              ? <p className="text-sm text-[#68766D] mt-4">لا طابعات أو ماسحات أو أدراج مسجلة بعد.</p>
              : <ul className="divide-y divide-[#E4ECE6] mt-3">
                  {(s.registeredDevices || []).map((d: Any) => {
                    const typeAr: Any = { thermal_printer: "طابعة حرارية", cash_drawer: "درج كاشير", usb_scanner: "ماسح USB", bluetooth_scanner: "ماسح Bluetooth", other: "جهاز آخر" };
                    const connAr: Any = { manual: "مسجل يدوياً", webusb: "مقترن WebUSB", webbluetooth: "مقترن Bluetooth" };
                    const isPrinter = d.type === "thermal_printer";
                    return (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                        <div>
                          <p className="font-bold">{d.name} {d.isDefault && <span className="badge b-gold">{isPrinter ? "الطابعة الافتراضية" : d.type === "cash_drawer" ? "الدرج الافتراضي" : "الماسح الافتراضي"}</span>}</p>
                          <p className="text-xs text-[#68766D]">{typeAr[d.type] || d.type} · {connAr[d.connection] || d.connection}{d.lastConnected ? ` · آخر اتصال ${timeAr(d.lastConnected)}` : ""}</p>
                        </div>
                        <div className="flex gap-2">
                          {!d.isDefault && <button type="button" className="btn btn-ghost !min-h-[40px]" onClick={() =>
                            setS({ ...s, registeredDevices: (s.registeredDevices || []).map((x: Any) =>
                              x.type === d.type ? { ...x, isDefault: x.id === d.id } : x) })}>
                            تعيين افتراضياً</button>}
                          <button type="button" aria-label={`حذف ${d.name}`} className="btn btn-danger !min-h-[40px] !px-3" onClick={() =>
                            setS({ ...s, registeredDevices: (s.registeredDevices || []).filter((x: Any) => x.id !== d.id) })}>
                            <Trash2 size={16} /></button>
                        </div>
                      </li>
                    );
                  })}
                </ul>}
            <button type="button" className="btn btn-ink w-full mt-4" disabled={busy}
              onClick={() => saveSettings(["registeredDevices"])}>حفظ الأجهزة</button>
          </div>
        </section>
      )}

      {tab === "tax" && (
        <section className="card3d p-5 space-y-3">
          {toggle("تفعيل الضريبة", "taxEnabled", "عطّلها إن لم تكن المنشأة مسجلة ضريبياً")}
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="الرقم الضريبي"><input aria-label="الرقم الضريبي" dir="ltr" className="text-left" value={s.vatNumber || ""} onChange={(e) => set("vatNumber", e.target.value)} /></Field>
            <Field label="نسبة الضريبة %"><input aria-label="نسبة الضريبة" type="text" inputMode="decimal" min="0" step="any" value={s.taxRate ?? 15} onChange={(e) => set("taxRate", Number(e.target.value))} /></Field>
          </div>
          {toggle("الأسعار المدخلة شاملة الضريبة", "pricesIncludeTax", "عند الإيقاف تُضاف الضريبة فوق السعر")}
          {toggle("إظهار الضريبة في الفاتورة", "showTaxOnInvoice")}
          <button type="button" className="btn btn-ink w-full" disabled={busy}
            onClick={() => saveSettings(["taxEnabled", "vatNumber", "taxRate", "pricesIncludeTax", "showTaxOnInvoice"])}>حفظ إعدادات الضريبة</button>
          <div className="stitch pt-4">
            <h3 className="font-bold flex items-center gap-2"><ShieldCheck size={19} className="text-[#0B5C46]" /> الربط مع هيئة الزكاة والضريبة والجمارك ZATCA</h3>
            <p className="text-sm text-[#4A5A51] mt-2 leading-relaxed">
              الحالة الحالية: <b>تجهيز فقط — غير مفعّل رسمياً</b>. الفوترة الإلكترونية المعتمدة تتطلب تأهيل المنشأة على منصة «فاتورة»،
              وإصدار شهادة تشفير CSID ومفاتيح توقيع، وتوليد XML موقّع وإرساله للإبلاغ أو التخليص حسب مرحلة المنشأة.
              النظام مهيأ بنيوياً (أرقام تسلسلية، QR، رقم ضريبي، حفظ سجلات) لكنه <b>لا يدّعي</b> إرسالاً رسمياً قبل إتمام التأهيل وربط المفاتيح من المدير.
            </p>
            <ul className="text-sm mt-3 space-y-1.5 text-[#4A5A51]">
              <li>١. التسجيل في منصة فاتورة واعتماد مرحلة الربط والتكامل.</li>
              <li>٢. إصدار شهادة CSID ومفتاح التوقيع الخاص بالمنشأة وحفظهما بأمان.</li>
              <li>٣. اختبار الإرسال في بيئة المحاكاة ثم التفعيل الإنتاجي.</li>
            </ul>
          </div>
        </section>
      )}

      {tab === "sounds" && (
        <section className="space-y-4">
          <div className="rounded-3xl shadow-xl p-5 sm:p-6 text-white" style={{ background: "linear-gradient(160deg,#16302A,#0E1F18 65%)" }}>
            <h3 className="font-bold text-xl flex items-center gap-2"><Music4 size={22} className="text-[#BFD9CC]" /> صوت الافتتاحية</h3>
            <p className="text-white/65 text-sm mt-1">يُسمع مع فيديو ماكينة التطريز عند فتح التطبيق من جديد، والافتراضي صوت الماكينة الفاخر. اضغط أي أسلوب لسماعه فوراً واختياره.</p>
            <label className="!mb-0 flex items-center justify-between gap-3 bg-white/5 border border-white/15 rounded-2xl px-4 py-3 mt-4 cursor-pointer">
              <span className="font-bold text-[15px] text-white">تشغيل صوت الافتتاحية</span>
              <input type="checkbox" aria-label="تشغيل صوت الافتتاحية" className="!w-6 !h-6 accent-[#0B5C46]"
                checked={snd.introEnabled}
                onChange={(e) => { setSnd({ introEnabled: e.target.checked }); if (!e.target.checked) { stopIntroSound(); setIntroPlaying(false); } }} />
            </label>
            <div className="grid sm:grid-cols-2 gap-2.5 mt-3">
              {INTRO_STYLES.map((st) => {
                const on = snd.introStyle === st.id;
                return (
                  <button key={st.id} type="button" aria-pressed={on} aria-label={`أسلوب صوت الافتتاحية ${st.name}`}
                    onClick={() => { const next = setSnd({ introStyle: st.id, introEnabled: true });
                      setIntroPlaying(playIntroSound(next)); setTimeout(() => setIntroPlaying(false), 6500); }}
                    className={`rounded-2xl border px-4 py-3.5 text-right cursor-pointer ${on ? "bg-[#0B5C46]/25 border-[#0B5C46]" : "bg-white/5 border-white/15"}`}>
                    <span className="font-bold flex items-center gap-2">{st.name}
                      {on && <span className="badge b-gold">المختار</span>}</span>
                    <span className="block text-[13px] text-white/60 mt-0.5">{st.desc}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4">
              <label htmlFor="intro-volume" className="!text-white/80">حجم صوت الافتتاحية — <span className="num">{snd.introVolume}%</span></label>
              <input id="intro-volume" aria-label="حجم صوت الافتتاحية" type="range" min="0" max="100" step="5"
                className="!p-0 accent-[#0B5C46]" value={snd.introVolume}
                onChange={(e) => setSnd({ introVolume: Number(e.target.value) })} />
            </div>
            <div className="flex gap-2 mt-3">
              <button type="button" className="btn btn-gold flex-1" disabled={!snd.introEnabled}
                onClick={() => { setIntroPlaying(playIntroSound(snd)); setTimeout(() => setIntroPlaying(false), 6500); }}>
                <Play size={17} /> سماع المقدمة كاملة</button>
              {introPlaying && <button type="button" className="btn btn-ghost !bg-white/10 !border-white/30 !text-white"
                onClick={() => { stopIntroSound(); setIntroPlaying(false); }}><Square size={16} /> إيقاف</button>}
            </div>
          </div>

          <div className="card3d p-5 sm:p-6">
            <h3 className="font-bold text-xl flex items-center gap-2"><Bell size={21} className="text-[#0B5C46]" /> أصوات الإشعارات</h3>
            <p className="text-sm text-[#68766D] mt-1">عند وصول طلب أو دفعة من بوابة متجر أثناء فتح التطبيق. اضغط أي صوت لسماعه واختياره.</p>
            <label className="!mb-0 flex items-center justify-between gap-3 bg-white border border-[#DCE4DE] rounded-2xl px-4 py-3 mt-4 cursor-pointer">
              <span><span className="font-bold text-[15px]">صوت عند وصول طلب أو دفعة من متجر</span>
              <span className="block text-xs text-[#68766D] font-normal">المتصفح يفتح الصوت بعد أول لمسة داخل التطبيق.</span></span>
              <input type="checkbox" aria-label="صوت تنبيهات الأدمن" className="!w-6 !h-6 accent-[#0B5C46]"
                checked={snd.notificationEnabled} onChange={(e) => setSnd({ notificationEnabled: e.target.checked })} />
            </label>
            <div className="grid sm:grid-cols-2 gap-2.5 mt-3">
              {NOTIFICATION_STYLES.map((st) => {
                const on = snd.notificationStyle === st.id;
                return (
                  <button key={st.id} type="button" aria-pressed={on} aria-label={`صوت إشعار ${st.name}`}
                    onClick={() => { const next = setSnd({ notificationStyle: st.id, notificationEnabled: true });
                      playNotificationSound(next); }}
                    className={`rounded-2xl border px-4 py-3.5 text-right cursor-pointer ${on ? "bg-[#0E1F18] text-[#EFF3F0] border-[#0E1F18]" : "bg-white border-[#DCE4DE]"}`}>
                    <span className="font-bold flex items-center gap-2"><Volume2 size={16} className="text-[#0B5C46]" /> {st.name}
                      {on && <span className="badge b-gold">المختار</span>}</span>
                    <span className={`block text-[13px] mt-0.5 ${on ? "text-white/60" : "text-[#68766D]"}`}>{st.desc}</span>
                  </button>
                );
              })}
            </div>
            <div className="grid sm:grid-cols-2 gap-4 mt-4">
              <div>
                <label htmlFor="notif-volume">حجم صوت الإشعارات — <span className="num">{snd.notificationVolume}%</span></label>
                <input id="notif-volume" aria-label="حجم صوت الإشعارات" type="range" min="0" max="100" step="5"
                  className="!p-0 accent-[#0B5C46]" value={snd.notificationVolume}
                  onChange={(e) => setSnd({ notificationVolume: Number(e.target.value) })}
                  onMouseUp={() => playNotificationSound(snd)} onTouchEnd={() => playNotificationSound(snd)} />
              </div>
              <label className="!mb-0 flex items-center justify-between gap-3 bg-white border border-[#DCE4DE] rounded-2xl px-4 py-3 cursor-pointer self-end">
                <span className="font-bold text-[15px]">اهتزاز الجوال مع الإشعار</span>
                <input type="checkbox" aria-label="اهتزاز الجوال مع الإشعار" className="!w-6 !h-6 accent-[#0B5C46]"
                  checked={snd.vibration} onChange={(e) => setSnd({ vibration: e.target.checked })} />
              </label>
            </div>
            <button type="button" className="btn btn-ghost mt-4" disabled={!snd.notificationEnabled}
              onClick={() => { playNotificationSound(snd); c.toast("هذا صوت التنبيه عند وصول طلب أو دفعة متجر"); }}>
              <Volume2 size={17} /> تجربة صوت الإشعار المختار
            </button>
            <div className="border-t border-[#DCE4DE] pt-4 mt-4">
              <p className="font-bold text-[15px]">إشعارات المتصفح والهاتف</p>
              <p className="text-sm text-[#4A5A51] mt-1 leading-relaxed">
                {notifPerm === "granted"
                  ? "الإذن ممنوح على هذا الجهاز: يظهر إشعار عند وصول طلب أو دفعة والتطبيق في الخلفية."
                  : notifPerm === "denied"
                    ? "الإذن مرفوض على هذا الجهاز — فعّليه من إعدادات المتصفح/الهاتف لإشعارات خميلة إن رغبت."
                    : notifPerm === "unsupported"
                      ? "هذا المتصفح/الجهاز لا يدعم إشعارات المتصفح هنا؛ صوت التنبيه داخل التطبيق يعمل."
                      : "اسمحي بالإشعارات ليصلك تنبيه عند وصول طلب أو دفعة متجر والتطبيق في الخلفية."}
              </p>
              {notifPerm !== "granted" && notifPerm !== "unsupported" && (
                <button type="button" className="btn btn-ink mt-2.5" onClick={async () => {
                  const r = await requestNotificationPermission();
                  setNotifPerm(r);
                  c.toast(r === "granted" ? "تم منح إذن الإشعارات على هذا الجهاز" : "لم يُمنح إذن الإشعارات");
                }}>طلب إذن الإشعارات</button>
              )}
              <p className="text-xs text-[#68766D] mt-2.5 leading-relaxed">
                بصدق: إشعارات Push والتطبيق مغلق تماماً تتطلب النشر العام على رابط HTTPS ثابت وخدمة Push على الخادم
                {pushSupported() ? " — جهازك يدعمها تقنياً" : " — وجهازك/متصفحك الحالي لا يدعمها هنا"}،
                وتُفعَّل مع النشر العام؛ قبلها يعمل صوت التنبيه وإشعار المتصفح أثناء فتح التطبيق أو بقائه في الخلفية.
              </p>
              {!browserNotificationsSupported() && <p className="text-xs text-[#68766D] mt-1">داخل إطار التطبيق الحالي قد يحجب النظام إذن الإشعارات حتى النشر العام.</p>}
            </div>
          </div>

          <button type="button" className="btn btn-ink w-full !py-3.5" disabled={busy}
            onClick={() => saveSettings(["soundCfg", "notificationSound"])}>حفظ خيارات الأصوات</button>
          <p className="text-xs text-[#68766D] text-center">اختيارك ينطبق على هذا الجهاز فوراً، والحفظ يثبّته في حساب المشغل لكل الأجهزة.</p>
        </section>
      )}

      {tab === "ops" && (
        <section className="card3d p-5 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="إشعار التأخير بعد (أيام) — لغير المطبوع وللمطبوع غير المسلَّم؛ طلبات المتاجر غير المطبوعة تتنبّه بعد ٣ أيام دائماً"><input aria-label="أيام تنبيه التأخر" type="text" inputMode="numeric" dir="ltr" min="1" value={s.lateDays ?? 7} onChange={(e) => set("lateDays", Number(e.target.value))} /></Field>
          </div>
          <Field label="قالب رسالة واتساب — المتغيرات: {name} {number} {status} {link}">
            <textarea aria-label="قالب واتساب" rows={3} value={s.whatsappTemplate || ""} onChange={(e) => set("whatsappTemplate", e.target.value)} /></Field>
          <p className="text-xs text-[#68766D]">الإرسال الحالي يدوي عبر زر واتساب (wa.me) برسالة جاهزة. الإرسال الآلي يتطلب تكامل WhatsApp Business Platform الرسمي وقوالب معتمدة وموافقة العميل — غير مفعّل حالياً ولا يُدّعى خلاف ذلك.</p>
          <div>
            <label>أنواع التعديلات الجاهزة (سطر لكل نوع)</label>
            <textarea aria-label="أنواع التعديلات" rows={6} value={(s.alterationTypes || []).join("\n")}
              onChange={(e) => set("alterationTypes", e.target.value.split("\n").map((x: string) => x.trim()).filter(Boolean))} />
          </div>
          <div>
            <label>تصنيفات المصروفات (سطر لكل تصنيف)</label>
            <textarea aria-label="تصنيفات المصروفات" rows={6} value={(s.expenseCategories || []).join("\n")}
              onChange={(e) => set("expenseCategories", e.target.value.split("\n").map((x: string) => x.trim()).filter(Boolean))} />
          </div>
          <button type="button" className="btn btn-ink w-full" disabled={busy}
            onClick={() => saveSettings(["lateDays", "whatsappTemplate", "alterationTypes", "expenseCategories"])}>حفظ إعدادات التشغيل</button>
        </section>
      )}


      {tab === "users" && (
        <section>
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-lg">الموظفون وكلمات مرورهم ({state.users.length})</h3>
            {c.can("manage_users") && <button type="button" className="btn btn-ink !min-h-[42px]" onClick={() => setUserForm({})}><Plus size={17} /> موظف</button>}
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {state.users.map((u: Any) => (
              <article key={u.id} className="card3d p-4">
                <div className="flex justify-between gap-2">
                  <div><h4 className="font-bold">{u.displayName}</h4>
                    <p className="text-sm text-[#68766D]">{u.role === "super_admin" ? "مدير رئيسي Super Admin" : "موظف"}
                      {u.branchId ? ` · ${state.branches.find((b: Any) => b.id === u.branchId)?.name || ""}` : ""}</p></div>
                  <span className={`badge ${u.active ? "b-ok" : "b-danger"}`}>{u.active ? "نشط" : "موقوف"}</span>
                </div>
                <p className="text-xs text-[#68766D] mt-2">{u.role === "super_admin" ? "كل الصلاحيات" : `${u.permissions.length} صلاحية مخصصة`}
                  {u.lastLoginAt ? ` · آخر دخول ${timeAr(u.lastLoginAt)}` : " · لم يسجل دخولاً بعد"}</p>
                {c.can("manage_users") && <button type="button" className="btn btn-ghost w-full mt-3 !min-h-[42px]" onClick={() => setUserForm(u)}>
                  <Pencil size={15} /> تعديل</button>}
              </article>
            ))}
          </div>
          <p className="text-xs text-[#68766D] mt-3">الدخول بكلمة المرور فقط دون اسم مستخدم: لكل موظف كلمة مرور خاصة تعرّفه ولا تتكرر بين الموظفين، وتُحفظ مجزّأة بملح. أنشئ الموظف وكلمته وصلاحياته من هنا. عزل الفروع يُفرض بصلاحية كل مستخدم وفرعه المعيّن.</p>
        </section>
      )}

      {tab === "branches" && (
        <section className="space-y-4">
          <div className="card3d p-5">
            <h3 className="font-bold mb-3">الفروع والمحلات</h3>
            <ul className="divide-y divide-[#E4ECE6]">
              {state.branches.map((b: Any) => (
                <li key={b.id} className="flex justify-between py-2.5"><span className="font-semibold">{b.name}</span>
                  <span className={`badge ${b.active ? "b-ok" : "b-dim"}`}>{b.active ? "نشط" : "معطّل"}</span></li>
              ))}
            </ul>
            {c.can("manage_settings") && (
              <form className="flex gap-2 mt-3" onSubmit={async (e) => { e.preventDefault(); if (!branchName.trim()) { c.toast("اكتب اسم الفرع أولاً"); return; }
                const r = await run(async () => { await api.saveBranch({ actorId: user.id, name: branchName.trim() }); await c.refresh(); }, "تمت إضافة الفرع");
                if (r !== null) setBranchName(""); }}>
                <input {...FIELDS.saveBranch.name} aria-label="اسم فرع جديد" placeholder="اسم فرع / محل جديد" value={branchName} onChange={(e) => setBranchName(e.target.value)} />
                <button type="submit" className="btn btn-ink shrink-0" disabled={busy}>إضافة</button>
              </form>
            )}
          </div>
          <div className="card3d p-5">
            <h3 className="font-bold mb-2">جلساتي والأجهزة المسجلة</h3>
            <ul className="divide-y divide-[#E4ECE6] text-sm">
              {state.sessions.filter((x: Any) => x.userId === user.id).slice(0, 10).map((x: Any) => (
                <li key={x.id} className="flex justify-between py-2.5">
                  <span>{x.device || "جهاز غير مسمّى"}<span className="block text-xs text-[#68766D]">{timeAr(x.createdAt)}</span></span>
                  <span className={`badge ${x.active ? "b-ok" : "b-dim"}`}>{x.active ? "نشطة" : "منتهية"}</span>
                </li>
              ))}
            </ul>
            <button type="button" className="btn btn-danger w-full mt-3" disabled={busy} onClick={() =>
              run(async () => { await api.logout({ actorId: user.id, sessionId: c.sessionId, endOthers: true }); await c.refresh(); }, "تم إنهاء كل الجلسات الأخرى")}>
              إنهاء الجلسات الأخرى
            </button>
          </div>
        </section>
      )}

      {tab === "salla" && <SallaSettingsPanel c={c} />}

      {tab === "backup" && (
        <section className="card3d p-5 space-y-3">
          <h3 className="font-bold text-lg">النسخ الاحتياطي والاستعادة</h3>

          <div className="card3d p-4 !border-2 !border-[#0B5C46]/70">
            <h3 className="font-bold text-lg">ربط Gmail</h3>
            <p className="text-sm text-[#4A5A51] mt-1">اكتب بريد Gmail الذي تريد ربط التطبيق به — النسخ الاحتياطية ورمز استعادة كلمة المرور يذهبان إلى هذا العنوان بالضبط.</p>
            {state.settings.gmailLink?.email
              ? <p className="mt-2"><span className="badge b-ok">مرتبط</span> <b className="num" dir="ltr">{state.settings.gmailLink.email}</b>
                  {state.settings.gmailLink.lastBackupAt && <span className="block text-xs text-[#68766D] mt-1">آخر تصدير نسخة: {timeAr(state.settings.gmailLink.lastBackupAt)}</span>}</p>
              : <p className="mt-2"><span className="badge b-warn">غير مرتبط بعد</span></p>}
            <div className="grid sm:grid-cols-2 gap-3 mt-3">
              <Field label="بريد Gmail"><input aria-label="بريد Gmail المرتبط" dir="ltr" className="text-left" inputMode="email"
                placeholder="name@gmail.com" value={gmailEmail} onChange={(e) => setGmailEmail(e.target.value)} /></Field>
              <Field label="كلمة مرور حسابك للتأكيد"><input aria-label="كلمة المرور لتأكيد ربط Gmail" type="password" autoComplete="off"
                value={gmailPw} onChange={(e) => setGmailPw(e.target.value)} /></Field>
              <Field label="تذكير النسخ الاحتياطي التلقائي"><select aria-label="تذكير النسخ الاحتياطي" value={gmailAuto} onChange={(e) => setGmailAuto(e.target.value)}>
                <option value="off">بدون تذكير</option><option value="daily">يومي</option><option value="weekly">أسبوعي</option></select></Field>
            </div>
            <div className="flex gap-2 mt-3 flex-wrap">
              <button type="button" className="btn btn-gold" disabled={busy} onClick={() => run(async () => {
                await api.linkGmail({ actorId: user.id, email: gmailEmail.trim(), password: gmailPw, autoBackup: gmailAuto });
                setGmailPw(""); await c.refresh();
              }, "تم ربط Gmail بنجاح")}>ربط Gmail</button>
              {state.settings.gmailLink?.email && (
                <button type="button" className="btn btn-danger" disabled={busy} onClick={() => run(async () => {
                  await api.linkGmail({ actorId: user.id, email: "", password: gmailPw, autoBackup: "off" });
                  setGmailEmail(""); setGmailPw(""); await c.refresh();
                }, "تم فك ربط Gmail")}>فك الربط</button>)}
            </div>
            {(() => { const g = state.settings.gmailLink || {}; const last = g.lastBackupAt ? new Date(g.lastBackupAt).getTime() : 0;
              const due = g.email && g.autoBackup !== "off" && Date.now() - last > (g.autoBackup === "daily" ? 864e5 : 7 * 864e5);
              return due ? <p className="mt-3 bg-[#f7ecd4] text-[#B07C24] rounded-xl px-3 py-2.5 text-sm font-bold">حان وقت النسخة الاحتياطية إلى Gmail — اضغط الزر بالأسفل.</p> : null; })()}
            <div className="grid sm:grid-cols-2 gap-3 mt-4">
              <Field label="كلمة مرور تشفير النسخة *"><input aria-label="كلمة مرور تشفير النسخة الاحتياطية" type="password" autoComplete="off"
                value={backupPw} onChange={(e) => setBackupPw(e.target.value)} /></Field>
              <Field label="كلمة مرور فك تشفير الاستعادة"><input aria-label="كلمة مرور فك تشفير الاستعادة" type="password" autoComplete="off"
                value={restorePw} onChange={(e) => setRestorePw(e.target.value)} /></Field>
            </div>
            <button type="button" className="btn btn-ink w-full mt-3" disabled={busy} onClick={() => run(async () => {
              if (!state.settings.gmailLink?.email) throw new Error("اربط بريد Gmail أولاً من الأعلى حتى تذهب النسخة إليه");
              if (backupPw.length < 6) throw new Error("ضع كلمة مرور تشفير للنسخة (6 أحرف على الأقل) — النسخة لا تُصدَّر دون تشفير");
              const backup = await api.backupExport({ actorId: user.id });
              const plain = JSON.stringify(backup);
              const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(plain));
              const checksum = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
              let content = JSON.stringify({ ...backup, checksum }, null, 2);
              if (backupPw) {
                const salt = crypto.getRandomValues(new Uint8Array(16));
                const iv = crypto.getRandomValues(new Uint8Array(12));
                const keyMat = await crypto.subtle.importKey("raw", new TextEncoder().encode(backupPw), "PBKDF2", false, ["deriveKey"]);
                const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 150000, hash: "SHA-256" }, keyMat, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
                const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(content));
                const { bytesToBase64 } = await import("@hatch/space-sdk/client"); const b64 = (a: Uint8Array) => bytesToBase64(a);
                content = JSON.stringify({ app: "KHAMILA", encrypted: true, exportedAt: backup.exportedAt, checksum,
                  salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(cipher)) }, null, 2);
              }
              const name = `خميلة-نسخة-احتياطية-${todayStr()}.json`;
              const file = new File([content], name, { type: "application/json" });
              const email = state.settings.gmailLink?.email || "";
              let status: string;
              if ((navigator as Any).canShare?.({ files: [file] })) {
                await (navigator as Any).share({ files: [file], title: "نسخة خميلة الاحتياطية",
                  text: email ? `نسخة احتياطية إلى ${email}` : "نسخة خميلة الاحتياطية" });
                status = email ? `فُتحت مشاركة الملف — اختر Gmail وأرسله إلى ${email} لإتمام الحفظ` : "فُتحت مشاركة ملف النسخة الاحتياطية";
              } else {
                download(name, content, "application/json;charset=utf-8");
                if (email) window.open(`mailto:${email}?subject=${encodeURIComponent("نسخة خميلة الاحتياطية " + todayStr())}&body=${encodeURIComponent("أرفق ملف النسخة الاحتياطية الذي تم تنزيله الآن: " + name)}`, "_blank");
                status = email ? `نُزّل ملف النسخة وفُتحت رسالة Gmail إلى ${email} — أرفق الملف المنزّل وأرسل` : "نُزّل ملف النسخة الاحتياطية";
              }
              const g = state.settings.gmailLink || {};
              await api.saveSettings({ actorId: user.id, settings: { gmailLink: { ...g, lastBackupAt: new Date().toISOString() } } });
              await c.refresh();
              c.toast(status);
            }, "")}>نسخة احتياطية إلى Gmail</button>
            <p className="text-xs text-[#68766D] mt-2">النسخة كاملة مع رمز تحقق SHA-256، وتُشفَّر دائماً بـAES-GCM بكلمة المرور التي تضعها — احفظها، فبدونها لا تُستعاد النسخة. الإرسال يتم عبر مشاركة الجهاز أو رسالة Gmail تُفتح لك — لا يُرسل شيء تلقائياً دون ضغطك إرسال.</p>
            <div className="stitch pt-3 mt-3">
              <h4 className="font-bold">رمز استعادة كلمة مرور لموظف (تسليم يدوي)</h4>
              <p className="text-xs text-[#68766D] mt-1">الإرسال الآلي لرمز الاستعادة إلى Gmail بانتظار خدمة بريد إنتاجية؛ حتى تفعيلها أنشئ الرمز هنا وسلّمه للموظف، صالح 15 دقيقة ولمرة واحدة.</p>
              <div className="flex gap-2 mt-2 flex-wrap">
                <select aria-label="الموظف لرمز الاستعادة" className="!w-auto flex-1 min-w-[160px]"
                  value={resetCodeUser} onChange={(e) => setResetCodeUser(e.target.value)}>
                  <option value="">اختر الموظف…</option>
                  {state.users.map((u: Any) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
                </select>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(async () => {
                  if (!resetCodeUser) throw new Error("اختر الموظف أولاً");
                  const r = await api.managerResetCode({ actorId: user.id, userId: Number(resetCodeUser) });
                  setResetCodeOut(r.code);
                }, "أُنشئ رمز الاستعادة")}>إنشاء رمز</button>
              </div>
              {resetCodeOut && <p className="mt-2 font-bold">الرمز: <span className="num text-xl tracking-[.3em]">{resetCodeOut}</span> — صالح 15 دقيقة</p>}
            </div>
          </div>

          <div className="card3d p-4 mb-4">
          <h3 className="font-bold">السحابة والعمل دون اتصال</h3>
          <p className="text-sm text-[#4A5A51] mt-1">بياناتك محفوظة على الخادم (سحابياً) وهي المرجع الأساسي. عند انقطاع الإنترنت يعرض التطبيق آخر نسخة محفوظة على الجهاز، ويمكنك تسجيل الفواتير والدفعات فتُحفظ محلياً بمعرّف فريد وتُزامَن تلقائياً عند عودة الاتصال دون تكرار أو خصم مزدوج. التثبيت على الجهاز من زر «تثبيت التطبيق على هذا الجهاز» في شاشة تسجيل الدخول (آيفون وآيباد وأندرويد وتابلت ولابتوب وكمبيوتر)، ويلزم فتحه مرة واحدة باتصال على الأقل لتحميله وحفظ آخر بياناته.</p>
        </div>
        <p className="text-sm text-[#4A5A51]">صدّر نسخة كاملة من بيانات التشغيل (فواتير، عملاء، مخزون، متاجر، موظفون، موردون، إعدادات) كملف JSON واحتفظ بها خارج النظام. الاستعادة تستبدل بيانات التشغيل ولا تمس حسابات المستخدمين.</p>
          <button type="button" className="btn btn-ink w-full" disabled={busy} onClick={() => run(async () => {
            const backup = await api.backupExport({ actorId: user.id });
            download(`خميلة-نسخة-احتياطية-${todayStr()}.json`, JSON.stringify(backup, null, 2), "application/json;charset=utf-8");
          }, "تم تصدير النسخة الاحتياطية")}><FileDown size={18} /> تصدير نسخة احتياطية</button>
          {user.role === "super_admin" && (
            <label className="!mb-0 flex items-center justify-center gap-2 bg-[#fbeae6] border border-[#f0cfc7] text-[#B3402E] rounded-xl px-4 py-3.5 font-bold cursor-pointer min-h-[50px]">
              استعادة من ملف نسخة احتياطية (تستبدل البيانات الحالية)
              <input type="file" accept="application/json" className="hidden" aria-label="ملف الاستعادة" onChange={async (e) => {
                const file = e.target.files?.[0]; e.target.value = "";
                if (!file) return;
                const text = await file.text();
                let parsed: Any;
                try { parsed = JSON.parse(text); } catch { c.toast("ملف غير صالح"); return; }
                if (parsed?.encrypted) {
                  if (!restorePw) { c.toast("هذه النسخة مشفّرة — أدخل كلمة مرور فك التشفير أولاً"); return; }
                  try {
                    const unb64 = (t: string) => Uint8Array.from(atob(t), (ch) => ch.charCodeAt(0));
                    const keyMat = await crypto.subtle.importKey("raw", new TextEncoder().encode(restorePw), "PBKDF2", false, ["deriveKey"]);
                    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: unb64(parsed.salt), iterations: 150000, hash: "SHA-256" }, keyMat, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
                    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(parsed.iv) }, key, unb64(parsed.data));
                    parsed = JSON.parse(new TextDecoder().decode(plain));
                  } catch { c.toast("كلمة مرور فك التشفير غير صحيحة أو الملف تالف"); return; }
                }
                await run(async () => { await api.backupImport({ actorId: user.id, data: parsed }); await c.refresh(); }, "تمت استعادة النسخة الاحتياطية");
              }} />
            </label>
          )}
          <div className="stitch pt-3 text-sm text-[#4A5A51] space-y-1.5">
            <p><b>حالة التكاملات بصدق:</b></p>
            <p>· واتساب: إرسال يدوي wa.me يعمل الآن؛ الإرسال الآلي يحتاج WhatsApp Business Platform.</p>
            <p>· ZATCA: تجهيز بنيوي فقط حتى التأهيل الرسمي وشهادة CSID.</p>
            <p>· الباركود: ماسح USB/Bluetooth (إدخال مباشر) وكاميرا الجوال عند دعم المتصفح.</p>
            <p>· التثبيت كتطبيق على الجهاز: زر التثبيت في شاشة تسجيل الدخول يعمل على آيفون وآيباد وأندرويد والتابلت واللابتوب والكمبيوتر، وبعد أول فتح باتصال يعمل دون نت والمزامنة عند عودة الاتصال.</p>
          </div>
        </section>
      )}

      {tab === "audit" && (
        <section className="card3d p-4">
          <h3 className="font-bold mb-2">سجل النشاط Audit Log</h3>
          {state.audit.length === 0 ? <p className="text-sm text-[#68766D]">لا نشاط مسجل بعد.</p>
            : <ul className="divide-y divide-[#E4ECE6] text-sm">{state.audit.slice(0, 60).map((a: Any) => (
                <li key={a.id} className="py-2.5">
                  <b>{a.action}</b> <span className="text-[#68766D]">· {a.actor} · {timeAr(a.createdAt)}{a.entityId ? ` · ${a.entity} ${a.entityId}` : ""}</span>
                  {(a.before || a.after) && <span className="block text-xs text-[#68766D] break-all" dir="ltr">
                    {a.before ? `قبل: ${a.before.slice(0, 160)} ` : ""}{a.after ? `بعد: ${a.after.slice(0, 160)}` : ""}</span>}
                </li>))}</ul>}
        </section>
      )}
      {userForm && <UserForm c={c} initial={userForm} onClose={() => setUserForm(null)} />}
    </div>
  );
}

function UserForm({ c, initial, onClose }: Any) {
  const [f, setF] = useState<Any>({ displayName: "", password: "", role: "staff", permissions: [], branchId: null, active: true, ...initial });
  const [showPw, setShowPw] = useState(false);
  const { busy, error, run } = useBusy(c.toast);
  const set = (k: string, v: Any) => setF({ ...f, [k]: v });
  const togglePerm = (p: string) => set("permissions", f.permissions.includes(p) ? f.permissions.filter((x: string) => x !== p) : [...f.permissions, p]);
  return (
    <Modal title={initial.id ? `تعديل حساب ${initial.displayName}` : "موظف جديد — اسم وكلمة مرور وصلاحيات"} onClose={onClose} wide>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="الاسم المعروض *"><input {...FIELDS.saveUser.displayName} aria-label="الاسم المعروض" value={f.displayName} onChange={(e) => set("displayName", e.target.value)} /></Field>
        <Field label={initial.id ? "كلمة مرور جديدة خاصة به (فارغة للإبقاء)" : "كلمة مرور الموظف الخاصة * — تعرّفه عند الدخول"}>
          <div className="relative">
            <input aria-label="كلمة المرور" type={showPw ? "text" : "password"} dir="ltr" className="text-left !pl-11" value={f.password || ""} onChange={(e) => set("password", e.target.value)} />
            <button type="button" aria-label={showPw ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} className="absolute left-1 top-1 w-10 h-10 grid place-items-center text-[#68766D]" onClick={() => setShowPw(!showPw)}>
              {showPw ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
        </Field>
        <Field label="الفرع المسموح"><select aria-label="الفرع" value={f.branchId ?? ""} onChange={(e) => set("branchId", e.target.value ? Number(e.target.value) : null)}>
          <option value="">كل الفروع (للمدير)</option>
          {c.state.branches.map((b: Any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <Field label="نوع الحساب"><select aria-label="نوع الحساب" value={f.role} onChange={(e) => set("role", e.target.value)}>
          <option value="staff">موظف بصلاحيات مخصصة</option><option value="super_admin">مدير رئيسي Super Admin</option></select></Field>
        <Field label="حالة الحساب"><select aria-label="حالة الحساب" value={f.active ? "1" : "0"} onChange={(e) => set("active", e.target.value === "1")}>
          <option value="1">نشط</option><option value="0">موقوف</option></select></Field>
      </div>
      {f.role !== "super_admin" && (
        <div className="mt-4">
          <div className="flex items-center justify-between"><h4 className="font-bold">الصلاحيات المخصصة</h4>
            <div className="flex gap-2">
              <button type="button" className="chip" onClick={() => set("permissions", Object.keys(PERMISSION_AR))}>الكل</button>
              <button type="button" className="chip" onClick={() => set("permissions", ["view_invoices", "create_invoice", "record_payment"])}>كاشير أساسي</button>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-2 mt-2">
            {Object.entries(PERMISSION_AR).map(([p, label]) => (
              <label key={p} className="!mb-0 flex items-center gap-2.5 bg-white border border-[#DCE4DE] rounded-xl px-3.5 py-2.5 cursor-pointer">
                <input type="checkbox" aria-label={label} className="!w-5 !h-5 accent-[#0B5C46]" checked={f.permissions.includes(p)} onChange={() => togglePerm(p)} />
                <span className="text-sm font-semibold text-[#0E1F18]">{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <Err error={error} />
      <button type="button" className="btn btn-ink w-full mt-4" disabled={busy} onClick={async () => {
        const r = await run(async () => {
          await api.saveUser({ actorId: c.user.id, id: initial.id, displayName: f.displayName,
            password: f.password || undefined, role: f.role, permissions: f.permissions, branchId: f.branchId, active: f.active });
          await c.refresh();
        }, "تم حفظ الحساب وصلاحياته");
        if (r !== null) onClose();
      }}>حفظ الحساب</button>
      {initial.id && initial.role !== "super_admin" && (
        <button type="button" className="btn btn-danger w-full mt-2" disabled={busy} onClick={async () => {
          const r = await run(async () => { await api.deleteUser({ actorId: c.user.id, id: initial.id }); await c.refresh(); }, "تم حذف الحساب مع بقاء سجل نشاطه");
          if (r !== null) onClose();
        }}>حذف الحساب</button>
      )}
    </Modal>
  );
}
