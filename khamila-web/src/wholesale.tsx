/* قسم الجملة: فواتير جملة ببنود متعددة، تعريف سعر عبر مساعد AI،
   وعقود اتفاق — كلها بطباعة رسمية بتوقيع البائع والعميل وختم المؤسسة. */
import { useMemo, useState } from "react";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
const FIELDS = actionFields<typeof Actions>();
import {
  type Any, fmt, fmtN, dateAr, normalizeDigits, Modal, Field, Empty, SearchBox, SectionHead, Logo,
} from "./ui";
import {
  PackageCheck, FileText, FileSignature, Sparkles, Plus, Printer, Pencil, Trash2, X, CheckCircle2,
} from "lucide-react";
import { maybeOpenDrawerOnPrint } from "./bluetooth";

const errMsg = (e: Any) => {
  const m = String(e?.message || "");
  // قرار نهائي: لا رسالة انتهاء جلسة أبداً — أي صياغة قديمة من خادم لم يُحدَّث
  // بعد تُستبدل هنا قبل أن تصل الشاشة.
  if (/انتهت\s+جل/.test(m)) return "تعذّر إتمام الطلب على الخادم الآن — عملك محفوظ على الجهاز، واصل العمل وستُزامَن العمليات تلقائياً.";
  return m || "حدث خطأ غير متوقع";
};
const num = (v: Any) => {
  const n = Number(normalizeDigits(String(v ?? "")).replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

const KIND_AR: Record<string, string> = { invoice: "فاتورة جملة", quote: "تعريف سعر", contract: "عقد اتفاق جملة" };
const KIND_ICON: Record<string, Any> = { invoice: PackageCheck, quote: Sparkles, contract: FileSignature };

interface Item { name: string; qty: string; price: string; note: string }
const blankItem = (): Item => ({ name: "", qty: "", price: "", note: "" });

function ItemsEditor({ items, setItems, cur }: Any) {
  const upd = (i: number, k: string, v: string) =>
    setItems(items.map((it: Item, ix: number) => (ix === i ? { ...it, [k]: v } : it)));
  return (
    <div className="space-y-3">
      {items.map((it: Item, i: number) => (
        <div key={i} className="rounded-2xl border border-[#DCE4DE] bg-white p-3">
          <div className="flex items-center justify-between mb-2">
            <p className="font-bold text-sm">قطعة {fmtN(i + 1)}</p>
            {items.length > 1 && (
              <button type="button" aria-label={`حذف القطعة ${i + 1}`} onClick={() => setItems(items.filter((_: Item, ix: number) => ix !== i))}
                className="w-9 h-9 grid place-items-center rounded-full bg-[#fbeae6] text-[#B3402E]"><Trash2 size={16} /></button>
            )}
          </div>
          <Field label="نوع القطعة *">
            <input {...FIELDS.saveWholesaleDoc.items.name} aria-label={`نوع القطعة ${i + 1}`} value={it.name} onChange={(e) => upd(i, "name", e.target.value)}
              placeholder="مثال: عباية كريب ملكي كلوش كامل" />
          </Field>
          <div className="grid grid-cols-3 gap-2 mt-2">
            <Field label="الكمية (قطعة) *">
              <input {...FIELDS.saveWholesaleDoc.items.qty} aria-label={`كمية القطعة ${i + 1}`} inputMode="numeric" dir="ltr" className="text-center font-bold"
                value={it.qty} onChange={(e) => upd(i, "qty", normalizeDigits(e.target.value))} placeholder="100" />
            </Field>
            <Field label={`سعر القطعة (${cur}) *`}>
              <input {...FIELDS.saveWholesaleDoc.items.price} aria-label={`سعر القطعة ${i + 1}`} inputMode="decimal" dir="ltr" className="text-center font-bold"
                value={it.price} onChange={(e) => upd(i, "price", normalizeDigits(e.target.value))} placeholder="45" />
            </Field>
            <Field label="إجمالي البند">
              <div className="rounded-xl bg-[#EFF3F0] border border-[#DCE4DE] px-2 py-2.5 text-center font-bold num" aria-label={`إجمالي البند ${i + 1}`}>
                {fmt(r2(num(it.qty) * num(it.price)), cur)}
              </div>
            </Field>
          </div>
          <div className="mt-2">
            <Field label="ملاحظة على القطعة (اختياري)">
              <input {...FIELDS.saveWholesaleDoc.items.note} aria-label={`ملاحظة القطعة ${i + 1}`} value={it.note} onChange={(e) => upd(i, "note", e.target.value)}
                placeholder="مثال: مع طرحة طرفية وطقطق" />
            </Field>
          </div>
        </div>
      ))}
      <button type="button" className="btn btn-ghost w-full" onClick={() => setItems([...items, blankItem()])}>
        <Plus size={17} /> إضافة قطعة أخرى
      </button>
    </div>
  );
}

function totalsOf(items: Item[], discount: string, settings: Any, kind: string) {
  const subtotal = r2(items.reduce((a, it) => a + num(it.qty) * num(it.price), 0));
  const disc = r2(Math.min(Math.max(0, num(discount)), subtotal));
  let taxAmount = 0;
  let total = r2(subtotal - disc);
  if (kind === "invoice" && settings?.taxEnabled) {
    const rate = Number(settings.taxRate) || 0;
    if (settings.pricesIncludeTax) taxAmount = r2(total - total / (1 + rate / 100));
    else { taxAmount = r2((total * rate) / 100); total = r2(total + taxAmount); }
  }
  return { subtotal, discount: disc, taxAmount, total };
}

function DocPrint({ c, doc, paper }: Any) {
  const s = c.state.settings;
  const cur = s.currency || "ر.س";
  const items: Any[] = Array.isArray(doc.items) ? doc.items : [];
  const title = KIND_AR[doc.kind] || "مستند جملة";
  return (
    <div id="kh-print" className="bg-white text-[#0E1F18] rounded-2xl border border-[#DCE4DE] p-5 sm:p-8 mx-auto"
      style={{ maxWidth: paper === "A5" ? 560 : 820 }}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          {s.invoiceLogoUrl
            ? <img src={s.invoiceLogoUrl} alt="لوقو المنشأة" className="h-16 w-auto max-w-[180px] object-contain shrink-0" />
            : <Logo size={52} />}
          <div>
            <p className="font-bold text-xl">{s.businessName}</p>
            <p className="serif-latin text-xs text-[#68766D]">{s.businessNameEn || "KHAMILA"}</p>
            {s.phone && <p className="text-sm text-[#3E4F46]">جوال: <span className="num">{s.phone}</span></p>}
            {s.address && <p className="text-sm text-[#3E4F46]">{s.address}</p>}
            {s.vatNumber && <p className="text-sm text-[#3E4F46]">الرقم الضريبي: <span className="num">{s.vatNumber}</span></p>}
          </div>
        </div>
        <div className="text-left shrink-0">
          <p className="font-bold text-lg">{title}</p>
          <p className="num font-bold text-[#084A38]">{doc.number}</p>
          <p className="text-sm text-[#3E4F46]">{dateAr(doc.createdAt)}</p>
        </div>
      </div>
      <div className="gold-line my-4" />
      <div className="grid sm:grid-cols-2 gap-2 text-[15px]">
        <p><span className="text-[#68766D] font-semibold">العميل: </span><b>{doc.customerName}</b></p>
        {doc.phone && <p><span className="text-[#68766D] font-semibold">جوال العميل: </span><span className="num">{doc.phone}</span></p>}
        {doc.kind === "contract" && doc.prepDays > 0 && (
          <p><span className="text-[#68766D] font-semibold">فترة التجهيز: </span><b>{fmtN(doc.prepDays)} يوم</b></p>)}
        {doc.kind === "contract" && doc.deliveryDate && (
          <p><span className="text-[#68766D] font-semibold">تاريخ الاستلام: </span><b>{dateAr(doc.deliveryDate)}</b></p>)}
      </div>

      {doc.kind === "quote" && doc.body ? (
        <div className="whitespace-pre-wrap leading-8 text-[15.5px] mt-4 rounded-2xl bg-[#FFFFFF] border border-[#DCE4DE] p-4">{doc.body}</div>
      ) : (
        <>
          <div className="overflow-x-auto mt-4">
            <table className="w-full text-[15px]" style={{ borderCollapse: "collapse" }}>
              <thead>
                <tr className="bg-[#0E1F18] text-[#EFF3F0]">
                  <th className="p-2.5 text-right font-bold">#</th>
                  <th className="p-2.5 text-right font-bold">نوع القطعة</th>
                  <th className="p-2.5 font-bold">الكمية</th>
                  <th className="p-2.5 font-bold">سعر القطعة</th>
                  <th className="p-2.5 font-bold">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it: Any, i: number) => (
                  <tr key={i} className="border-b border-[#DCE4DE]">
                    <td className="p-2.5 num">{i + 1}</td>
                    <td className="p-2.5 font-semibold">{it.name}{it.note ? <span className="block text-sm font-normal text-[#68766D]">{it.note}</span> : null}</td>
                    <td className="p-2.5 text-center num font-bold">{fmtN(it.qty)}</td>
                    <td className="p-2.5 text-center num">{fmt(it.price, cur)}</td>
                    <td className="p-2.5 text-center num font-bold">{fmt(it.lineTotal ?? r2(it.qty * it.price), cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 space-y-1.5 text-[15.5px] max-w-sm mr-auto">
            <p className="flex justify-between"><span className="text-[#3E4F46]">المجموع الفرعي</span><b className="num">{fmt(doc.subtotal, cur)}</b></p>
            {doc.discount > 0 && <p className="flex justify-between"><span className="text-[#3E4F46]">الخصم</span><b className="num">−{fmt(doc.discount, cur)}</b></p>}
            {doc.taxAmount > 0 && <p className="flex justify-between"><span className="text-[#3E4F46]">الضريبة{s.taxEnabled ? ` (${fmtN(s.taxRate)}٪)` : ""}</span><b className="num">{fmt(doc.taxAmount, cur)}</b></p>}
            <p className="flex justify-between text-lg border-t-2 border-[#0B5C46] pt-2"><span className="font-bold">الإجمالي العام</span><b className="num">{fmt(doc.total, cur)}</b></p>
            {doc.kind !== "quote" && (
              <>
                <p className="flex justify-between"><span className="text-[#3E4F46]">المدفوع</span><b className="num text-[#1E7A52]">{fmt(doc.paid, cur)}</b></p>
                <p className="flex justify-between"><span className="text-[#3E4F46]">المتبقي</span><b className="num text-[#B3402E]">{fmt(doc.remaining, cur)}</b></p>
              </>
            )}
          </div>
        </>
      )}

      {doc.kind === "contract" && (
        <div className="mt-5 text-[15px] leading-8">
          <p className="font-bold">بنود الاتفاق:</p>
          <p>اتفق الطرفان على تنفيذ طلب الجملة الموضح أعلاه بالكميات والأسعار المذكورة
            {doc.prepDays > 0 ? ` خلال فترة تجهيز قدرها ${fmtN(doc.prepDays)} يوم` : ""}
            {doc.deliveryDate ? ` على أن يكون الاستلام بتاريخ ${dateAr(doc.deliveryDate)}` : ""}.
            المدفوع عند الاتفاق {fmt(doc.paid, cur)} والمتبقي {fmt(doc.remaining, cur)} يُسدَّد عند الاستلام ما لم يُتفق على غير ذلك كتابةً.</p>
          {doc.terms && <p className="whitespace-pre-wrap mt-2">{doc.terms}</p>}
        </div>
      )}
      {doc.kind !== "contract" && doc.terms && (
        <p className="whitespace-pre-wrap mt-4 text-[15px] leading-8">{doc.terms}</p>
      )}

      <div className="grid grid-cols-3 gap-4 mt-10 text-center text-[15px]">
        <div>
          <p className="font-bold mb-10">توقيع البائع</p>
          <div className="border-t-2 border-[#0E1F18] pt-1.5 text-[#3E4F46]">{doc.employee || s.businessName}</div>
        </div>
        <div>
          <p className="font-bold mb-10">توقيع العميل</p>
          <div className="border-t-2 border-[#0E1F18] pt-1.5 text-[#3E4F46]">{doc.customerName}</div>
        </div>
        <div>
          <p className="font-bold mb-2">ختم المؤسسة</p>
          <div className="mx-auto w-28 h-28 rounded-full border-[3px] border-dashed border-[#0B5C46] grid place-items-center text-[#0B5C46]">
            {s.invoiceLogoUrl
              ? <img src={s.invoiceLogoUrl} alt="" className="w-20 h-20 object-contain rounded-full" />
              : <span className="serif-latin text-[11px] tracking-[.3em]">KHAMILA</span>}
          </div>
        </div>
      </div>
      <p className="text-center text-sm text-[#68766D] mt-8">{s.footerText || "شكراً لثقتكم بخميلة — Crafted for Excellence"}</p>
    </div>
  );
}

export function WholesaleSection({ c }: Any) {
  const { state, can } = c;
  const cur = state.settings.currency || "ر.س";
  const docs: Any[] = state.wholesale || [];
  const [tab, setTab] = useState<string>("invoice");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Any>(null); // {kind, edit?}
  const [printDoc, setPrintDoc] = useState<Any>(null);
  const [paper, setPaper] = useState("A4");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const list = useMemo(() => docs.filter((d) => d.kind === tab &&
    (!q.trim() || `${d.number} ${d.customerName} ${d.phone}`.includes(q.trim()))), [docs, tab, q]);
  const counts = useMemo(() => ({
    invoice: docs.filter((d) => d.kind === "invoice").length,
    quote: docs.filter((d) => d.kind === "quote").length,
    contract: docs.filter((d) => d.kind === "contract").length,
  }), [docs]);

  async function remove(doc: Any) {
    if (!window.confirm(`حذف ${KIND_AR[doc.kind]} ${doc.number} نهائياً؟`)) return;
    setBusy(true); setError("");
    try {
      await api.deleteWholesaleDoc({ actorId: c.user.id, id: doc.id });
      await c.refresh(); c.toast("حُذف المستند");
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }

  return (
    <div className="fade-up">
      <SectionHead title="الجملة" sub="فواتير جملة ببنود متعددة، تعريف سعر بمساعد AI، وعقود اتفاق — بتوقيعات وختم المؤسسة" />
      <div className="flex gap-2 flex-wrap mb-4" role="tablist" aria-label="أقسام الجملة">
        {(["invoice", "quote", "contract"] as const).map((k) => {
          const Icon = KIND_ICON[k];
          return (
            <button key={k} type="button" role="tab" aria-selected={tab === k}
              className={`chip ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>
              <Icon size={16} /> {k === "invoice" ? "فواتير الجملة" : k === "quote" ? "تعريف سعر AI" : "عقود الاتفاق"}
              <span className="badge b-gold num">{fmtN(counts[k])}</span>
            </button>
          );
        })}
      </div>
      <div className="flex gap-2 mb-4">
        <div className="flex-1"><SearchBox value={q} onChange={setQ} placeholder="بحث برقم المستند أو العميل أو الجوال" /></div>
        {can("create_invoice") && (
          <button type="button" className="btn btn-gold shrink-0" onClick={() => setForm({ kind: tab })}>
            <Plus size={17} /> {tab === "invoice" ? "فاتورة جملة" : tab === "quote" ? "تعريف سعر" : "عقد اتفاق"}
          </button>
        )}
      </div>
      {error && <p role="alert" className="bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold my-3">{error}</p>}
      {list.length === 0 ? (
        <Empty icon={<PackageCheck size={30} />}
          title={tab === "invoice" ? "لا فواتير جملة بعد" : tab === "quote" ? "لا تعريفات سعر بعد" : "لا عقود اتفاق بعد"}
          hint="أنشئ أول مستند: حدّد نوع القطعة وكميتها وسعرها، وأضف قطعاً أخرى، وسيُحسب الإجمالي تلقائياً ويُطبع بتوقيع البائع والعميل وختم المؤسسة."
          action={can("create_invoice") ? (
            <button type="button" className="btn btn-ink" onClick={() => setForm({ kind: tab })}>
              <Plus size={17} /> إنشاء {KIND_AR[tab]}
            </button>) : undefined} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((d) => (
            <article key={d.id} className="card3d p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-lg">{d.customerName}</p>
                  <p className="text-sm text-[#68766D]"><span className="num font-bold text-[#084A38]">{d.number}</span> · {dateAr(d.createdAt)}{d.phone ? <> · <span className="num">{d.phone}</span></> : null}</p>
                </div>
                <p className="font-bold num text-lg">{fmt(d.total, cur)}</p>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2.5">
                {(d.items || []).slice(0, 4).map((it: Any, i: number) => (
                  <span key={i} className="badge b-dim">{it.name} × <span className="num">{fmtN(it.qty)}</span></span>
                ))}
                {(d.items || []).length > 4 && <span className="badge b-dim">+{fmtN(d.items.length - 4)} قطعة</span>}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5 text-sm">
                {d.kind !== "quote" && <span>مدفوع <b className="num text-[#1E7A52]">{fmt(d.paid, cur)}</b></span>}
                {d.kind !== "quote" && <span>متبقي <b className="num text-[#B3402E]">{fmt(d.remaining, cur)}</b></span>}
                {d.kind === "contract" && d.deliveryDate && <span>الاستلام <b>{dateAr(d.deliveryDate)}</b></span>}
                {d.status === "delivered" && <span className="badge b-ok"><CheckCircle2 size={13} /> تم التسليم</span>}
                {d.status === "cancelled" && <span className="badge b-danger">ملغي</span>}
              </div>
              <div className="flex gap-2 mt-3.5">
                <button type="button" className="btn btn-gold flex-1" onClick={() => setPrintDoc(d)}>
                  <Printer size={17} /> طباعة
                </button>
                {can("edit_invoice") && (
                  <button type="button" className="btn btn-ghost" aria-label={`تعديل ${d.number}`}
                    onClick={() => setForm({ kind: d.kind, edit: d })}><Pencil size={16} /> تعديل</button>
                )}
                {can("cancel_invoice") && (
                  <button type="button" className="btn btn-danger" aria-label={`حذف ${d.number}`} disabled={busy}
                    onClick={() => remove(d)}><Trash2 size={16} /></button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {form && (
        <WholesaleForm c={c} kind={form.kind} edit={form.edit || null}
          onClose={() => setForm(null)}
          onSaved={async (res: Any, savedDoc: Any) => {
            setForm(null);
            await c.refresh();
            if (savedDoc) setPrintDoc(savedDoc);
            c.toast(`حُفظ ${KIND_AR[form.kind]} ${res?.number || ""}`);
          }} />
      )}

      {printDoc && (
        <Modal title={`طباعة ${KIND_AR[printDoc.kind]} ${printDoc.number}`} onClose={() => setPrintDoc(null)} wide>
          <div className="flex items-center gap-2 mb-4 flex-wrap">
            {(["A4", "A5"] as const).map((p) => (
              <button key={p} type="button" className={`chip ${paper === p ? "on" : ""}`} aria-pressed={paper === p}
                onClick={() => setPaper(p)}>مقاس {p}</button>
            ))}
            <button type="button" className="btn btn-gold mr-auto" onClick={async () => {
              window.print();
              // فاتورة الجملة فقط: درج الكاشير يفتح بعد الطباعة إن فعّله المالك
              if (printDoc.kind === "invoice") await maybeOpenDrawerOnPrint(c.state.settings, c.toast);
            }}>
              <Printer size={17} /> طباعة الآن
            </button>
          </div>
          <DocPrint c={c} doc={printDoc} paper={paper} />
        </Modal>
      )}
    </div>
  );
}

function WholesaleForm({ c, kind, edit, onClose, onSaved }: Any) {
  const cur = c.state.settings.currency || "ر.س";
  const [customerName, setCustomerName] = useState(edit?.customerName || "");
  const [phone, setPhone] = useState(edit?.phone || "");
  const [items, setItems] = useState<Item[]>(edit?.items?.length
    ? edit.items.map((it: Any) => ({ name: it.name, qty: String(it.qty), price: String(it.price), note: it.note || "" }))
    : [blankItem()]);
  const [discount, setDiscount] = useState(edit ? String(edit.discount || "") : "");
  const [paid, setPaid] = useState(edit ? String(edit.paid || "") : "");
  const [prepDays, setPrepDays] = useState(edit ? String(edit.prepDays || "") : "");
  const [deliveryDate, setDeliveryDate] = useState(edit?.deliveryDate || "");
  const [terms, setTerms] = useState(edit?.terms || "");
  const [body, setBody] = useState(edit?.body || "");
  const [validDays, setValidDays] = useState("15");
  const [status, setStatus] = useState(edit?.status || "active");
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState("");

  const t = totalsOf(items, discount, c.state.settings, kind);
  const remaining = r2(Math.max(0, t.total - Math.min(num(paid), t.total)));
  const cleanItems = () => items
    .filter((it) => it.name.trim() && num(it.qty) > 0)
    .map((it) => ({ name: it.name.trim(), qty: num(it.qty), price: num(it.price), note: it.note.trim() }));

  async function writeWithAi() {
    const ci = cleanItems();
    if (!ci.length) { setError("حدّد نوع قطعة واحدة على الأقل مع كميتها وسعرها أولاً"); return; }
    setAiBusy(true); setError("");
    try {
      const res = await api.aiWholesaleQuote({
        actorId: c.user.id, customerName: customerName.trim(),
        items: ci, validDays: num(validDays) || 15, notes: terms.trim(),
      });
      setBody(res.text || "");
      c.toast(res.ai ? "كتب مساعد AI تعريف السعر" : "كُتب تعريف السعر من بياناتك");
    } catch (e) { setError(errMsg(e)); }
    setAiBusy(false);
  }

  async function save(printAfter: boolean) {
    const ci = cleanItems();
    if (!customerName.trim()) { setError("اسم العميل مطلوب"); return; }
    if (!ci.length) { setError("أضف قطعة واحدة على الأقل بنوعها وكميتها وسعرها"); return; }
    if (kind === "quote" && !body.trim()) { setError("اكتب تعريف السعر بمساعد AI أولاً أو اكتبه يدوياً"); return; }
    setBusy(true); setError("");
    try {
      const res = await api.saveWholesaleDoc({
        actorId: c.user.id, id: edit?.id, kind, customerName: customerName.trim(), phone: phone.trim(),
        items: ci, discount: num(discount), paid: kind === "quote" ? 0 : num(paid),
        prepDays: num(prepDays), deliveryDate, terms: terms.trim(), body: body.trim(), status,
      });
      const savedDoc = printAfter ? {
        id: res.id, kind, number: res.number || edit?.number || "", customerName: customerName.trim(),
        phone: phone.trim(), items: ci.map((it) => ({ ...it, lineTotal: r2(it.qty * it.price) })),
        subtotal: t.subtotal, discount: t.discount, taxAmount: t.taxAmount, total: res.total ?? t.total,
        paid: res.paid ?? num(paid), remaining: res.remaining ?? remaining,
        prepDays: num(prepDays), deliveryDate, terms: terms.trim(), body: body.trim(),
        status, employee: c.user.displayName, createdAt: edit?.createdAt || new Date().toISOString(),
      } : null;
      await onSaved(res, savedDoc);
    } catch (e) { setError(errMsg(e)); }
    setBusy(false);
  }

  const title = edit ? `تعديل ${KIND_AR[kind]} ${edit.number}` : `إصدار ${KIND_AR[kind]}`;
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="اسم العميل *">
            <input {...FIELDS.saveWholesaleDoc.customerName} aria-label="اسم عميل الجملة" value={customerName} onChange={(e) => setCustomerName(e.target.value)}
              placeholder="اسم العميل أو المؤسسة" />
          </Field>
          <Field label="جوال العميل">
            <input aria-label="جوال عميل الجملة" inputMode="tel" dir="ltr" className="text-left"
              value={phone} onChange={(e) => setPhone(normalizeDigits(e.target.value))} placeholder="05xxxxxxxx" />
          </Field>
        </div>

        <div>
          <p className="font-bold mb-2">القطع والكميات والأسعار</p>
          <ItemsEditor items={items} setItems={setItems} cur={cur} />
        </div>

        {kind === "quote" && (
          <div className="rounded-2xl border border-[#DCE4DE] bg-[#FFFFFF] p-4 space-y-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles size={19} className="text-[#084A38]" />
              <p className="font-bold">تعريف السعر عبر مساعد AI</p>
              <span className="text-sm text-[#68766D]">حدّد نوع القطعة وكميتها وسعرها أعلاه، والمساعد يكتب التعريف الرسمي</span>
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
              <Field label="صلاحية التعريف (يوم)">
                <input aria-label="صلاحية تعريف السعر بالأيام" inputMode="numeric" dir="ltr" className="text-center"
                  value={validDays} onChange={(e) => setValidDays(normalizeDigits(e.target.value))} />
              </Field>
              <button type="button" className="btn btn-ink" disabled={aiBusy} onClick={writeWithAi}>
                <Sparkles size={17} /> {aiBusy ? "جارٍ الكتابة…" : "اكتب تعريف السعر"}
              </button>
            </div>
            <Field label="نص تعريف السعر (قابل للتعديل قبل الحفظ والطباعة)">
              <textarea aria-label="نص تعريف السعر" rows={10} value={body} onChange={(e) => setBody(e.target.value)}
                placeholder="اضغط «اكتب تعريف السعر» فيكتبه المساعد من القطع والأسعار التي حددتها…" />
            </Field>
          </div>
        )}

        {kind === "contract" && (
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="فترة التجهيز (يوم)">
              <input aria-label="فترة تجهيز عقد الجملة بالأيام" inputMode="numeric" dir="ltr" className="text-center font-bold"
                value={prepDays} onChange={(e) => setPrepDays(normalizeDigits(e.target.value))} placeholder="14" />
            </Field>
            <Field label="تاريخ الاستلام">
              <input aria-label="تاريخ استلام عقد الجملة" type="date" value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)} />
            </Field>
          </div>
        )}

        <div className="grid sm:grid-cols-3 gap-3">
          <Field label={`الخصم (${cur})`}>
            <input aria-label="خصم مستند الجملة" inputMode="decimal" dir="ltr" className="text-center"
              value={discount} onChange={(e) => setDiscount(normalizeDigits(e.target.value))} placeholder="0" />
          </Field>
          {kind !== "quote" && (
            <Field label={`المدفوع (${cur})`}>
              <input aria-label="المدفوع في مستند الجملة" inputMode="decimal" dir="ltr" className="text-center font-bold"
                value={paid} onChange={(e) => setPaid(normalizeDigits(e.target.value))} placeholder="0" />
            </Field>
          )}
          <Field label="الحالة">
            <select aria-label="حالة مستند الجملة" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">قيد التنفيذ</option>
              <option value="delivered">تم التسليم</option>
              <option value="cancelled">ملغي</option>
            </select>
          </Field>
        </div>

        <Field label={kind === "contract" ? "شروط إضافية في العقد" : "ملاحظات تظهر في الطباعة"}>
          <textarea aria-label="شروط أو ملاحظات مستند الجملة" rows={3} value={terms}
            onChange={(e) => setTerms(e.target.value)}
            placeholder={kind === "contract" ? "مثال: الدفعة الثانية عند منتصف التنفيذ، والتعديل بعد القص على حساب العميل…" : "ملاحظات اختيارية…"} />
        </Field>

        <div className="rounded-2xl bg-[#0E1F18] text-[#EFF3F0] p-4 space-y-1.5 text-[15.5px]">
          <p className="flex justify-between"><span>المجموع الفرعي</span><b className="num">{fmt(t.subtotal, cur)}</b></p>
          {t.discount > 0 && <p className="flex justify-between"><span>الخصم</span><b className="num">−{fmt(t.discount, cur)}</b></p>}
          {t.taxAmount > 0 && <p className="flex justify-between"><span>الضريبة</span><b className="num">{fmt(t.taxAmount, cur)}</b></p>}
          <p className="flex justify-between text-lg border-t border-white/20 pt-2"><span className="font-bold">الإجمالي العام</span><b className="num">{fmt(t.total, cur)}</b></p>
          {kind !== "quote" && (
            <p className="flex justify-between"><span>المتبقي بعد المدفوع</span><b className="num text-[#BFD9CC]">{fmt(remaining, cur)}</b></p>
          )}
        </div>

        {error && <p role="alert" className="bg-[#fbeae6] text-[#B3402E] rounded-xl px-3 py-2.5 text-sm font-semibold">{error}</p>}
        <div className="flex gap-2 pb-safe">
          <button type="button" className="btn btn-gold flex-1" disabled={busy} onClick={() => save(true)}>
            <Printer size={17} /> {busy ? "جارٍ الحفظ…" : "حفظ وطباعة"}
          </button>
          <button type="button" className="btn btn-ink flex-1" disabled={busy} onClick={() => save(false)}>
            <FileText size={17} /> حفظ فقط
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}><X size={17} /> إلغاء</button>
        </div>
      </div>
    </Modal>
  );
}
