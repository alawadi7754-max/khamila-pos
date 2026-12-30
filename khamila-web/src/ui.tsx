import { useEffect, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { fileToBase64 } from "@hatch/space-sdk/client";
import { X } from "lucide-react";

export type Any = any;
// تطبيع الأرقام: العربية (٠-٩) والشرقية (۰-۹) والفاصلة العربية تتحول لإنجليزية داخلياً،
// وكل الحقول الرقمية تقبل 0-9 والعربية معاً.
export const normalizeDigits = (v: string) => String(v ?? "")
  .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
  .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
  .replace(/٫/g, ".").replace(/٬/g, "");
export const fmt = (n: number, cur = "ر.س") =>
  `${(Number(n) || 0).toLocaleString("ar-SA-u-nu-latn", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${cur}`;
export const fmtN = (n: number) => (Number(n) || 0).toLocaleString("ar-SA-u-nu-latn", { maximumFractionDigits: 2 });
export const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const dateAr = (iso?: string) => {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  return d.toLocaleDateString("ar-SA-u-nu-latn", { year: "numeric", month: "short", day: "numeric" });
};
export const timeAr = (iso?: string) => iso ? new Date(iso).toLocaleString("ar-SA-u-nu-latn", { dateStyle: "medium", timeStyle: "short" }) : "—";
export const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);

export const TYPE_AR: Record<string, string> = { tailoring: "تفصيل", alteration: "تعديلات", store: "مصممة / متجر" };
export const PROD_AR: Record<string, string> = { new: "جديد", in_progress: "قيد التنفيذ", ready: "جاهز للتسليم" };
export const RECEIPT_AR: Record<string, string> = { not_received: "لم يُسلَّم", received: "تم التسليم" };
export const PAY_AR: Record<string, string> = { paid: "مكتمل مالياً", partial: "دفع جزئي", unpaid: "غير مدفوع" };
export const MEASURE_FIELDS: [string, string][] = [
  ["length", "الطول"], ["width", "العرض"], ["shoulder", "الكتف"],
  ["sleeveLength", "طول الكم"], ["cloosh", "الكلوش"], ["sleeveOpening", "فتحة الكم"],
];
/* رسم خطي صغير على صورة عباية: الخط الذهبي يبيّن موضع القياس دون قراءة العربية */
export function MeasureDiagram({ field, size = 30 }: { field: string; size?: number }) {
  const label = MEASURE_FIELDS.find(([k]) => k === field)?.[1] || field;
  const gold = "#084A38";
  const line = { stroke: gold, strokeWidth: 3, strokeLinecap: "round" as const, fill: "none" };
  const tick = { stroke: gold, strokeWidth: 2, strokeLinecap: "round" as const };
  const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r={2.1} fill={gold} stroke="#fff" strokeWidth={0.8} />;
  const mark: Record<string, ReactNode> = {
    length: <><line x1={24} y1={8} x2={24} y2={50} {...line} /><line x1={19} y1={8} x2={29} y2={8} {...tick} /><line x1={19} y1={50} x2={29} y2={50} {...tick} />{dot(24, 8)}{dot(24, 50)}</>,
    width: <><line x1={15} y1={27} x2={33} y2={27} {...line} /><line x1={15} y1={22} x2={15} y2={32} {...tick} /><line x1={33} y1={22} x2={33} y2={32} {...tick} />{dot(15, 27)}{dot(33, 27)}</>,
    shoulder: <><line x1={13} y1={9} x2={35} y2={9} {...line} /><line x1={13} y1={5} x2={13} y2={13} {...tick} /><line x1={35} y1={5} x2={35} y2={13} {...tick} />{dot(13, 9)}{dot(35, 9)}</>,
    sleeveLength: <><path d="M34.5 11 L40.5 33" {...line} />{dot(34.5, 11)}{dot(40.5, 33)}</>,
    sleeveOpening: <><line x1={35.5} y1={37.5} x2={44} y2={34} {...line} />{dot(35.5, 37.5)}{dot(44, 34)}</>,
    cloosh: <><path d="M14 27 L9.5 49 M34 27 L38.5 49 M9.5 49 Q24 55 38.5 49" {...line} />{dot(9.5, 49)}{dot(38.5, 49)}</>,
  };
  return (
    <svg width={size} height={Math.round(size * 1.17)} viewBox="0 0 48 56" role="img" aria-label={`رسم يوضح قياس ${label}`}
      className="shrink-0" style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as Any}>
      <title>{`قياس ${label}`}</title>
      <path d="M18 6 Q24 10 30 6 L36 9 L43 34 L37 36 L35 24 L39 50 Q24 54 9 50 L13 24 L11 36 L5 34 L12 9 Z"
        fill="#FFFFFF" stroke="#0E1F18" strokeWidth={1.6} strokeLinejoin="round" />
      <path d="M18 6 Q24 10 30 6" fill="none" stroke="#0E1F18" strokeWidth={1.4} />
      {mark[field] || null}
    </svg>
  );
}
export function MeasureField({ field, label, children }: { field: string; label: string; children: ReactNode }) {
  return (
    <div className="measure-field">
      <label>{label}</label>
      <div className="flex items-center gap-1.5 [&>input]:min-w-0 [&>input]:flex-1">
        <MeasureDiagram field={field} size={26} />
        {children}
      </div>
    </div>
  );
}
export const PERMISSION_AR: Record<string, string> = {
  view_invoices: "عرض الفواتير", create_invoice: "إنشاء فاتورة", edit_invoice: "تعديل فاتورة",
  cancel_invoice: "إلغاء فاتورة", view_prices: "عرض الأسعار", edit_prices: "تعديل الأسعار",
  record_payment: "تسجيل المدفوعات", refund_payment: "استرجاع المدفوعات", deferred_payment: "الدفع المؤجل على الحساب",
  view_profits: "عرض الأرباح", view_expenses: "عرض المصروفات", close_day: "إغلاق اليوم والفترات",
  manage_inventory: "إدارة المخزون", adjust_inventory: "تعديل وتسوية المخزون", manage_staff: "إدارة الموظفين",
  view_salaries: "عرض الرواتب والسحبيات", manage_suppliers: "إدارة الموردين", manage_stores: "إدارة المتاجر الإلكترونية",
  manage_settings: "تعديل إعدادات النظام", view_reports: "عرض التقارير", export_data: "تصدير البيانات والنسخ الاحتياطي",
  manage_users: "إدارة المستخدمين والصلاحيات",
};

export function Logo({ size = 44, dark = false }: { size?: number; dark?: boolean }) {
  return (
    <div className="flex flex-col items-center leading-none select-none" aria-label="KHAMILA">
      <div className="serif-latin" style={{ fontSize: size * 0.66, color: dark ? "#EDF3EE" : "#0E1F18", lineHeight: 1 }}>
        K<span style={{ color: "#B08A4F" }}>H</span>
      </div>
      <div className="serif-latin" style={{ fontSize: Math.max(8, size * 0.2), letterSpacing: ".42em", marginTop: 3, color: dark ? "#D8B878" : "#0B5C46" }}>
        KHAMILA
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg)]" role="dialog" aria-modal="true" aria-label={title} style={{ backgroundImage: "radial-gradient(900px 420px at 88% -10%, rgba(11,92,70,.18), transparent 60%)" }}>
      <div className="h-full w-full overflow-y-auto fade-up">
        <div className="sticky top-0 z-10 bg-[#F2F5F2]/90 backdrop-blur-md border-b border-[#DCE4DE]">
          <div className={`mx-auto ${wide ? "max-w-4xl" : "max-w-2xl"} flex items-center gap-3 px-4 sm:px-5 py-3`}>
            <button type="button" aria-label="رجوع خطوة للخلف" onClick={onClose} className="btn btn-ghost !min-h-[42px] !px-3 shrink-0">
              <X size={17} /> رجوع
            </button>
            <h3 className="font-bold text-lg truncate">{title}</h3><span aria-hidden="true" className="gold-thread w-14 shrink-0 hidden sm:block" />
          </div>
        </div>
        <div className={`mx-auto ${wide ? "max-w-4xl" : "max-w-2xl"} p-4 sm:p-5 pb-[max(3rem,env(safe-area-inset-bottom))]`}>{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><label>{label}</label>{children}</div>;
}

export function Empty({ icon, title, hint, action }: { icon: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="card3d p-8 text-center fade-up">
      <div className="mx-auto w-16 h-16 rounded-[20px] grid place-items-center ink-panel text-[#CBE0D4]">{icon}</div>
      <p className="font-bold text-lg mt-4">{title}</p>
      {hint && <p className="text-[#68766D] text-sm mt-1 max-w-sm mx-auto">{hint}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function StatusBadges({ inv }: { inv: Any }) {
  if (inv.cancelled) return <span className="badge b-danger">ملغاة</span>;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      <span className={`badge ${inv.productionStatus === "ready" ? "b-ok" : "b-gold"}`}>{PROD_AR[inv.productionStatus] || inv.productionStatus}</span>
      <span className={`badge ${inv.receiptStatus === "received" ? "b-ink" : "b-dim"}`}>{RECEIPT_AR[inv.receiptStatus]}</span>
      <span className={`badge ${inv.paymentStatus === "paid" ? "b-ok" : inv.paymentStatus === "partial" ? "b-warn" : "b-danger"}`}>{PAY_AR[inv.paymentStatus]}</span>
    </span>
  );
}

export function BarcodeBars({ code, height = 44 }: { code: string; height?: number }) {
  const bars: number[] = [];
  let seed = 7;
  for (const ch of code) { seed = (seed * 31 + ch.charCodeAt(0)) % 997; bars.push(1 + (seed % 4)); }
  return (
    <div aria-label={`باركود ${code}`}>
      <div className="flex items-stretch justify-center gap-[2px]" style={{ height }} dir="ltr">
        {bars.map((w, i) => <span key={i} style={{ width: w, background: i % 2 ? "transparent" : "#0E1F18" }} />)}
      </div>
      <div className="text-center text-xs num mt-1 tracking-widest">{code}</div>
    </div>
  );
}

export function QrImg({ text, size = 120 }: { text: string; size?: number }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(text, { width: size * 2, margin: 1, color: { dark: "#0E1F18", light: "#FFFFFF" } })
      .then((u) => { if (live) setSrc(u); }).catch(() => {});
    return () => { live = false; };
  }, [text, size]);
  return src
    ? <img src={src} alt="رمز QR للطلب" width={size} height={size} className="mx-auto rounded-lg border border-[#DCE4DE]" />
    : <div style={{ width: size, height: size }} className="mx-auto rounded-lg bg-[#EFF3F0] grid place-items-center text-[#68766D] text-xs">QR</div>;
}

export function download(name: string, content: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob(["\ufeff" + content], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function exportCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  download(name, csv, "text/csv;charset=utf-8");
}
export function exportExcel(name: string, title: string, rows: (string | number)[][]) {
  const trs = rows.map((r, i) => `<tr>${r.map((c) => `<td style="${i === 0 ? "font-weight:bold;background:#EFF3F0" : ""}">${String(c ?? "").replace(/</g, "&lt;")}</td>`).join("")}</tr>`).join("");
  download(name, `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8"></head><body dir="rtl"><h3>${title}</h3><table border="1">${trs}</table></body></html>`,
    "application/vnd.ms-excel;charset=utf-8");
}

export async function fileToUpload(api: Any, actorId: number, file: File): Promise<{ key: string; url: string }> {
  // ضغط على الجهاز قبل أي شيء: صورة أخف = حفظ فوري ومزامنة وطباعة أسرع، دون فقدان وضوح الطباعة
  try {
    const bmp = await createImageBitmap(file);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    if (scale < 1 || file.size > 700_000) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      const ctx = canvas.getContext("2d")!;
      const keepAlpha = file.type === "image/png" && file.size <= 700_000;
      if (!keepAlpha) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const mimeType = keepAlpha ? "image/png" : "image/jpeg";
      const dataUrl = canvas.toDataURL(mimeType, 0.85);
      return api.uploadImage({ actorId, dataBase64: dataUrl.split(",")[1] || "", mimeType });
    }
  } catch { /* صورة غير قابلة للفك محلياً: تُرفع كما هي */ }
  const { dataBase64, mimeType } = await fileToBase64(file);
  return api.uploadImage({ actorId, dataBase64, mimeType: mimeType || file.type || "image/jpeg" });
}

export function ImagePicker({ label, url, onPick, busy, contain }: { label: string; url?: string | null; onPick: (f: File) => void; busy?: boolean; contain?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  return (
    <div>
      <label>{label}</label>
      <label className="!mb-0 flex items-center gap-3 bg-white border border-dashed border-[#D8CBB2] rounded-xl p-3 cursor-pointer min-h-[52px]">
        {url && !broken ? <img src={url} alt={label} className={`h-12 rounded-lg ${contain ? "w-auto max-w-[140px] object-contain" : "w-12 object-cover"}`} onError={() => setBroken(true)} /> : null}
        <span className="text-sm font-semibold text-[#084A38]">{busy ? "جارٍ الرفع…" : url ? "تغيير الصورة" : "اختيار صورة من الجهاز"}</span>
        <input type="file" accept="image/*" className="hidden" aria-label={label}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
      </label>
    </div>
  );
}

/* صور متعددة للموديل الواحد: اختيار أكثر من عشر صور دفعة واحدة من الجهاز،
   الأولى هي الرئيسية (تظهر في البطاقة والفاتورة) وبقيتها معرض الموديل.
   الحذف والترقية للرئيسية من نفس الخانة، والحد الأقصى 30 صورة للموديل. */
export const MODEL_IMAGES_MAX = 30;
export function MultiImagePicker({ label, images, busy, busyText, onPick, onRemove, onMakeMain }: {
  label: string; images: { key: string; url: string | null }[]; busy?: boolean; busyText?: string;
  onPick: (files: File[]) => void; onRemove: (index: number) => void; onMakeMain: (index: number) => void;
}) {
  const full = images.length >= MODEL_IMAGES_MAX;
  return (
    <div>
      <label>{label} {images.length > 0 && <span className="num font-bold text-[#084A38]">({images.length})</span>}</label>
      {images.length > 0 && (
        <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 mb-2">
          {images.map((img, i) => (
            <div key={`${img.key}-${i}`} className={`relative rounded-xl overflow-hidden border-2 ${i === 0 ? "border-[#0B5C46]" : "border-[#DCE4DE]"}`}>
              {img.url
                ? <a href={img.url} target="_blank" rel="noreferrer" aria-label={`فتح صورة الموديل ${i + 1} بحجمها الكامل`} className="block">
                    <img src={img.url} alt={`صورة الموديل ${i + 1}`} className="w-full h-20 object-cover" />
                  </a>
                : <span className="w-full h-20 grid place-items-center bg-[#EFF3F0] text-xs text-[#68766D]">صورة {i + 1}</span>}
              {i === 0 && <span className="absolute top-1 right-1 badge b-gold !text-[10px] !px-1.5 !py-0.5 shadow">الرئيسية</span>}
              <button type="button" aria-label={`حذف صورة الموديل ${i + 1}`} disabled={busy}
                className="absolute top-1 left-1 w-7 h-7 grid place-items-center rounded-full bg-black/55 text-white cursor-pointer"
                onClick={() => onRemove(i)}><X size={15} /></button>
              {i > 0 && (
                <button type="button" aria-label={`جعل صورة الموديل ${i + 1} هي الرئيسية`} disabled={busy}
                  className="absolute bottom-1 inset-x-1 rounded-lg bg-black/55 text-white text-[11px] font-bold py-1 cursor-pointer"
                  onClick={() => onMakeMain(i)}>اجعلها الرئيسية</button>
              )}
            </div>
          ))}
        </div>
      )}
      <label className={`!mb-0 flex items-center justify-center gap-2 bg-white border border-dashed border-[#D8CBB2] rounded-xl p-3 min-h-[52px] ${full || busy ? "opacity-60" : "cursor-pointer"}`}>
        <span className="text-sm font-semibold text-[#084A38] text-center">
          {busy ? (busyText || "جارٍ رفع الصور…")
            : full ? `وصلت للحد الأقصى (${MODEL_IMAGES_MAX} صورة للموديل)`
            : images.length ? "إضافة صور أخرى للموديل (اختر أكثر من صورة دفعة واحدة)" : "اختيار صور الموديل من الجهاز (أكثر من عشر صور دفعة واحدة)"}
        </span>
        <input type="file" accept="image/*" multiple className="hidden" aria-label={label} disabled={full || busy}
          onChange={(e) => { const files = Array.from(e.target.files || []); if (files.length) onPick(files); e.target.value = ""; }} />
      </label>
      <p className="text-xs text-[#68766D] mt-1.5">الصورة الأولى هي الرئيسية وتظهر في بطاقة الموديل والفاتورة، وكل الصور تُحفظ مع الموديل على الجهاز وتظهر في بوابة المتجر وقسم العمال.</p>
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <input aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} className="!rounded-[18px] !py-3.5 !px-4 shadow-[0_10px_24px_-16px_rgba(14,47,36,.45)]" />;
}

export function SectionHead({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-4 fade-up">
      <div className="flex-1 min-w-0">
        <h2 className="text-[27px] font-bold leading-snug">{title}</h2>
        {sub && <p className="text-[#68766D] text-sm mt-1">{sub}</p>}
        <div className="gold-thread w-20 mt-2.5" />
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* إعدادات الفاتورة والطباعة والماسح — قيم افتراضية تُدمج مع المحفوظ في قاعدة البيانات */
export const INVOICE_DEFAULTS: Any = {
  showLogo: true, showPhone: true, showAddress: true, showWebsite: true, showTaxNumber: true,
  showBarcode: true, showQr: true, showMeasurements: true, showAdditions: true, showPayment: true,
  showRemaining: true, showCustomerPhone: true, showDueDate: true, showNotes: true, showModelImage: true,
  fontScale: 100, copies: 1, autoPrintTailoring: false, autoPrintAlteration: false, autoPrintStore: true,
  whatsappPrompt: true, showColorLegend: true,
  colors: { veilEdge: "#1E9E5B", veilPlain: "#D32F2F", buttonsYes: "#1565C0", buttonsNo: "#7C3AED", klosh: "#E65100" },
  kloshSizes: { "ستريت": 18, "ربع كلوش": 20, "نص كلوش": 22, "كلوش كامل": 26 },
  fieldOrder: ["customer", "details", "items", "totals", "barcode"],
};
export const PRINT_DEFAULTS: Any = { size: "80", sizeTailoring: "", sizeAlteration: "", sizeStore: "", customWidthMm: 80, customHeightMm: 0, marginMm: 4 };
/* درج الكاشير: mode=printer يعني موصولاً بسلك الدرج (RJ) في الطابعة الحرارية
   ويُفتح بأمر ESC/POS عبرها، وmode=bluetooth درج مستقل مقترن بالجهاز.
   openOnPrint يحدده المالك من الإعدادات: يفتح الدرج عند طباعة الفاتورة أو لا. */
export const DRAWER_DEFAULTS: Any = { mode: "printer", openOnPrint: false, pin: 2 };
export const drawerCfg = (settings: Any): Any => ({ ...DRAWER_DEFAULTS, ...(settings?.cashDrawer || {}) });
export const SCANNER_DEFAULTS: Any = {
  cameraEnabled: true, wedgeEnabled: true, suffix: "enter", speedThresholdMs: 50,
  preferredCamera: "environment", beep: true, vibrate: true, confirmAdvance: true,
};
/* تخصيص نماذج الفواتير لكل نوع: إظهار/إخفاء، إلزامي، ترتيب، خانات مخصصة */
export const FORM_FIELDS: Record<string, [string, string][]> = {
  tailoring: [["phone", "رقم الجوال"], ["dueDate", "موعد التسليم"],
    ...MEASURE_FIELDS.map(([k, l]): [string, string] => [`m:${k}`, `قياس ${l}`]),
    ["additions", "الإضافات"], ["fabric", "القماش والاستهلاك"], ["notes", "ملاحظات"],
    ["discount", "الخصم"], ["payment", "قسم الدفع"]],
  alteration: [["phone", "رقم الجوال"], ["dueDate", "موعد التسليم"], ["presets", "قائمة التعديلات الجاهزة"],
    ["notes", "ملاحظات"], ["discount", "الخصم"], ["payment", "قسم الدفع"]],
  store: [...MEASURE_FIELDS.map(([k, l]): [string, string] => [`m:${k}`, `قياس ${l}`]),
    ["veil", "خيار الطرحة"], ["buttons", "خيار الأزرار"], ["notes", "ملاحظات"]],
};
export const formCfg = (settings: Any, type: string): Any => {
  const all = settings?.formCfg || {};
  return { hidden: [], required: [], order: [], custom: [], ...(all[type] || {}) };
};
export const fieldShown = (cfg: Any, key: string) => !(cfg.hidden || []).includes(key);
export const fieldRequired = (cfg: Any, key: string) => (cfg.required || []).includes(key);
export function orderedFields(type: string, cfg: Any): [string, string][] {
  const defs = FORM_FIELDS[type] || [];
  const order: string[] = cfg.order || [];
  return [...defs].sort((a, b) => {
    const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}
export function CustomFields({ cfg, values, setValues, bare }: Any) {
  const list = cfg.custom || [];
  if (!list.length) return null;
  const inner = (<>
      <h3 className="font-bold mb-2">خانات إضافية</h3>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {list.map((f: Any) => (
          <Field key={f.id} label={`${f.label}${f.required ? " *" : ""}${Number(f.price) ? ` (+${f.price})` : ""}`}>
            {f.kind === "choice" ? (
              <select aria-label={f.label} value={values[f.id] || ""} onChange={(e) => setValues({ ...values, [f.id]: e.target.value })}>
                <option value="">اختر…</option>
                {(f.options || []).map((o: string) => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input aria-label={f.label} inputMode={f.kind === "number" ? "decimal" : "text"}
                value={values[f.id] || ""} onChange={(e) => setValues({ ...values, [f.id]: e.target.value })} />
            )}
          </Field>
        ))}
      </div>
    </>);
  return bare ? <div>{inner}</div> : <section className="card3d p-4">{inner}</section>;
}
export const customTotal = (cfg: Any, values: Any) =>
  (cfg.custom || []).reduce((a: number, f: Any) => a + (values[f.id] ? Number(f.price) || 0 : 0), 0);
export const invoiceCfg = (settings: Any): Any => {
  // الألوان الافتراضية القديمة (أصفر/أخضر/بنفسجي/بني) استُبدلت بطلب المالك:
  // طرفية أخضر، سادة أحمر، طقطق أزرق، بدون طقطق بنفسجي — وأي لون خصّصه بنفسه يبقى.
  const saved = settings?.invoice?.colors || {};
  const legacy: Record<string, string[]> = { veilEdge: ["#F5C518"], veilPlain: ["#1E9E5B"], buttonsYes: ["#7C3AED"], buttonsNo: ["#8D6E63", "#795548", "#6D4C41"] };
  const colors = { ...INVOICE_DEFAULTS.colors };
  for (const k of Object.keys(colors)) {
    const v = String(saved[k] || "").toUpperCase();
    if (/^#[0-9A-F]{6}$/.test(v) && !(legacy[k] || []).includes(v)) colors[k] = v;
  }
  const kloshSizes = { ...INVOICE_DEFAULTS.kloshSizes, ...(settings?.invoice?.kloshSizes || {}) };
  return { ...INVOICE_DEFAULTS, ...(settings?.invoice || {}), colors, kloshSizes };
};
/* ترميز لوني للطرحة/الأزرار حتى يفهم الخياط دون قراءة العربية */
export function veilColor(label: string, cfg: Any): string | null {
  if (label === "طرحة طرفية") return cfg?.colors?.veilEdge || "#1E9E5B";
  if (label === "طرحة سادة" || label === "مع طرحة") return cfg?.colors?.veilPlain || "#D32F2F";
  return null; // بدون طرحة: بلا لون
}
export const KLOSH_OPTIONS = ["ستريت", "ربع كلوش", "نص كلوش", "كلوش كامل", "دبل كلوش", "ترابل كلوش"];
export const KLOSH_SIZES_DEFAULT: Record<string, number> = { "ستريت": 18, "ربع كلوش": 20, "نص كلوش": 22, "كلوش كامل": 26 };
/* القصّة مع مقاسها: ستريت — 18 (المقاسات قابلة للتعديل من الإعدادات) */
export function kloshLabel(choice: string, cfg?: Any): string {
  if (!choice) return "";
  const sizes = { ...KLOSH_SIZES_DEFAULT, ...(cfg?.kloshSizes || {}) };
  const size = sizes[choice];
  return size ? `${choice} — ${size}` : choice;
}
export const kloshColor = (cfg: Any): string => cfg?.colors?.klosh || "#E65100";
export function buttonsColor(yes: boolean, cfg: Any): string {
  return yes ? (cfg?.colors?.buttonsYes || "#1565C0") : (cfg?.colors?.buttonsNo || "#7C3AED");
}
export function ColorChip({ label, color, big }: Any) {
  if (color === "neutral") return <span className={`inline-flex items-center rounded-lg border border-[#D8C9A8] bg-[#FFFFFF] text-[#0E1F18] px-2.5 py-1 font-bold ${big ? "text-base" : ""}`}>{label}</span>;
  if (!color) return <span className="inline-flex items-center rounded-lg border-2 border-dashed border-[#C9BFA9] px-2.5 py-1 font-bold" style={{ WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as Any}>{label}</span>;
  const dark = color.toUpperCase() !== "#F5C518";
  return <span className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-bold ${big ? "text-base" : ""}`}
    style={{ background: color, color: dark ? "#fff" : "#0E1F18", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as Any}>
    <span aria-hidden="true" className="w-3 h-3 rounded-full border-2 border-white/80 shrink-0" />{label}</span>;
}
export function PrintDot({ payload, withTime }: Any) {
  const printed = !!payload?.printed;
  return <span className="inline-flex items-center gap-1.5 text-xs font-bold" title={printed ? `طُبعت ${payload.printCount || 1} مرة${payload.lastPrintedAt ? ` — آخر طباعة ${timeAr(payload.lastPrintedAt)}` : ""}` : "لم تُطبع بعد"}>
    <span aria-hidden="true" className="w-3.5 h-3.5 rounded-full border-2 border-white shadow shrink-0"
      style={{ background: printed ? "#1E9E5B" : "#D32F2F", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" } as Any} />
    {printed ? `طُبعت${payload.printCount > 1 ? ` ×${payload.printCount}` : ""}${withTime && payload.lastPrintedAt ? ` · ${timeAr(payload.lastPrintedAt)}` : ""}` : "لم تُطبع"}</span>;
}
/* علامات لونية بجانب المقاسات، عمودية تحت بعضها: الطرحة ثم الطقطق ثم الكلوش —
   تُقرأ كاملة دون قصّ ودون عربية، ولا تظهر أعلى الفاتورة أبداً */
export function ColorStripes({ payload, cfg }: Any) {
  const veilLabel = payload?.veilType || (payload?.veil ? "طرحة سادة" : "بدون طرحة");
  const vc = veilColor(veilLabel, cfg);
  const bc = buttonsColor(!!payload?.buttons, cfg);
  const bar = (label: string, color: string | null, icon?: ReactNode) => (
    <div className="w-full min-w-0 text-center font-bold py-2 px-1.5 rounded-lg border border-black/15 flex items-center justify-center gap-1 leading-snug"
      style={(color
        ? { background: color, color: color.toUpperCase() === "#F5C518" ? "#0E1F18" : "#fff", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }
        : { background: "repeating-linear-gradient(45deg,#fff 0 8px,#EFE9DD 8px 16px)", color: "#4A5A51", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }) as Any}>
      {icon}<span className="min-w-0">{label}</span>
    </div>
  );
  return <div className="flex flex-col gap-1.5 text-sm" aria-label={`علامات الألوان: ${veilLabel}، ${payload?.buttons ? "بطقطق" : "بدون طقطق"}${payload?.kloshChoice ? `، ${kloshLabel(payload.kloshChoice, cfg)}` : ""}`}>
    {bar(veilLabel, vc)}{bar(payload?.buttons ? "بطقطق" : "بدون طقطق", bc)}{payload?.kloshChoice ? bar(kloshLabel(payload.kloshChoice, cfg), kloshColor(cfg), <MeasureDiagram field="cloosh" size={20} />) : null}
  </div>;
}
export const printCfg = (settings: Any): Any => ({ ...PRINT_DEFAULTS, size: settings?.printSize || "80", ...(settings?.print || {}) });
export const scannerCfg = (settings: Any): Any => ({ ...SCANNER_DEFAULTS, ...(settings?.scanner || {}) });
export function sizeForType(settings: Any, type?: string): string {
  const p = printCfg(settings);
  const per = type === "tailoring" ? p.sizeTailoring : type === "alteration" ? p.sizeAlteration : type === "store" ? p.sizeStore : "";
  return per || p.size || "80";
}
export const PAPER_SIZES: [string, string][] = [["58", "حراري 58mm"], ["80", "حراري 80mm"], ["A5", "A5"], ["A4", "A4"], ["custom", "مقاس مخصص"]];
export function paperWidthPx(size: string, customWidthMm = 80): number {
  if (size === "58") return 220;
  if (size === "80") return 300;
  if (size === "A5") return 520;
  if (size === "A4") return 760;
  return Math.max(160, Math.min(900, Math.round((Number(customWidthMm) || 80) * 3.78)));
}
export function scanFeedback(cfg: Any) {
  if (cfg?.vibrate && typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(60);
  if (cfg?.beep) {
    try {
      const AC = (window as Any).AudioContext || (window as Any).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.frequency.value = 1560; gain.gain.value = 0.06;
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.12);
      osc.onended = () => ctx.close().catch(() => {});
    } catch { /* الصوت غير متاح */ }
  }
}
export function deviceLabel(ua: string): string {
  const u = ua || "";
  const os = /iPhone/.test(u) ? "آيفون" : /iPad/.test(u) ? "آيباد" : /Android/.test(u) ? "أندرويد"
    : /Windows/.test(u) ? "ويندوز" : /Macintosh|Mac OS/.test(u) ? "ماك" : /Linux/.test(u) ? "لينكس" : "جهاز";
  const browser = /Edg\//.test(u) ? "Edge" : /Chrome\//.test(u) ? "Chrome" : /Firefox\//.test(u) ? "Firefox"
    : /Safari\//.test(u) ? "Safari" : "متصفح";
  return `${os} · ${browser}`;
}

/* رقائق محايدة للواجهة — ألوان العلامات تظهر في الفاتورة المطبوعة فقط */
export function NeutralChips({ payload, cfg }: Any) {
  const veilLabel = payload?.veilType || (payload?.veil ? "طرحة سادة" : "بدون طرحة");
  return (
    <span className="flex flex-wrap gap-1.5">
      <ColorChip label={veilLabel} color="neutral" />
      <ColorChip label={payload?.buttons ? "بطقطق" : "بدون طقطق"} color="neutral" />
      {payload?.kloshChoice && <ColorChip label={kloshLabel(payload.kloshChoice, cfg)} color="neutral" />}
    </span>
  );
}
export const neutralChipCls = (on: boolean) =>
  `chip justify-center !py-2.5 !rounded-[14px] font-bold min-w-0 ${on ? "!bg-[#0A1A13] !text-[#EDF3EE] !border-[#0B5C46] shadow-[0_0_0_3px_rgba(11,92,70,.35),0_12px_22px_-12px_rgba(8,26,19,.65)]" : "!bg-[#FFFFFF] !text-[#0E1F18] !border-[#D3DED6]"}`;

/* تجهيز صورة موديل لتحليل AI: تصغير إلى 1280px JPEG حتى تصل بسرعة
   ووضوح كافٍ دون تجاوز حدود الإرسال، من الكاميرا أو المعرض. */
export async function photoForAi(file: File): Promise<{ dataBase64: string; mimeType: string; previewUrl: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("تعذّرت قراءة الصورة — جرّب صورة JPG أو PNG"));
      img.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    return { dataBase64: dataUrl.split(",")[1] || "", mimeType: "image/jpeg", previewUrl: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}
