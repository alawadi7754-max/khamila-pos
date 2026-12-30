import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { api, syncOutbox } from "./api";
import { enqueuePrint, subscribePrintQueue, getPrintQueueStatus, retryFailedPrints, clearFailedPrints } from "./printQueue";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
  type Any, fmt, fmtN, dateAr, timeAr, TYPE_AR, MEASURE_FIELDS, MeasureDiagram, MeasureField, Modal, Field, StatusBadges,
  BarcodeBars, QrImg, download, Empty, invoiceCfg, ColorStripes, NeutralChips, neutralChipCls, PrintDot, KLOSH_OPTIONS, kloshLabel, formCfg, fieldShown, fieldRequired, CustomFields, customTotal, printCfg, scannerCfg, drawerCfg, sizeForType, paperWidthPx, PAPER_SIZES, scanFeedback,
} from "./ui";
import {
  Plus, Trash2, Search, Ruler, Scissors, Printer, MessageCircle, Wallet, Camera,
  ScanBarcode, CheckCircle2, HandCoins, XCircle, Pencil, Copy, Sparkles
} from "lucide-react";
import { printerConnected, printViaBluetooth, escposForInvoice, onBleScan, ensurePrinterConnected, hasSavedPrinter, bluetoothSupported, PRINTER_SETUP_DIRECTED_KEY, drawerKickBytes, maybeOpenDrawerOnPrint } from "./bluetooth";
import atelierImg from "./assets/atelier.jpg";
import sewingImg from "./assets/sewing.jpg";
const FIELDS = actionFields<typeof Actions>();

const errMsg = (e: Any) => {
  const m = String(e?.message || "");
  // قرار نهائي: لا رسالة انتهاء جلسة أبداً — أي صياغة قديمة من خادم لم يُحدَّث
  // بعد تُستبدل هنا قبل أن تصل الشاشة.
  if (/انتهت\s+جل/.test(m)) return "تعذّر إتمام الطلب على الخادم الآن — عملك محفوظ على الجهاز، واصل العمل وستُزامَن العمليات تلقائياً.";
  return m || "حدث خطأ غير متوقع";
};

function RowEditor({ rows, setRows, namePh, withQty }: { rows: Any[]; setRows: (r: Any[]) => void; namePh: string; withQty?: boolean }) {
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex gap-2 items-start bg-white border border-[#DCE4DE] rounded-xl p-2.5">
          <div className="flex-1 grid grid-cols-2 gap-2">
            <input aria-label="الاسم" placeholder={namePh} value={r.name} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
            <input aria-label="التفاصيل" placeholder="التفاصيل" value={r.details || ""} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, details: e.target.value } : x))} />
            {withQty && <input aria-label="الكمية" type="text" inputMode="decimal" min="1" placeholder="الكمية" value={r.qty ?? 1} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, qty: Number(e.target.value) } : x))} />}
            <input aria-label="السعر" type="text" inputMode="decimal" min="0" step="any" placeholder="السعر" value={r.price ?? ""} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, price: Number(e.target.value) } : x))} />
          </div>
          <button type="button" aria-label="حذف السطر" className="w-10 h-11 grid place-items-center text-[#B3402E]" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
            <Trash2 size={18} />
          </button>
        </div>
      ))}
      <button type="button" className="btn btn-ghost w-full !min-h-[42px]" onClick={() => setRows([...rows, { name: "", details: "", price: 0, qty: 1 }])}>
        <Plus size={17} /> إضافة خانة
      </button>
    </div>
  );
}

export function Cashier({ state, user, initialType, editInvoice, presetCustomer, onSaved, toast }: Any) {
  const settings = state.settings;
  const cur = settings.currency;
  const [type, setType] = useState<string>(editInvoice?.type || initialType || "tailoring");
  const p0 = editInvoice?.payload || {};
  const [customerName, setCustomerName] = useState(editInvoice?.customerName || presetCustomer?.name || "");
  const [phone, setPhone] = useState(editInvoice?.phone || presetCustomer?.phone || "");
  const [dueDate, setDueDate] = useState(editInvoice?.dueDate || "");
  const [measurements, setMeasurements] = useState<Any>(p0.measurements || presetCustomer?.measurements || {});
  const [additions, setAdditions] = useState<Any[]>(p0.additions || []);
  const [items, setItems] = useState<Any[]>(p0.items || []);
  const [basePrice, setBasePrice] = useState<number>(p0.basePrice || 0);
  const [discount, setDiscount] = useState<number>(p0.discount || 0);
  const [fabricName, setFabricName] = useState(p0.fabricName || "");
  const [fabricColor, setFabricColor] = useState(p0.fabricColor || "");
  const [fabricSource, setFabricSource] = useState(p0.fabricSource || "من المشغل");
  const [fabricItemId, setFabricItemId] = useState<number>(p0.fabricItemId || 0);
  const [fabricQty, setFabricQty] = useState<number>(p0.fabricQty || 0);
  const [stockOverrideReason, setStockOverrideReason] = useState("");
  const [notes, setNotes] = useState(p0.notes || "");
  const [cash, setCash] = useState<number>(0);
  const [card, setCard] = useState<number>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [custQuery, setCustQuery] = useState("");
  const [customVals, setCustomVals] = useState<Any>(p0.customVals || {});
  const fc = formCfg(settings, type);
  const show = (k: string) => fieldShown(fc, k);
  const req = (k: string) => fieldRequired(fc, k);
  const custTotal = customTotal(fc, customVals);

  const fabricItems = state.inventory.filter((i: Any) => i.ownerType === "workshop");
  const fabricItem = fabricItems.find((i: Any) => i.id === fabricItemId);

  const subtotal = custTotal + (type === "tailoring" ? (Number(basePrice) || 0) : 0)
    + (type === "alteration" ? items.reduce((a, i) => a + (Number(i.price) || 0) * (Number(i.qty) || 1), 0) : 0)
    + (type === "tailoring" ? additions.reduce((a, i) => a + (Number(i.price) || 0), 0) : 0);
  let total = Math.max(0, subtotal - (Number(discount) || 0));
  let tax = 0;
  if (settings.taxEnabled) {
    const rate = Number(settings.taxRate) || 0;
    if (settings.pricesIncludeTax) tax = total - total / (1 + rate / 100);
    else { tax = total * rate / 100; total += tax; }
  }
  const paidNow = (Number(cash) || 0) + (Number(card) || 0);
  const alreadyPaid = editInvoice?.paid || 0;
  const remaining = Math.max(0, total - alreadyPaid - paidNow);

  const walletMatches = useMemo(() => {
    const q = custQuery.trim();
    if (q.length < 2) return [];
    return state.customers.filter((c: Any) => c.name.includes(q) || c.phone.includes(q)).slice(0, 6);
  }, [custQuery, state.customers]);

  function pickCustomer(c: Any) {
    setCustomerName(c.name); setPhone(c.phone); setMeasurements(c.measurements || {});
    if (Array.isArray(c.usualAdditions) && c.usualAdditions.length) setAdditions(c.usualAdditions);
    setCustQuery("");
    toast(`تم تحميل مقاسات ${c.name} من محفظة المقاسات`);
  }

  async function save() {
    setError("");
    if (!customerName.trim()) { setError("أدخل اسم العميل"); return; }
    if (show("phone") && !phone.trim()) { setError(type === "tailoring" ? "أدخل رقم جوال العميل لحفظ مقاساته في المحفظة" : "أدخل رقم جوال العميل"); return; }
    for (const f of fc.custom || []) if (f.required && !String(customVals[f.id] || "").trim()) { setError(`خانة «${f.label}» إلزامية`); return; }
    if (req("dueDate") && show("dueDate") && !dueDate) { setError("موعد التسليم إلزامي"); return; }
    for (const [k, label] of MEASURE_FIELDS) if (req(`m:${k}`) && show(`m:${k}`) && !measurements[k]) { setError(`قياس ${label} إلزامي`); return; }
    if (type === "alteration" && items.filter((i) => i.name.trim()).length === 0) { setError("أضف تعديلاً واحداً على الأقل"); return; }
    if (total <= 0) { setError("أدخل سعر الفاتورة"); return; }
    setBusy(true);
    try {
      const isAlt = type === "alteration";
      const payload: Any = isAlt ? {
        // فاتورة التعديلات نظيفة تماماً: لا قماش، لا لون، لا إضافات، لا قياسات محفظة
        measurements: {}, additions: [], customVals, customTotal: custTotal, items: items.filter((i) => i.name.trim()),
        basePrice: 0, discount: Number(discount) || 0, notes,
        fabricName: "", fabricColor: "", fabricSource: "", fabricItemId: null, fabricQty: 0,
        stockOverrideReason: "", veil: false, cloosh: "", modelSnapshot: null, storeName: "",
      } : {
        measurements, additions: additions.filter((a) => a.name.trim()), items: [], customVals, customTotal: custTotal,
        basePrice: Number(basePrice) || 0, discount: Number(discount) || 0, notes,
        fabricName, fabricColor, fabricSource, fabricItemId: fabricItemId || null, fabricQty: Number(fabricQty) || 0,
        stockOverrideReason, veil: false, cloosh: "", modelSnapshot: null, storeName: "",
      };
      const res = await api.saveInvoice({
        actorId: user.id, id: editInvoice?.id, type: type as "tailoring" | "alteration", customerName: customerName.trim(), phone,
        storeId: null, modelId: null,
        dueDate, payload, cash: Number(cash) || 0, card: Number(card) || 0,
      });
      onSaved(res, type);
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }

  const typeCards: [string, string, string, string][] = [
    ["tailoring", "تفصيل عبايات", "قياسات ومحفظة وقماش", atelierImg],
    ["alteration", "تعديلات عبايات", "قائمة جاهزة وخانات مخصصة", sewingImg],
  ];

  return (
    <div className="fade-up">
      {!editInvoice && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 mb-3">
          {typeCards.map(([t, title, sub, img]) => (
            <button key={t} type="button" onClick={() => setType(t)} aria-pressed={type === t}
              className={`relative overflow-hidden rounded-2xl text-right min-h-[72px] sm:min-h-[96px] border-2 transition ${type === t ? "border-[#0B5C46] shadow-lg" : "border-transparent opacity-80"}`}>
              <img src={img} alt={title} className="absolute inset-0 w-full h-full object-cover" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
              <span className="relative block p-3 mt-4 sm:mt-8 text-white">
                <span className="font-bold block text-[15px] sm:text-lg">{title}</span>
                <span className="text-[11px] sm:text-xs text-white/85">{sub}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      <section className="card3d one-box p-3.5 sm:p-5 pb-20 lg:pb-5" aria-label={`خانة فاتورة ${TYPE_AR[type]} الموحدة`}>
      <div className="grid lg:grid-cols-[1fr_320px] gap-x-5 items-start">
        <div className="divide-y divide-[#E8EFEA]">
          <div className="pb-3.5">
              <h3 className="font-bold flex items-center gap-2 mb-2"><Wallet size={18} className="text-[#0B5C46]" /> {type === "tailoring" ? "العميل ومحفظة المقاسات" : "بيانات العميل"}</h3>
              {type === "tailoring" && <div className="relative">
                <Search size={17} className="absolute right-3 top-3.5 text-[#68766D]" />
                <input aria-label="بحث في محفظة المقاسات" placeholder="ابحث بالاسم أو رقم الجوال لاستخدام مقاسات سابقة…" className="!pr-10"
                  value={custQuery} onChange={(e) => setCustQuery(e.target.value)} />
                {walletMatches.length > 0 && (
                  <div className="absolute z-20 inset-x-0 mt-1 bg-white border border-[#DCE4DE] rounded-xl shadow-xl overflow-hidden">
                    {walletMatches.map((c: Any) => (
                      <button key={c.id} type="button" onClick={() => pickCustomer(c)} className="w-full text-right px-4 py-3 hover:bg-[#FFFFFF] border-b border-[#E4ECE6] last:border-0">
                        <span className="font-bold">{c.name}</span> <span className="num text-sm text-[#68766D]">{c.phone}</span>
                        <span className="block text-xs text-[#084A38]">استخدام المقاسات السابقة</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>}
              <div className="grid sm:grid-cols-3 gap-3 mt-3">
                <Field label="اسم العميل *"><input {...FIELDS.saveInvoice.customerName} aria-label="اسم العميل" value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></Field>
                {show("phone") && <Field label="رقم الجوال *"><input aria-label="رقم الجوال" inputMode="tel" dir="ltr" className="text-left" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>}
                {show("dueDate") && <Field label={`موعد التسليم المتوقع${req("dueDate") ? " *" : ""}`}><input aria-label="موعد التسليم" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>}
              </div>
            </div>

          {type === "tailoring" && (
            <div className="py-3.5">
              <h3 className="font-bold flex items-center gap-2 mb-2"><Ruler size={18} className="text-[#0B5C46]" /> القياسات</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {MEASURE_FIELDS.filter(([k]) => show(`m:${k}`)).map(([k, label]) => (
                  <MeasureField key={k} field={k} label={`${label}${req(`m:${k}`) ? " *" : ""}`}>
                    <input aria-label={label} inputMode="decimal" placeholder="—" value={measurements[k] ?? ""}
                      onChange={(e) => setMeasurements({ ...measurements, [k]: e.target.value })} />
                  </MeasureField>
                ))}
              </div>
              <p className="text-xs text-[#68766D] mt-2">تُحفظ القياسات تلقائياً في ملف العميل بمحفظة المقاسات مع سجل تاريخي.</p>
            </div>
          )}

          {type === "alteration" && (
            <div className="py-3.5">
              <h3 className="font-bold flex items-center gap-2 mb-2"><Scissors size={18} className="text-[#0B5C46]" /> قائمة التعديلات</h3>
              {show("presets") && <div className="flex flex-wrap gap-2 mb-3">
                {(settings.alterationTypes || []).map((t: string) => (
                  <button key={t} type="button" className="chip" onClick={() => setItems([...items, { name: t, details: "", price: 0, qty: 1 }])}>
                    <Plus size={14} /> {t}
                  </button>
                ))}
              </div>}
              <RowEditor rows={items} setRows={setItems} namePh="اسم التعديل" withQty />
              <p className="text-xs text-[#68766D] mt-2">أنواع جديدة تُضاف من الإعدادات دون تعديل البرمجة، والخانات المخصصة غير محدودة.</p>
            </div>
          )}

          {type === "tailoring" && show("additions") && (
          <div className="py-3.5">
            <h3 className="font-bold mb-2">الإضافات والتفاصيل الخاصة</h3>
            <RowEditor rows={additions} setRows={setAdditions} namePh="مثال: تركيب أساور / تطريز" />
          </div>)}
          {type === "tailoring" && show("fabric") && (
          <div className="py-3.5">
            <h3 className="font-bold mb-2">القماش والاستهلاك</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <Field label="اسم القماش"><input aria-label="اسم القماش" value={fabricName} onChange={(e) => setFabricName(e.target.value)} /></Field>
              <Field label="لون القماش"><input aria-label="لون القماش" value={fabricColor} onChange={(e) => setFabricColor(e.target.value)} /></Field>
              <Field label="مصدر القماش">
                <select aria-label="مصدر القماش" value={fabricSource} onChange={(e) => setFabricSource(e.target.value)}>
                  <option>من المشغل</option><option>من العميل</option><option>طلب خاص</option>
                </select></Field>
              <Field label="صنف من مخزون المشغل">
                <select aria-label="صنف المخزون" value={fabricItemId} onChange={(e) => setFabricItemId(Number(e.target.value))}>
                  <option value={0}>بدون ربط بالمخزون</option>
                  {fabricItems.map((i: Any) => <option key={i.id} value={i.id}>{i.name}{i.color ? ` — ${i.color}` : ""} (المتاح {fmtN(i.qty)} {i.unit})</option>)}
                </select>
              </Field>
              <Field label="الكمية المطلوبة بالمتر"><input aria-label="كمية القماش" type="text" inputMode="decimal" min="0" step="any" value={fabricQty || ""} onChange={(e) => setFabricQty(Number(e.target.value))} /></Field>
            </div>
            {fabricItem && fabricQty > fabricItem.qty && (
              <div className="mt-3 bg-[#fbeae6] border border-[#f0cfc7] rounded-xl p-3 text-sm">
                <b className="text-[#B3402E]">تنبيه: الكمية غير متوفرة</b> — المتاح {fmtN(fabricItem.qty)} {fabricItem.unit} والمطلوب {fmtN(fabricQty)}.
                <input aria-label="سبب تجاوز المخزون" placeholder="سبب التجاوز (بصلاحية تعديل المخزون فقط)" className="mt-2" value={stockOverrideReason} onChange={(e) => setStockOverrideReason(e.target.value)} />
              </div>
            )}
            <p className="text-xs text-[#68766D] mt-2">يُخصم القماش مرة واحدة فقط عند اعتماد الفاتورة، وتعديلها يعدّل الفرق دون خصم مزدوج.</p>
          </div>)}

          <div className="py-3.5 empty:hidden"><CustomFields bare cfg={fc} values={customVals} setValues={setCustomVals} /></div>
          {show("notes") && <div className="pt-3.5">
            <Field label="ملاحظات"><textarea aria-label="ملاحظات" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>}
        </div>

        <aside className="border-t border-[#E8EFEA] mt-3.5 pt-3.5 lg:border-t-0 lg:mt-0 lg:pt-0 lg:border-s lg:border-[#E8EFEA] lg:ps-5 lg:sticky lg:top-4">
          <h3 className="font-bold text-lg">الدفع والتحصيل</h3>
          <div className="grid grid-cols-2 gap-3 mt-3">
            {type === "tailoring" && <Field label="سعر التفصيل الأساسي">
              <input aria-label="السعر الأساسي" type="text" inputMode="decimal" min="0" step="any" value={basePrice || ""} onChange={(e) => setBasePrice(Number(e.target.value))} /></Field>}
            {show("discount") && <Field label="خصم"><input aria-label="خصم" type="text" inputMode="decimal" min="0" step="any" value={discount || ""} onChange={(e) => setDiscount(Number(e.target.value))} /></Field>}
          </div>
          <dl className="mt-4 space-y-1.5 text-[15px]">
            <div className="flex justify-between"><dt className="text-[#68766D]">المجموع الفرعي</dt><dd className="num font-semibold">{fmt(subtotal, cur)}</dd></div>
            {discount > 0 && <div className="flex justify-between"><dt className="text-[#68766D]">الخصم</dt><dd className="num">-{fmt(discount, cur)}</dd></div>}
            {settings.taxEnabled && <div className="flex justify-between"><dt className="text-[#68766D]">الضريبة {settings.taxRate}%{settings.pricesIncludeTax ? " (شاملة)" : ""}</dt><dd className="num">{fmt(tax, cur)}</dd></div>}
            <div className="flex justify-between text-xl font-bold stitch pt-2"><dt>الإجمالي</dt><dd className="num">{fmt(total, cur)}</dd></div>
            {alreadyPaid > 0 && <div className="flex justify-between"><dt className="text-[#68766D]">مدفوع سابقاً</dt><dd className="num">{fmt(alreadyPaid, cur)}</dd></div>}
          </dl>
          {!editInvoice && show("payment") && (
            <>
              <div className="flex gap-2 mt-4">
                <button type="button" className="chip flex-1 justify-center" onClick={() => { setCash(total); setCard(0); }}>كامل كاش</button>
                <button type="button" className="chip flex-1 justify-center" onClick={() => { setCard(total); setCash(0); }}>كامل شبكة</button>
                <button type="button" className="chip flex-1 justify-center" onClick={() => { setCash(0); setCard(0); }}>مؤجل</button>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-3">
                <Field label="نقداً (كاش)"><input aria-label="مدفوع نقداً" type="text" inputMode="decimal" min="0" step="any" value={cash || ""} onChange={(e) => setCash(Number(e.target.value))} /></Field>
                <Field label="شبكة (بطاقة)"><input aria-label="مدفوع شبكة" type="text" inputMode="decimal" min="0" step="any" value={card || ""} onChange={(e) => setCard(Number(e.target.value))} /></Field>
              </div>
              <p className="text-sm mt-2">المتبقي: <b className={`num ${remaining > 0 ? "text-[#B07C24]" : "text-[#1E7A52]"}`}>{fmt(remaining, cur)}</b>
                {paidNow === 0 && total > 0 && <span className="block text-xs text-[#68766D]">دفع مؤجل على الحساب — يحتاج صلاحية خاصة.</span>}</p>
            </>
          )}
          {error && <p role="alert" className="mt-3 bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
          <button type="button" className="btn btn-ink w-full mt-4 !py-3.5 text-base shadow-xl fixed inset-x-3 bottom-safe-offset-20 z-30 lg:static lg:inset-x-auto" disabled={busy} onClick={save}>
            {busy ? "جارٍ الحفظ…" : editInvoice ? "حفظ تعديل الفاتورة" : `اعتماد فاتورة ${TYPE_AR[type]}`}
          </button>
          <p className="text-xs text-[#68766D] text-center mt-2">الموظف المسجّل: {user.displayName}</p>
        </aside>
      </div>
      </section>
    </div>
  );
}

/* لا نُصدر أبداً رابطاً على نطاق داخلي غير قابل للوصول خارج التطبيق.
   الأساس العام: إعداد المدير إن وُجد، وإلا أصل الصفحة إن كان عاماً،
   وإلا رابط التطبيق المثبّت الرسمي — فلا تُرسل رسالة تتبع بلا رابط أبداً. */
const INTERNAL_HOST = /(^|\.)(metaaivm\.com|localhost|artifact-capture\.invalid)$|^(127\.|192\.168\.|10\.)/;
export const DEFAULT_PUBLIC_BASE = "https://khamila.khamila.workers.dev";
export function publicBase(override?: string): string {
  const clean = (u: string) => (u.split("#")[0] ?? u).replace(/\/$/, "");
  if (override) {
    try { const u = new URL(override); if (/^https?:$/.test(u.protocol) && !INTERNAL_HOST.test(u.hostname)) return clean(override); } catch { /* غير صالح */ }
  }
  if (typeof window === "undefined") return DEFAULT_PUBLIC_BASE;
  return INTERNAL_HOST.test(window.location.hostname) ? DEFAULT_PUBLIC_BASE : clean(window.location.href);
}
export function trackingUrl(token: string, override?: string) {
  const base = publicBase(override);
  return base ? `${base}#track=${encodeURIComponent(token)}` : "";
}
export function whatsappLink(state: Any, inv: Any) {
  const s = state.settings;
  const status = inv.cancelled ? "ملغاة" : inv.receiptStatus === "received" ? "تم الاستلام"
    : inv.productionStatus === "ready" ? "جاهز للتسليم" : "قيد التنفيذ";
  const url = trackingUrl(inv.trackingToken, s.publicBaseUrl);
  let msg = (s.whatsappTemplate || "مرحباً {name}، طلبك {number} حالته {status}. لمتابعة طلبك اضغط الرابط:\n{link}")
    .replace("{name}", inv.customerName).replace("{number}", inv.number).replace("{status}", status);
  // الرابط كاملاً في سطر مستقل دون أي علامات حوله حتى يتعرف عليه واتساب كرابط قابل للضغط
  msg = url ? (msg.includes("{link}") ? msg.replace("{link}", `\n${url}\n`) : `${msg}\n${url}`)
            : msg.replace("{link}", "").trim(); // بلا رابط عام: لا نرسل رابطاً ميتاً
  msg = msg.replace(/\n{3,}/g, "\n\n").trim();
  const phone = (inv.phone || "").replace(/[^\d]/g, "").replace(/^0/, "966");
  return { href: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}` : "", msg, url };
}

/* لا يُرسل رابط متابعة أبداً قبل التأكد أنه يعمل على الخادم الذي يشير
   إليه الرابط نفسه: الفاتورة تُحفظ على الجهاز أولاً ثم تُزامَن، فإرسال
   الرابط فور الحفظ كان يوصل العميل إلى «رابط المتابعة غير صحيح».
   نزامن الآن، ثم نتحقق من الرابط ذاته، ولا نفتح واتساب إلا بعد نجاحه. */
async function verifyTrackingOnServer(state: Any, inv: Any): Promise<boolean> {
  const url = trackingUrl(inv.trackingToken, state.settings.publicBaseUrl);
  if (!url || !inv.trackingToken) return false;
  for (let attempt = 0; attempt < 4; attempt++) {
    try { await syncOutbox(); } catch { /* التحقق التالي هو الحكم */ }
    try {
      const u = new URL(url);
      if (typeof window !== "undefined" && u.origin === window.location.origin) {
        await api.getTracking({ token: inv.trackingToken });
      } else {
        const res = await fetch(`${u.origin}/api/action`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "getTracking", args: { token: inv.trackingToken } }),
        });
        const json: Any = await res.json().catch(() => null);
        if (!res.ok || json?.error || !json?.result) throw new Error(json?.error || "verify failed");
      }
      return true;
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1800));
    }
  }
  return false;
}
export async function openTrackingWhatsapp(state: Any, inv: Any, toast: (m: string) => void) {
  const wa = whatsappLink(state, inv);
  if (!wa.href) { toast("لا يوجد رقم جوال للإرسال"); return; }
  const win = window.open("", "_blank");
  toast("جارٍ تأكيد الطلب على الخادم قبل إرسال رابط المتابعة…");
  if (await verifyTrackingOnServer(state, inv)) {
    if (win) win.location.href = wa.href;
    else window.open(wa.href, "_blank");
  } else {
    win?.close();
    toast("الطلب لم يصل الخادم بعد — تحقق من الاتصال ثم أعد الإرسال، حتى لا يصل العميل رابط لا يعمل");
  }
}
export async function copyTrackingMessage(state: Any, inv: Any, toast: (m: string) => void) {
  toast("جارٍ تأكيد الطلب على الخادم قبل نسخ رابط المتابعة…");
  if (await verifyTrackingOnServer(state, inv)) {
    await navigator.clipboard?.writeText(whatsappLink(state, inv).msg);
    toast("تم نسخ رسالة المتابعة ورابطها المؤكد");
  } else {
    toast("الطلب لم يصل الخادم بعد — تحقق من الاتصال ثم أعد النسخ، حتى لا يصل العميل رابط لا يعمل");
  }
}

export function InvoicePrint({ state, inv, size, copies }: Any) {
  const s = state.settings;
  const cfg = invoiceCfg(s);
  const pc = printCfg(s);
  const cur = s.currency;
  const p = inv.payload || {};
  const store = state.stores.find((x: Any) => x.id === inv.storeId);
  const effSize = size || sizeForType(s, inv.type);
  const width = paperWidthPx(effSize, pc.customWidthMm);
  const baseFs = effSize === "58" || effSize === "80" || effSize === "custom" ? 12 : 14;
  const fs = Math.round(baseFs * (Number(cfg.fontScale) || 100) / 100 * 10) / 10;
  const marginPx = Math.round((Number(pc.marginMm) ?? 4) * 3.78);
  const nCopies = Math.max(1, Math.min(5, Number(copies ?? cfg.copies) || 1));
  const isStore = inv.type === "store"; // فاتورة المتجر المطبوعة: مواصفات الطلب فقط، بلا أي سعر أو إجمالي
  const rows: [string, string, string][] = [];
  if (cfg.showMeasurements && inv.type !== "alteration" && p.measurements) for (const [k, label] of MEASURE_FIELDS) if (p.measurements[k] && !(k === "cloosh" && p.kloshChoice)) rows.push([k, label, String(p.measurements[k])]);
  if (p.cloosh && !p.kloshChoice && !p.measurements?.cloosh) rows.push(["cloosh", "الكلوش", p.cloosh]);

  if (inv.type !== "alteration" && p.fabricName) rows.push(["", "القماش", `${p.fabricName}${p.fabricColor ? " — " + p.fabricColor : ""}`]);

  const blocks: Record<string, Any> = {
    customer: (
      <dl key="customer" className="mt-3 space-y-1">
        <div className="flex justify-between"><dt className="text-[#68766D]">العميل</dt><dd className="font-bold">{inv.customerName}</dd></div>
        {cfg.showCustomerPhone && inv.phone && <div className="flex justify-between"><dt className="text-[#68766D]">الجوال</dt><dd className="num">{inv.phone}</dd></div>}
        {cfg.showDueDate && inv.dueDate && <div className="flex justify-between"><dt className="text-[#68766D]">موعد التسليم</dt><dd>{dateAr(inv.dueDate)}</dd></div>}
      </dl>
    ),
    // المقاسات، وبجانبها علامات الألوان عمودية تحت بعضها (طرحة/طقطق/كلوش) —
    // تحت صورة الموديل وبيانات العميلة، لا أعلى الفاتورة
    details: (rows.length > 0 || isStore) ? (
      <div key="details" className="mt-2 flex items-start gap-2.5">
        {rows.length > 0 && (
          <dl className="flex-1 min-w-0 space-y-1">
            {rows.map(([field, k, v]) => <div key={k} className="flex justify-between items-center gap-2"><dt className="text-[#68766D] flex items-center gap-1.5">{field ? <MeasureDiagram field={field} size={24} /> : null}{k}</dt><dd className="font-semibold num">{v}</dd></div>)}
          </dl>
        )}
        {isStore && <div className={rows.length > 0 ? "w-[42%] shrink-0" : "w-full"}><ColorStripes payload={p} cfg={cfg} /></div>}
      </div>
    ) : null,
    items: (p.items?.length > 0 || (cfg.showAdditions && inv.type !== "alteration" && p.additions?.length > 0) || (!isStore && inv.type !== "alteration" && p.basePrice > 0)) ? (
      <div key="items" className="stitch mt-3 pt-2 space-y-1">
        {!isStore && inv.type !== "alteration" && p.basePrice > 0 && <div className="flex justify-between"><span>السعر الأساسي</span><span className="num">{fmt(p.basePrice, cur)}</span></div>}
        {(p.items || []).map((i: Any, j: number) => <div key={j} className="flex justify-between gap-2"><span>{i.name}{i.details ? ` — ${i.details}` : ""}{(i.qty || 1) > 1 ? ` ×${i.qty}` : ""}</span>{!isStore && <span className="num">{fmt((i.price || 0) * (i.qty || 1), cur)}</span>}</div>)}
        {cfg.showAdditions && (inv.type === "alteration" ? [] : (p.additions || [])).map((i: Any, j: number) => <div key={j} className="flex justify-between gap-2"><span>{i.name}{i.details ? ` — ${i.details}` : ""}</span>{!isStore && <span className="num">{fmt(i.price || 0, cur)}</span>}</div>)}
        {cfg.showNotes && p.notes && <p className="kh-copyable mt-2 text-xs bg-[#FFFFFF] rounded-lg p-2">ملاحظات: {p.notes}</p>}
      </div>
    ) : (cfg.showNotes && p.notes ? <p key="items" className="kh-copyable mt-2 text-xs bg-[#FFFFFF] rounded-lg p-2">ملاحظات: {p.notes}</p> : null),
    totals: isStore ? null : (
      <dl key="totals" className="stitch mt-3 pt-2 space-y-1">
        <div className="flex justify-between"><dt>المجموع الفرعي</dt><dd className="num">{fmt(inv.subtotal, cur)}</dd></div>
        {inv.discount > 0 && <div className="flex justify-between"><dt>الخصم</dt><dd className="num">-{fmt(inv.discount, cur)}</dd></div>}
        {s.taxEnabled && s.showTaxOnInvoice && <div className="flex justify-between"><dt>الضريبة {s.taxRate}%</dt><dd className="num">{fmt(inv.taxAmount, cur)}</dd></div>}
        <div className="flex justify-between font-bold text-base"><dt>الإجمالي</dt><dd className="num">{fmt(inv.total, cur)}</dd></div>
        {cfg.showPayment && <div className="flex justify-between"><dt>المدفوع</dt><dd className="num">{fmt(inv.paid, cur)}</dd></div>}
        {cfg.showRemaining && <div className="flex justify-between font-bold"><dt>المتبقي</dt><dd className="num">{fmt(inv.remaining, cur)}</dd></div>}
      </dl>
    ),
    barcode: inv.trackingToken ? (
      <div key="barcode">
        {cfg.showQr && <div className="mt-4"><QrImg text={trackingUrl(inv.trackingToken, s.publicBaseUrl) || inv.trackingToken} size={effSize === "58" ? 84 : 110} /></div>}
        {cfg.showBarcode && <div className="mt-2"><BarcodeBars code={inv.barcode} height={36} /></div>}
        {(cfg.showQr || cfg.showBarcode) && <p className="text-center text-[10px] text-[#68766D] mt-1">رمز متابعة الطلب: <span className="num break-all">{inv.trackingToken}</span></p>}
      </div>
    ) : <p key="barcode" className="text-center text-xs font-semibold text-[#084A38] mt-4">فاتورة محفوظة دون اتصال — الرقم والباركود ورابط المتابعة بعد المزامنة</p>,
  };
  const order: string[] = Array.isArray(cfg.fieldOrder) && cfg.fieldOrder.length
    ? [...cfg.fieldOrder.filter((k: string) => k in blocks), ...Object.keys(blocks).filter((k) => !cfg.fieldOrder.includes(k))]
    : Object.keys(blocks);

  const oneCopy = (copyIdx: number) => (
    <div key={copyIdx} className="bg-white text-[#0E1F18] mx-auto shadow-lg border border-[#DCE4DE]"
      style={{ width, maxWidth: "100%", fontSize: fs, padding: marginPx, breakAfter: copyIdx < nCopies - 1 ? "page" : undefined }}>
      <div className="text-center">
        {cfg.showLogo && (s.invoiceLogoUrl
          ? <img src={s.invoiceLogoUrl} alt="لوقو المنشأة" className="mx-auto object-contain" style={{ maxHeight: fs * 4.2, maxWidth: "72%" }} />
          : <>
            <div className="serif-latin font-bold" style={{ fontSize: fs * 2 }}>K<span className="text-[#0B5C46]">H</span></div>
            <div className="serif-latin text-[10px] tracking-[.4em] text-[#68766D]">KHAMILA</div>
          </>)}
        <div className="font-bold mt-1">{s.businessName}</div>
        {cfg.showPhone && s.phone && <div className="num text-xs">{s.phone}</div>}
        {cfg.showAddress && s.address && <div className="text-xs">{s.address}</div>}
        {cfg.showWebsite && s.website && <div className="num text-xs">{s.website}</div>}
        {!isStore && cfg.showTaxNumber && s.taxEnabled && s.vatNumber && <div className="text-xs">الرقم الضريبي: <span className="num">{s.vatNumber}</span></div>}
        <div className="gold-line my-3" />
        <div className="font-bold">فاتورة {TYPE_AR[inv.type]}{store ? ` — ${store.name}` : ""}</div>
        <div className="num text-sm">{inv.number}</div>
        <div className="text-xs text-[#68766D]">{timeAr(inv.createdAt)}</div>
        {nCopies > 1 && <div className="text-[10px] text-[#68766D]">نسخة {copyIdx + 1} من {nCopies}</div>}
      </div>
      {p.modelSnapshot?.imageUrl && <img src={p.modelSnapshot.imageUrl} alt={`صورة موديل ${p.modelSnapshot.name || ""}`} className="w-full max-h-64 object-cover rounded-lg my-3" loading="eager" />}
      {p.modelSnapshot?.name && <p className="text-center font-bold">{p.modelSnapshot.name}{p.modelSnapshot.sku ? <span className="num text-xs text-[#68766D]"> · {p.modelSnapshot.sku}</span> : null}</p>}
      {(p.modelSnapshot?.description || p.modelSnapshot?.notes) && <p className="kh-copyable text-center text-sm text-[#5c574f] mt-1">{p.modelSnapshot.description || p.modelSnapshot.notes}</p>}
      {p.source === "salla" && p.salla && (
        <div className="mt-2 border border-[#B9CFC2] rounded-lg p-2 text-xs space-y-1">
          <p className="font-bold text-center">طلب سلة رقم <span className="num">{p.salla.referenceId}</span>{p.salla.size ? <> · المقاس: {p.salla.size}</> : null}</p>
          {(p.salla.options || []).map((o: Any, i: number) => (
            <div key={i} className="flex justify-between gap-2"><span className="text-[#68766D]">{o.name}</span><span className="font-semibold">{o.value}</span></div>
          ))}
          {p.salla.orderNote && <p className="kh-copyable bg-[#FFFFFF] rounded-lg p-1.5">ملاحظات العميلة: {p.salla.orderNote}</p>}
          {p.salla.itemNote && <p className="kh-copyable bg-[#FFFFFF] rounded-lg p-1.5">ملاحظة على المنتج: {p.salla.itemNote}</p>}
          {p.needsReview && <p className="font-bold text-[#B3402E]">منتج سلة بانتظار الربط بموديل — السعر لم يُحدد بعد</p>}
        </div>
      )}
      {order.map((k) => blocks[k])}
      {s.footerText && <p className="text-center text-[11px] text-[#68766D] mt-3">{s.footerText}</p>}
    </div>
  );
  return <div id="kh-print" className="space-y-4">{Array.from({ length: nCopies }, (_, i) => oneCopy(i))}</div>;
}

/* طباعة فاتورة المتجر صامتة بالكامل: طابعة بلوتوث مربوطة ومحفوظة تُعاد
   وصلتها تلقائياً وتخرج الورقة منها مباشرة دون عرض الفاتورة ودون أي نافذة
   نظام (حفظ PDF/حجم الورق) إطلاقاً. إن لم توجد طابعة محفوظة يُوجَّه
   المستخدم مرة واحدة لربطها من الإعدادات ← الأجهزة المتصلة، ولا تُعلَّم
   الفاتورة «طُبعت» قبل خروجها فعلياً. الإطار المخفي أدناه لفواتير المشغل
   (تفصيل/تعديلات) فقط عند غياب البلوتوث، ولا يُستخدم لفاتورة متجر أبداً. */
async function prepareHiddenPrint(state: Any, inv: Any, size: string) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.title = "";
  iframe.style.cssText =
    "position:fixed;left:-10000px;top:0;width:900px;height:1400px;border:0;visibility:hidden;pointer-events:none";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) { iframe.remove(); throw new Error("تعذّر تجهيز الطباعة على هذا الجهاز"); }
  const styles = Array.from(document.querySelectorAll("style, link[rel='stylesheet']"))
    .map((el) => el.tagName === "STYLE"
      ? `<style>${el.textContent || ""}</style>`
      : `<link rel="stylesheet" href="${(el as HTMLLinkElement).href}">`)
    .join("");
  const customMm = Number(printCfg(state.settings).customWidthMm) || 80;
  const pageSize = size === "58" ? "58mm auto"
    : size === "80" ? "80mm auto"
    : size === "custom" ? `${customMm}mm auto`
    : size; // A4 / A5
  doc.open();
  doc.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">${styles}` +
    `<style>@page{size:${pageSize};margin:0}html,body{margin:0;padding:0;background:#fff}` +
    `body *{visibility:visible!important}#kh-print{position:static!important;width:auto!important}</style>` +
    `</head><body><div id="kh-root"></div></body></html>`);
  doc.close();
  const rootEl = doc.getElementById("kh-root");
  if (!rootEl) { iframe.remove(); throw new Error("تعذّر تجهيز الطباعة على هذا الجهاز"); }
  const root = createRoot(rootEl);
  root.render(<InvoicePrint state={state} inv={inv} size={size} />);
  // انتظار رسم الفاتورة وصورها داخل الإطار المخفي — بمهلة قصيرة حتى لا تعلّق
  const deadline = Date.now() + 1200;
  await new Promise<void>((resolve) => {
    const check = () => {
      const imgs = Array.from(doc.images);
      const ready = rootEl.childElementCount > 0 && imgs.every((i) => i.complete);
      if (ready || Date.now() > deadline) resolve();
      else setTimeout(check, 30);
    };
    check();
  });
  try {
    await Promise.race([
      (doc as Any).fonts?.ready ?? Promise.resolve(),
      new Promise((r) => setTimeout(r, 250)),
    ]);
  } catch { /* الخط الاحتياطي يكفي */ }
  return { iframe, root, win };
}

/* توجيه لمرة واحدة لربط الطابعة من الإعدادات بدل نافذة النظام كل مرة:
   بعد أول توجيه تبقى الرسالة تنبيهاً فقط، ويُلغى العلم عند نجاح الربط */
export function directToPrinterSetup(onNeedPrinter: Any, toast: Any, message: string) {
  toast?.(message);
  let directed = false;
  try {
    directed = localStorage.getItem(PRINTER_SETUP_DIRECTED_KEY) === "1";
    if (!directed && onNeedPrinter) localStorage.setItem(PRINTER_SETUP_DIRECTED_KEY, "1");
  } catch { /* تخزين غير متاح */ }
  if (!directed) onNeedPrinter?.();
}

/* درج الكاشير مع الطباعة: إن فعّل المالك «فتح الدرج عند طباعة الفاتورة»
   وكان الدرج موصولاً بالطابعة، يُلحق أمر الفتح ببايتات النسخة الأولى نفسها
   فيفتح مع خروج الفاتورة مرة واحدة. الدرج البلوتوث يُفتح بعد الطباعة. */
function withDrawerKick(state: Any, bytes: Uint8Array): Uint8Array {
  const cfg = drawerCfg(state.settings);
  if (!cfg.openOnPrint || cfg.mode === "bluetooth") return bytes;
  const kick = drawerKickBytes(cfg.pin);
  const out = new Uint8Array(bytes.length + kick.length);
  out.set(bytes); out.set(kick, bytes.length);
  return out;
}

export function enqueueInvoicePrint({ state, inv, userId, toast, onNeedPrinter }: Any): { position: number; needsPrinter?: boolean } {
  const size = sizeForType(state.settings, inv.type);
  const copies = Math.max(1, Math.min(5, Number(invoiceCfg(state.settings).copies) || 1));
  const isStore = inv.type === "store";
  // فاتورة المتجر: لا نافذة نظام أبداً. بلا طابعة محفوظة (أو متصفح لا يدعم
  // البلوتوث) لا تدخل الطابور ولا تُعلَّم مطبوعة — توجيه مرة واحدة للربط.
  if (isStore && !printerConnected() && (!bluetoothSupported() || !hasSavedPrinter(state.settings))) {
    directToPrinterSetup(onNeedPrinter, toast, bluetoothSupported()
      ? "اربط طابعة البلوتوث مرة واحدة من الإعدادات ← الأجهزة المتصلة، وبعدها تُطبع فواتير المتجر صامتاً تلقائياً"
      : "هذا المتصفح لا يدعم ربط طابعة بلوتوث — افتح التطبيق من Chrome على أندرويد واربطها من الإعدادات ← الأجهزة المتصلة");
    return { position: 0, needsPrinter: true };
  }
  let marked = false;
  const markPrinted = () => {
    if (marked || !inv?.id || !userId) return;
    marked = true;
    try { void api.markPrinted({ actorId: userId, invoiceId: inv.id }); } catch { /* محلي أولاً */ }
  };
  if (!isStore) markPrinted();
  const { position } = enqueuePrint({
    label: `store-invoice:${inv.number || inv.id}`,
    prepare: async () => {
      if (isStore) {
        // الطابعة المحفوظة تُعاد وصلتها بصمت؛ إن تعذّر لا سقوط لنافذة النظام
        if (!(await ensurePrinterConnected(state.settings)))
          throw new Error("طابعة البلوتوث المحفوظة غير متصلة — شغّلها واجعلها قريبة، أو اربطها من الإعدادات ← الأجهزة المتصلة");
        markPrinted(); // النقطة خضراء والطلب مقفل من لحظة تأكد الطابعة
        return { kind: "bluetooth", bytes: await escposForInvoice(state, inv, size, printCfg(state.settings).customWidthMm) };
      }
      if (printerConnected()) {
        return { kind: "bluetooth", bytes: await escposForInvoice(state, inv, size, printCfg(state.settings).customWidthMm) };
      }
      return { kind: "device", ...(await prepareHiddenPrint(state, inv, size)) };
    },
    run: async (prepared: Any) => {
      if (prepared.kind === "bluetooth") {
        for (let i = 0; i < copies; i++)
          await printViaBluetooth(i === 0 ? withDrawerKick(state, prepared.bytes) : prepared.bytes);
        if (drawerCfg(state.settings).mode === "bluetooth")
          await maybeOpenDrawerOnPrint(state.settings, toast);
        return;
      }
      const { iframe, root, win } = prepared;
      try {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => { if (!settled) { settled = true; resolve(); } };
          win.addEventListener("afterprint", finish, { once: true });
          setTimeout(finish, 120000); // لا يعلّق الطابور أبداً
          try { win.focus(); win.print(); } catch { finish(); }
        });
      } finally {
        setTimeout(() => { try { root.unmount(); } catch { /* ignore */ } iframe.remove(); }, 600);
      }
      // طباعة من الجهاز: الدرج يُفتح بعدها إن فعّله المالك في الإعدادات
      await maybeOpenDrawerOnPrint(state.settings, toast);
    },
    onError: (error) => {
      if (isStore && /طابعة البلوتوث/.test(error)) {
        directToPrinterSetup(onNeedPrinter, toast,
          `تعذّرت طباعة ${inv.number}: ${error} — أعد المحاولة من شارة الطباعة بالأسفل بعد تشغيل الطابعة`);
      } else {
        toast?.(`تعذّرت طباعة ${inv.number}: ${error} — أعد المحاولة من شارة الطباعة بالأسفل`);
      }
    },
  });
  toast?.(position > 1
    ? `أُضيفت للطباعة — بالانتظار ${position - 1} قبلها، أكمل الكبس`
    : isStore && !printerConnected()
      ? "جارٍ الاتصال بطابعة البلوتوث المحفوظة والطباعة صامتاً — أكمل عملك"
      : "جارٍ الطباعة بالخلفية — أكمل عملك");
  return { position };
}

/* شارة طابور الطباعة: حالة فقط، دون أي بيانات فاتورة، ولا تحجب الواجهة */
export function PrintQueueBadge() {
  const status = useSyncExternalStore(subscribePrintQueue, getPrintQueueStatus, getPrintQueueStatus);
  if (!status.printing && status.queued === 0 && status.failed.length === 0) return null;
  return (
    <div className="fixed inset-x-0 bottom-safe-offset-20 xl:bottom-6 z-[70] flex justify-center px-4 pointer-events-none" role="status" aria-live="polite">
      <div className="pointer-events-auto flex items-center gap-2.5 rounded-full bg-[#0E1F18] text-[#EFF3F0] shadow-2xl px-4 py-2.5 text-sm font-bold max-w-full">
        <Printer size={17} className="text-[#BFD9CC] shrink-0" />
        {status.failed.length > 0 && !status.printing && status.queued === 0 ? (
          <>
            <span>تعذّرت طباعة {status.failed.length}</span>
            <button type="button" className="rounded-full bg-[#0B5C46] text-white px-3 py-1 text-[13px] font-bold"
              onClick={() => retryFailedPrints()}>إعادة المحاولة</button>
            <button type="button" aria-label="تجاهل فشل الطباعة" className="text-white/70 px-1"
              onClick={() => clearFailedPrints()}>✕</button>
          </>
        ) : (
          <span>
            جارٍ الطباعة بالخلفية
            {status.queued > 0 ? ` · بالانتظار ${status.queued}` : ""}
            {status.failed.length > 0 ? ` · تعذّرت ${status.failed.length}` : ""}
          </span>
        )}
      </div>
    </div>
  );
}

/* توافق خلفي: أي استدعاء قديم يدخل الطابور فوراً ويحرّر الواجهة مباشرة */
export function DirectPrinter({ state, inv, userId, toast, onDone, onNeedPrinter }: Any) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    enqueueInvoicePrint({ state, inv, userId, toast, onNeedPrinter });
    onDone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

export function InvoiceDetail({ state, user, inv, can, refresh, toast, onClose, onEdit, onNeedPrinter }: Any) {
  const cur = state.settings.currency;
  const [cash, setCash] = useState(0);
  const [card, setCard] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [printSize, setPrintSize] = useState<string>(sizeForType(state.settings, inv.type));
  const [showPrint, setShowPrint] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const pays = state.payments.filter((p: Any) => p.invoiceId === inv.id).slice().reverse();
  const wa = whatsappLink(state, inv);
  const p = inv.payload || {};

  async function run(fn: () => Promise<Any>, ok: string) {
    setBusy(true); setError("");
    try { await fn(); await refresh(); toast(ok); } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }
  // الطباعة تقلب النقطة للأخضر وتقفل طلب البوابة عن تعديل/حذف المتجر
  async function markPrintedNow() {
    if (!inv.id) return;
    try { await api.markPrinted({ actorId: user.id, invoiceId: inv.id }); await refresh(); }
    catch { /* تبقى النقطة كما هي إن فشل التعليم */ }
  }

  if (showPrint) {
    return (
      <Modal title={`معاينة طباعة ${inv.number}`} onClose={() => setShowPrint(false)} wide>
        <div className="flex flex-wrap gap-2 mb-4 justify-center">
          {PAPER_SIZES.map(([v, l]) => (
            <button key={v} type="button" className={`chip ${printSize === v ? "on" : ""}`} onClick={() => setPrintSize(v || "80")}>{l}</button>
          ))}
        </div>
        <div className="bg-[#EFE9DD] rounded-2xl p-3 overflow-x-auto"><InvoicePrint state={state} inv={inv} size={printSize} /></div>
        <div className="flex gap-2 mt-4">
          <button type="button" className="btn btn-ink flex-1" onClick={async () => {
            // فاتورة المتجر لا تفتح نافذة نظام أبداً — بلوتوث صامت فقط
            if (inv.type === "store") { enqueueInvoicePrint({ state, inv, userId: user.id, toast, onNeedPrinter }); return; }
            if (printerConnected()) {
              try {
                await printViaBluetooth(withDrawerKick(state, await escposForInvoice(state, inv, printSize, printCfg(state.settings).customWidthMm)));
                if (drawerCfg(state.settings).mode === "bluetooth") await maybeOpenDrawerOnPrint(state.settings, toast);
                await markPrintedNow(); toast("طُبعت على طابعة البلوتوث"); return;
              }
              catch { toast("تعذّرت طباعة البلوتوث — طباعة المتصفح"); }
            }
            await markPrintedNow();
            window.print();
            await maybeOpenDrawerOnPrint(state.settings, toast);
          }}><Printer size={18} /> طباعة{printerConnected() ? " (بلوتوث)" : ""}</button>
          <button type="button" className="btn btn-ghost flex-1" onClick={() => {
            const el = document.getElementById("kh-print");
            download(`فاتورة-${inv.number}.html`, `<html dir="rtl"><head><meta charset="utf-8"><title>${inv.number}</title></head><body>${el?.outerHTML || ""}</body></html>`, "text/html;charset=utf-8");
          }}>تحميل نسخة</button>
        </div>
        <p className="text-xs text-[#68766D] mt-2 text-center">إعادة الطباعة بنفس رقم الفاتورة الأصلي دون إنشاء عملية بيع جديدة. الطباعة تقلب النقطة للأخضر وتقفل طلب المتجر عن التعديل والحذف.</p>
      </Modal>
    );
  }

  return (
    <Modal title={`فاتورة ${inv.number} — ${TYPE_AR[inv.type]}`} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div>
          <p className="font-bold text-xl">{inv.customerName} {inv.phone && <span className="num text-sm text-[#68766D]">{inv.phone}</span>}</p>
          <p className="text-sm text-[#68766D]">{timeAr(inv.createdAt)} · الموظف: {inv.employee || "—"}{inv.dueDate ? ` · التسليم: ${dateAr(inv.dueDate)}` : ""}</p>
        </div>
        <span className="flex flex-col items-end gap-1.5"><StatusBadges inv={inv} /><PrintDot payload={p} withTime /></span>
      </div>
      {p.source === "store_portal" && <p className="mt-2 text-sm font-semibold text-[#084A38]">طلب وارد من بوابة المتجر — {p.printed ? "طُبع وأصبح مقفلاً عن تعديل/حذف المتجر" : "لم يُطبع بعد، والمتجر ما زال يقدر يعدّله أو يحذفه"}</p>}
      {p.modelSnapshot?.imageUrl && <img src={p.modelSnapshot.imageUrl} alt={p.modelSnapshot.name} className="w-full max-h-64 object-cover rounded-2xl mt-4" />}
      {p.modelSnapshot?.name && <p className="mt-2 font-bold">{p.modelSnapshot.name} <span className="num text-sm text-[#68766D]">{p.modelSnapshot.sku}</span></p>}
      {inv.type !== "alteration" && p.measurements && Object.values(p.measurements).some(Boolean) && (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-4">
          {MEASURE_FIELDS.map(([k, label]) => (
            <div key={k} className="bg-[#FFFFFF] border border-[#DCE4DE] rounded-xl p-2.5 text-center">
              <div className="flex justify-center"><MeasureDiagram field={k} size={34} /></div>
              <div className="text-[11px] text-[#68766D] font-bold mt-1">{label}</div>
              <div className="font-bold num">{p.measurements[k] || "—"}</div>
            </div>
          ))}
        </div>
      )}
      {(p.items?.length > 0 || (inv.type !== "alteration" && p.additions?.length > 0)) && (
        <ul className="mt-4 space-y-1.5 text-[15px]">
          {(p.items || []).map((i: Any, j: number) => <li key={j} className="flex justify-between bg-white border border-[#DCE4DE] rounded-xl px-3 py-2"><span>{i.name}{i.details ? ` — ${i.details}` : ""}</span><span className="num font-semibold">{fmt((i.price || 0) * (i.qty || 1), cur)}</span></li>)}
          {(inv.type === "alteration" ? [] : (p.additions || [])).map((i: Any, j: number) => <li key={j} className="flex justify-between bg-white border border-[#DCE4DE] rounded-xl px-3 py-2"><span>إضافة: {i.name}{i.details ? ` — ${i.details}` : ""}</span><span className="num font-semibold">{fmt(i.price || 0, cur)}</span></li>)}
        </ul>
      )}
      {inv.type === "store" && <div className="mt-3 bg-[#FFFFFF] rounded-xl p-3">
        <NeutralChips payload={p} cfg={invoiceCfg(state.settings)} />
        {p.modelPrice ? <p className="text-sm mt-2">{p.veilPrice > 0 ? `سعر الخياطة ${fmt(p.modelPrice, cur)} + طرحة ${fmt(p.veilPrice, cur)}` : `سعر الخياطة شامل الطرحة ${fmt(p.modelPrice, cur)}${p.veilPrice < 0 ? ` − بدون طرحة ${fmt(Math.abs(p.veilPrice), cur)}` : ""}`}</p> : null}
      </div>}
      {p.notes && <p className="kh-copyable mt-3 text-sm bg-[#FFFFFF] rounded-xl p-3">ملاحظات: {p.notes}</p>}
      {p.cancelReason && <p className="mt-3 text-sm bg-[#fbeae6] rounded-xl p-3">سبب الإلغاء: {p.cancelReason}</p>}

      <div className="grid grid-cols-3 gap-2 mt-4 text-center">
        {[["الإجمالي", inv.total], ["المدفوع", inv.paid], ["المتبقي", inv.remaining]].map(([l, v]: Any) => (
          <div key={l} className="card3d p-3"><div className="text-xs text-[#68766D] font-bold">{l}</div><div className="font-bold num text-lg">{fmt(v, cur)}</div></div>
        ))}
      </div>

      {pays.length > 0 && (
        <div className="mt-4">
          <h4 className="font-bold mb-2">سجل الدفعات</h4>
          <ul className="space-y-1.5 text-sm">
            {pays.map((pay: Any) => (
              <li key={pay.id} className="flex justify-between bg-white border border-[#DCE4DE] rounded-xl px-3 py-2">
                <span>{timeAr(pay.createdAt)} · {pay.employee}</span>
                <span className="num font-semibold">{pay.cash > 0 ? `كاش ${fmt(pay.cash, cur)}` : ""}{pay.cash > 0 && pay.card > 0 ? " + " : ""}{pay.card > 0 ? `شبكة ${fmt(pay.card, cur)}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {inv.type === "store" && !inv.cancelled && inv.remaining > 0 && <p className="mt-4 text-sm bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-4">هذا المبلغ على حساب المصممة — يُسوّى من قسم «المصممات والمتاجر» في حسابها، لا من هذه الفاتورة.</p>}
      {!inv.cancelled && inv.type !== "store" && inv.remaining > 0 && can("record_payment") && (
        <div className="mt-4 bg-[#FFFFFF] border border-[#DCE4DE] rounded-2xl p-4">
          <h4 className="font-bold flex items-center gap-2"><HandCoins size={18} className="text-[#0B5C46]" /> تسجيل دفعة جديدة</h4>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <Field label="نقداً"><input aria-label="دفعة نقداً" type="text" inputMode="decimal" min="0" step="any" value={cash || ""} onChange={(e) => setCash(Number(e.target.value))} /></Field>
            <Field label="شبكة"><input aria-label="دفعة شبكة" type="text" inputMode="decimal" min="0" step="any" value={card || ""} onChange={(e) => setCard(Number(e.target.value))} /></Field>
          </div>
          <div className="flex gap-2 mt-3">
            <button type="button" className="chip" onClick={() => { setCash(inv.remaining); setCard(0); }}>سداد كامل كاش</button>
            <button type="button" className="chip" onClick={() => { setCard(inv.remaining); setCash(0); }}>سداد كامل شبكة</button>
          </div>
          <button type="button" className="btn btn-gold w-full mt-3" disabled={busy}
            onClick={() => run(async () => { await api.addPayment({ actorId: user.id, invoiceId: inv.id, cash, card }); setCash(0); setCard(0); }, "تم تسجيل الدفعة وتحديث المتبقي")}>
            تأكيد الدفعة
          </button>
        </div>
      )}

      {!inv.cancelled && (
        <div className="flex flex-wrap gap-2 mt-4">
          {inv.receiptStatus !== "received" && (
            <button type="button" className="btn btn-ink flex-1" disabled={busy}
              onClick={() => run(() => api.confirmScan({ actorId: user.id, invoiceId: inv.id, step: "deliver" }), "تم تسليم الطلب")}>
              <CheckCircle2 size={18} /> تأكيد — تم التسليم
            </button>
          )}
          {inv.productionStatus === "ready" && inv.receiptStatus !== "received" && (
            <button type="button" className="btn btn-ghost" disabled={busy}
              onClick={() => run(() => api.updateOrderStatus({ actorId: user.id, invoiceId: inv.id, productionStatus: "in_progress" }), "أُعيد الطلب لقيد التنفيذ")}>
              إعادة لقيد التنفيذ
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
        <button type="button" className="btn btn-ghost"
          onClick={() => inv.type === "store"
            ? enqueueInvoicePrint({ state, inv, userId: user.id, toast, onNeedPrinter })
            : setShowPrint(true)}>
          <Printer size={17} /> {inv.type === "store" ? "طباعة مباشرة" : "طباعة"}</button>
        {wa.href
          ? <button type="button" className="btn btn-ghost" onClick={() => void openTrackingWhatsapp(state, inv, toast)}><MessageCircle size={17} /> واتساب</button>
          : <button type="button" className="btn btn-ghost" disabled title="لا يوجد رقم جوال"><MessageCircle size={17} /> واتساب</button>}
        <button type="button" className="btn btn-ghost" onClick={() => void copyTrackingMessage(state, inv, toast)}>
          <Copy size={17} /> نسخ المتابعة
        </button>
        {!inv.cancelled && can("edit_invoice") && (
          <button type="button" className="btn btn-ghost" onClick={() => onEdit(inv)}><Pencil size={17} /> تعديل</button>
        )}
      </div>
      <div className="mt-4 bg-white border border-[#DCE4DE] rounded-2xl p-4">
        <BarcodeBars code={inv.barcode} />
        <p className="text-center text-xs text-[#68766D] mt-1">بعد طباعة الفاتورة وخياطة العباية: اضرب هذا الباركود بالماسح من أي مكان في التطبيق فيتحول الطلب إلى «تم التسليم» فوراً دون تأكيد.</p>
      </div>
      {error && <p role="alert" className="mt-3 bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
      {!inv.cancelled && can("cancel_invoice") && (
        confirmCancel ? (
          <div className="mt-4 bg-[#fbeae6] rounded-2xl p-4">
            <p className="font-bold text-[#B3402E]">إلغاء الفاتورة؟ سيعود القماش للمخزون ويبقى سجلها ودفعاتها محفوظة.</p>
            <input aria-label="سبب الإلغاء" placeholder="سبب الإلغاء" className="mt-2" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            <div className="flex gap-2 mt-3">
              <button type="button" className="btn btn-danger flex-1" disabled={busy}
                onClick={() => run(async () => { await api.cancelInvoice({ actorId: user.id, invoiceId: inv.id, reason: cancelReason }); onClose(); }, "تم إلغاء الفاتورة وإعادة القماش")}>تأكيد الإلغاء</button>
              <button type="button" className="btn btn-ghost flex-1" onClick={() => setConfirmCancel(false)}>تراجع</button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-danger w-full mt-4" onClick={() => setConfirmCancel(true)}><XCircle size={17} /> إلغاء الفاتورة</button>
        )
      )}
    </Modal>
  );
}

export function ScanModal({ state, user, refresh, toast, onClose, openInvoice }: Any) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<Any>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cash, setCash] = useState(0);
  const [card, setCard] = useState(0);
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<Any>(null);
  const keyTimesRef = useRef<number[]>([]);
  const autoAdvancedRef = useRef("");
  const [scanSource, setScanSource] = useState("");
  const cur = state.settings.currency;
  const sc = scannerCfg(state.settings);
  useEffect(() => onBleScan((code) => { setCode(code); setScanSource("ماسح بلوتوث"); lookup(code, true); }), []);

  async function lookup(c: string, fromScan = false) {
    setError(""); setBusy(true);
    try {
      const r = await api.scanBarcode({ actorId: user.id, code: c.trim() });
      setResult(r);
      if (fromScan) scanFeedback(sc);
      // المسح يسلّم فوراً دون أي خطوة تأكيد — إشعار نجاح فقط
      if (r.next === "deliver" && autoAdvancedRef.current !== `${c.trim()}:${r.next}`) {
        autoAdvancedRef.current = `${c.trim()}:${r.next}`;
        await api.confirmScan({ actorId: user.id, invoiceId: r.invoice.id, step: "deliver" });
        await refresh();
        toast(`تم تسليم طلب ${r.invoice.customerName} (${r.invoice.number})`);
        setResult(await api.scanBarcode({ actorId: user.id, code: c.trim() }));
      }
    } catch (e) {
      // دون اتصال: التسليم من البيانات المحلية، ويُحفظ ويُزامَن تلقائياً عند عودة الإنترنت
      const local = (state.invoices || []).find((i: Any) =>
        i.barcode === c.trim() || String(i.number).toLowerCase() === c.trim().toLowerCase() || i.trackingToken === c.trim());
      if (local && !local.cancelled && local.receiptStatus !== "received") {
        try {
          await api.confirmScan({ actorId: user.id, invoiceId: local.id, step: "deliver" });
          await refresh();
          toast(`تم تسليم طلب ${local.customerName} (${local.number})`);
          setResult({ next: "done", invoice: { ...local, printed: !!local.payload?.printed, receiptStatus: "received", productionStatus: "ready", storeName: "" } });
          setBusy(false);
          return;
        } catch { /* رسالة الخطأ الأصلية بالأسفل */ }
      }
      setError(errMsg(e)); setResult(null);
    }
    setBusy(false);
  }
  function onCodeKeyDown(e: Any) {
    if (!sc.wedgeEnabled) return;
    const now = Date.now();
    if (e.key === "Tab" && sc.suffix === "tab") {
      e.preventDefault();
      if (code.trim()) { setScanSource("ماسح USB/Bluetooth"); lookup(code, true); }
      return;
    }
    if (e.key.length === 1) {
      keyTimesRef.current = [...keyTimesRef.current.slice(-24), now];
      const t = keyTimesRef.current;
      if (t.length >= 6) {
        const avg = ((t[t.length - 1] ?? 0) - (t[0] ?? 0)) / (t.length - 1);
        setScanSource(avg <= (Number(sc.speedThresholdMs) || 50) ? "ماسح USB/Bluetooth" : "إدخال يدوي");
      }
    }
  }
  async function collect() {
    setBusy(true); setError("");
    try {
      await api.addPayment({ actorId: user.id, invoiceId: result.invoice.id, cash, card });
      await refresh(); toast("تم تحصيل المبلغ — الطلب مكتمل مالياً عند السداد الكامل");
      setCash(0); setCard(0);
      await lookup(result.invoice.barcode);
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }
  async function startCamera() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: sc.preferredCamera === "user" ? "user" : "environment" } });
      streamRef.current = stream;
      setCameraOn(true);
      setTimeout(async () => {
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
        const Detector = (window as Any).BarcodeDetector;
        if (!Detector) { setError("كاميرا الجهاز تعمل لكن المتصفح لا يدعم قراءة الباركود — استخدم الإدخال اليدوي أو ماسح USB/Bluetooth."); return; }
        const detector = new Detector({ formats: ["qr_code", "code_128", "code_39", "ean_13"] });
        const tick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes?.[0]?.rawValue) { stopCamera(); setCode(codes[0].rawValue); setScanSource("كاميرا"); lookup(codes[0].rawValue, true); return; }
          } catch { /* keep scanning */ }
          setTimeout(tick, 450);
        };
        tick();
      }, 60);
    } catch { setError("تعذّر فتح الكاميرا — تحقق من الإذن أو استخدم الإدخال اليدوي."); }
  }
  function stopCamera() {
    streamRef.current?.getTracks?.().forEach((t: Any) => t.stop());
    streamRef.current = null; setCameraOn(false);
  }

  const inv = result?.invoice;
  return (
    <Modal title="مسح باركود الطلب" onClose={() => { stopCamera(); onClose(); }}>
      <p className="text-sm text-[#68766D] mb-3">بعد طباعة الفاتورة وخياطة العباية: امسح الباركود بالكاميرا أو الماسح فيتحول الطلب فوراً إلى «تم التسليم» دون تأكيد. والماسح يعمل أيضاً من أي مكان في التطبيق دون فتح هذه الشاشة.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim() && sc.suffix !== "none") lookup(code, scanSource.startsWith("ماسح")); }}>
        <div className="relative flex-1">
          <ScanBarcode size={19} className="absolute right-3 top-3.5 text-[#0B5C46]" />
          <input {...FIELDS.scanBarcode.code} aria-label="رمز الباركود" autoFocus placeholder="امسح بالماسح أو اكتب الرمز / رقم الفاتورة" className="!pr-11 !py-3"
            value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={onCodeKeyDown} />
        </div>
        <button type="button" className="btn btn-ink" disabled={busy} onClick={() => { if (code.trim()) lookup(code, scanSource.startsWith("ماسح")); }}>بحث</button>
      </form>
      {scanSource && <p className="text-xs text-[#68766D] mt-2">مصدر الإدخال: {scanSource} · التسليم فوري عند المسح دون تأكيد</p>}
      {!sc.cameraEnabled
        ? <p className="text-sm text-[#68766D] mt-3 bg-[#FFFFFF] rounded-xl p-3">المسح بالكاميرا معطّل من إعدادات الماسح الضوئي — استخدم ماسح USB/Bluetooth أو الإدخال اليدوي.</p>
        : !cameraOn
        ? <button type="button" className="btn btn-ghost w-full mt-3" onClick={startCamera}><Camera size={18} /> المسح بكاميرا الجوال ({sc.preferredCamera === "user" ? "أمامية" : "خلفية"})</button>
        : <div className="mt-3"><video ref={videoRef} className="w-full rounded-2xl bg-black aspect-[4/3] object-cover" playsInline muted />
            <button type="button" className="btn btn-danger w-full mt-2" onClick={stopCamera}>إيقاف الكاميرا</button></div>}
      {error && <p role="alert" className="mt-3 bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
      {inv && (
        <div className="mt-4 card3d p-4">
          <div className="flex justify-between items-start gap-2">
            <div><p className="font-bold text-lg">{inv.customerName}</p>
            <p className="text-sm text-[#68766D]"><span className="num">{inv.number}</span> · {TYPE_AR[inv.type]}{inv.storeName ? ` · متجر ${inv.storeName}` : ""}{inv.phone ? ` · ${inv.phone}` : ""}{inv.dueDate ? ` · التسليم ${dateAr(inv.dueDate)}` : ""}</p>
            <p className="text-xs font-bold mt-1">{inv.receiptStatus === "received"
              ? <span className="text-[#1E7A52]">تم تسليم هذا الطلب مسبقاً</span>
              : inv.printed ? <span className="text-[#1E7A52]">الفاتورة مطبوعة — بانتظار التسليم</span>
              : <span className="text-[#B3402E]">تنبيه: الفاتورة لم تُطبع بعد</span>}</p></div>
            <StatusBadges inv={inv} />
          </div>
          <div className="grid grid-cols-3 gap-2 mt-3 text-center text-sm">
            <div className="bg-[#FFFFFF] rounded-xl p-2.5">الإجمالي<div className="font-bold num">{fmt(inv.total, cur)}</div></div>
            <div className="bg-[#FFFFFF] rounded-xl p-2.5">المدفوع<div className="font-bold num">{fmt(inv.paid, cur)}</div></div>
            <div className="bg-[#FFFFFF] rounded-xl p-2.5">المتبقي<div className="font-bold num">{fmt(inv.remaining, cur)}</div></div>
          </div>
          {result.next === "deliver" && (
            <p className="mt-4 text-center font-bold text-[#1E7A52]">جارٍ تسليم طلب {inv.customerName} ({inv.number})…</p>
          )}
          {inv.type === "store" && inv.remaining > 0 && result.next !== "deliver" && <p className="mt-4 text-sm bg-[#FFFFFF] rounded-xl p-3">مبلغ هذه الفاتورة على حساب المصممة ويُسوّى من حسابها في قسم المصممات.</p>}
          {inv.type !== "store" && (result.next === "collect" || (result.next === "done" && inv.remaining > 0)) && (
            <div className="mt-4">
              <p className="font-bold flex items-center gap-2"><HandCoins size={18} className="text-[#0B5C46]" /> تحصيل المتبقي {fmt(inv.remaining, cur)}</p>
              <div className="grid grid-cols-2 gap-3 mt-2">
                <Field label="نقداً"><input aria-label="تحصيل نقداً" type="text" inputMode="decimal" min="0" step="any" value={cash || ""} onChange={(e) => setCash(Number(e.target.value))} /></Field>
                <Field label="شبكة"><input aria-label="تحصيل شبكة" type="text" inputMode="decimal" min="0" step="any" value={card || ""} onChange={(e) => setCard(Number(e.target.value))} /></Field>
              </div>
              <button type="button" className="btn btn-gold w-full mt-3" disabled={busy} onClick={collect}>تأكيد التحصيل</button>
            </div>
          )}
          {result.next === "done" && inv.remaining <= 0 && (
            <p className="mt-4 text-center font-bold text-[#1E7A52] flex items-center justify-center gap-2"><Sparkles size={18} /> الطلب مكتمل: تم التسليم ومدفوع بالكامل</p>
          )}
          {result.next === "cancelled" && <p className="mt-4 text-center font-bold text-[#B3402E]">هذه الفاتورة ملغاة</p>}
          <button type="button" className="btn btn-ghost w-full mt-3" onClick={() => { stopCamera(); openInvoice(inv.id); }}>فتح تفاصيل الفاتورة</button>
        </div>
      )}
      {!inv && !error && <div className="mt-4"><Empty icon={<ScanBarcode size={28} />} title="بانتظار المسح" hint="وجّه ماسح USB أو Bluetooth إلى باركود الفاتورة، أو افتح الكاميرا." /></div>}
    </Modal>
  );
}

/* فاتورة مصممة/متجر — منفصلة تماماً عن كاشير عميلات المشغل.
   بلا أي عمليات دفع: تتراكم على حساب المصممة وتُسوّى لاحقاً.
   الصورة والموديل ثابتان كما سُجّلا أول مرة؛ التعديل: اسم العميل، المقاسات، الطرحة، الأزرار. */
export function DesignerInvoiceForm({ state, user, store, model, editInvoice, onSaved, onCancel }: Any) {
  const cur = state.settings.currency;
  const p0 = editInvoice?.payload || {};
  const snap = p0.modelSnapshot || {};
  const m = model || { name: snap.name || "موديل", sku: snap.sku || "", imageUrl: snap.imageUrl || null,
    fabric: snap.fabric || "", cloosh: snap.cloosh || "", notes: snap.notes || "", fabricQty: 0, basePrice: p0.modelPrice ?? p0.basePrice ?? 0 };
  const modelPrice = Number(p0.modelPrice ?? m.basePrice) || 0;
  const [customerName, setCustomerName] = useState(editInvoice?.customerName || "");
  const [measurements, setMeasurements] = useState<Any>(p0.measurements || {});
  const [veilType, setVeilType] = useState<string>(p0.veilType || (editInvoice ? (p0.veil ? "طرحة سادة" : "بدون طرحة") : "طرحة سادة"));
  const [buttons, setButtons] = useState<boolean>(p0.buttons ?? true);
  const [kloshChoice, setKloshChoice] = useState<string>(KLOSH_OPTIONS.includes(p0.kloshChoice) ? p0.kloshChoice : KLOSH_OPTIONS.includes(m.cloosh) ? m.cloosh : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fc = formCfg(state.settings, "store");
  const show = (k: string) => fieldShown(fc, k);
  const [customVals, setCustomVals] = useState<Any>(p0.customVals || {});
  const [formNotes, setFormNotes] = useState(p0.notes || "");
  // السعر المسجل شامل الطرحة؛ بدون طرحة يُخصم 5 ريال فقط
  const veilPrice = !show("veil") || veilType === "بدون طرحة" ? -5 : 0;
  const total = Math.max(0, modelPrice + veilPrice) + customTotal(fc, customVals);
  // خصم قماش صامت من مخزون المصممة فقط إن كان للموديل كمية مسجلة سابقاً
  const storeStock = state.inventory.filter((i: Any) => i.ownerType === "store" && i.storeId === store.id);
  const autoItem = storeStock.find((i: Any) => m.fabric && i.name.includes(m.fabric));

  async function save() {
    setError("");
    if (!customerName.trim()) { setError("أدخل اسم العميل"); return; }
    if (!kloshChoice) { setError("اختر نوع الكلوش"); return; }
    for (const f of fc.custom || []) if (f.required && !String(customVals[f.id] || "").trim()) { setError(`خانة «${f.label}» إلزامية`); return; }
    for (const [k, label] of MEASURE_FIELDS) if (fieldRequired(fc, `m:${k}`) && show(`m:${k}`) && !measurements[k]) { setError(`قياس ${label} إلزامي`); return; }
    if (modelPrice <= 0) { setError("سعر خياطة هذا الموديل غير مسجل — عدّله من بيانات الموديل أولاً"); return; }
    setBusy(true);
    try {
      const res = await api.saveInvoice({
        actorId: user.id, id: editInvoice?.id, type: "store", customerName: customerName.trim(), phone: editInvoice?.phone || "",
        storeId: store.id, modelId: model?.id || editInvoice?.modelId || null, dueDate: editInvoice?.dueDate || "",
        payload: {
          measurements, additions: [], items: [], basePrice: total, modelPrice, veilPrice,
          customVals, customTotal: customTotal(fc, customVals),
          discount: 0, notes: show("notes") ? formNotes : (p0.notes || ""),
          fabricName: m.fabric || "", fabricColor: "", fabricSource: "من مخزون المصممة",
          fabricItemId: autoItem?.id || null, fabricQty: Number(m.fabricQty) || 0, stockOverrideReason: "",
          veil: show("veil") && veilType !== "بدون طرحة", veilType: show("veil") ? veilType : "بدون طرحة", buttons: show("buttons") ? buttons : false, cloosh: kloshChoice, kloshChoice,
          modelSnapshot: { name: m.name, sku: m.sku, imageBlob: m.imageBlob || snap.imageBlob || "", imageUrl: m.imageUrl || null,
            fabric: m.fabric, cloosh: m.cloosh, description: m.description, notes: m.notes },
          printed: !!p0.printed, printCount: Number(p0.printCount || 0), lastPrintedAt: p0.lastPrintedAt || "",
          source: p0.source || "admin",
          storeName: store.name,
        },
        cash: 0, card: 0,
      });
      if (res.queued) {
        onSaved({ ...res, type: "store", storeId: store.id, customerName: customerName.trim(), phone: "",
          dueDate: "", createdAt: new Date().toISOString(), cancelled: false,
          productionStatus: "in_progress", receiptStatus: "pending", paymentStatus: "unpaid", subtotal: total, discount: 0, taxAmount: 0,
          payload: { measurements, veilType, buttons, kloshChoice, cloosh: kloshChoice, modelPrice, veilPrice, basePrice: total,
            modelSnapshot: { name: m.name, sku: m.sku, imageUrl: m.imageUrl || null } } });
      } else onSaved(res);
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }

  return (
    <div className="fade-up max-w-2xl mx-auto">
      <button type="button" className="btn btn-ghost !min-h-[42px] mb-3" onClick={onCancel}>← رجوع لموديلات {store.name}</button>
      <section className="card3d one-box overflow-hidden" aria-label="خانة فاتورة المصممة الموحدة">
        {m.imageUrl
          ? <img src={m.imageUrl} alt={m.name} className="w-full max-h-[220px] sm:max-h-[280px] object-cover" />
          : <div className="w-full h-32 grid place-items-center bg-[#0E1F18] text-[#0B5C46]"><Scissors size={36} /></div>}
        <div className="p-3.5 sm:p-5 divide-y divide-[#E8EFEA]">
        <div className="pb-3.5">
          <p className="text-xs font-bold text-[#084A38]">فاتورة مصممة — {store.name}</p>
          <h3 className="font-bold text-2xl mt-1">{m.name} {m.sku && <span className="num text-sm text-[#68766D] font-semibold">· {m.sku}</span>}</h3>
          <p className="text-sm text-[#5c574f] mt-1">
            {m.fabric && <>القماش: <b>{m.fabric}</b></>}{m.fabric && m.cloosh ? " · " : ""}
            {m.cloosh && <>الكلوش: <b>{m.cloosh}</b></>}
          </p>
          {m.notes && <p className="kh-copyable text-sm text-[#68766D] mt-1">{m.notes}</p>}
        </div>

      <div className="py-3.5">
        <h3 className="font-bold mb-2">اسم العميل والمقاسات</h3>
        <Field label="اسم العميل *"><input {...FIELDS.saveInvoice.customerName} aria-label="اسم العميل" value={customerName} onChange={(e) => setCustomerName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mt-2.5">
          {MEASURE_FIELDS.filter(([k]) => k !== "cloosh" && show(`m:${k}`)).map(([k, label]) => (
            <MeasureField key={k} field={k} label={`${label}${fieldRequired(fc, `m:${k}`) ? " *" : ""}`}>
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
            <p className="font-bold text-sm mb-2">الأزرار</p>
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
                        className={`${neutralChipCls(kloshChoice === k)} !px-2 !text-[13.5px]`}>{kloshLabel(k, invoiceCfg(state.settings))}</button>
                    ))}
          </div>
        </div>
        {show("notes") && <div className="mt-3"><Field label="ملاحظات"><textarea aria-label="ملاحظات الفاتورة" rows={2} value={formNotes} onChange={(e) => setFormNotes(e.target.value)} /></Field></div>}
      </div>
      <div className="py-3.5 empty:hidden"><CustomFields bare cfg={fc} values={customVals} setValues={setCustomVals} /></div>

      <div className="pt-3.5">
        <dl className="space-y-1.5 text-[15px]">
          <div className="flex justify-between"><dt className="text-[#68766D]">سعر خياطة الموديل شامل الطرحة</dt><dd className="num font-semibold">{fmt(modelPrice, cur)}</dd></div>
          {veilPrice < 0 && <div className="flex justify-between"><dt className="text-[#68766D]">بدون طرحة</dt><dd className="num font-semibold">−{fmt(Math.abs(veilPrice), cur)}</dd></div>}
          <div className="flex justify-between text-xl font-bold stitch pt-2"><dt>الإجمالي على حساب {store.name}</dt><dd className="num">{fmt(total, cur)}</dd></div>
        </dl>
        <p className="text-xs text-[#68766D] mt-2">بدون دفع الآن — يُضاف المبلغ لحساب المصممة ويُسوّى لاحقاً أسبوعياً أو شهرياً حسب اتفاقكم. عند الحفظ تُطبع الفاتورة تلقائياً.</p>
        {error && <p role="alert" className="mt-3 bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
        <button type="button" className="btn btn-ink w-full mt-3 !py-3.5 text-base shadow-xl fixed inset-x-3 bottom-safe-offset-20 z-30 sm:static sm:inset-x-auto" disabled={busy} onClick={save}>
          {busy ? "جارٍ الحفظ…" : editInvoice ? "حفظ وطباعة" : "حفظ وطباعة الفاتورة"}
        </button>
      </div>
        </div>
      </section>
    </div>
  );
}
