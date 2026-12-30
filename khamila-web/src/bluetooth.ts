import { type Any, fmt, dateAr, timeAr, TYPE_AR, MEASURE_FIELDS, invoiceCfg, kloshLabel, drawerCfg } from "./ui";

/* ربط بلوتوث حقيقي عبر Web Bluetooth — لا حالات وهمية:
   الحالة تعكس اتصال GATT الفعلي وأحداث الانقطاع من المتصفح. */

export interface BtDeviceState {
  kind: "printer" | "scanner" | "drawer" | null;
  id: string;
  name: string;
  connected: boolean;
  writable: boolean;
  notify: boolean;
  serviceUuid: string;
  lastConnected: string;
  error: string;
}

const empty = (): BtDeviceState => ({
  kind: null, id: "", name: "", connected: false, writable: false, notify: false,
  serviceUuid: "", lastConnected: "", error: "",
});

export type BtKind = "printer" | "scanner" | "drawer";
export const btState: Record<BtKind, BtDeviceState> = { printer: empty(), scanner: empty(), drawer: empty() };
const listeners = new Set<() => void>();
const scanListeners = new Set<(code: string) => void>();
const devices: Record<string, Any> = {};
const characteristics: Record<string, Any> = {};

function emit() { listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } }); }
export function subscribeBt(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function onBleScan(fn: (code: string) => void): () => void {
  scanListeners.add(fn);
  return () => { scanListeners.delete(fn); };
}
export function bluetoothSupported(): boolean {
  return typeof navigator !== "undefined" && !!(navigator as Any).bluetooth;
}
export function bluetoothCapabilityNote(): string {
  if (bluetoothSupported()) return "";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/iPhone|iPad|iPod/.test(ua))
    return "متصفح آيفون/آيباد (Safari) لا يدعم Web Bluetooth، فلا يمكن ربط طابعة بلوتوث من داخل التطبيق على هذا الجهاز، وفاتورة المتجر تُطبع صامتاً على طابعة بلوتوث مربوطة فقط دون نافذة طباعة النظام. افتح التطبيق من متصفح Chrome على أندرويد أو كمبيوتر واربط الطابعة مرة واحدة من الإعدادات ← الأجهزة المتصلة، وبعدها تُحفظ وتُستخدم تلقائياً. ماسح بلوتوث مقترن من إعدادات النظام كلوحة مفاتيح (HID) يبقى يعمل للمسح.";
  return "هذا المتصفح لا يدعم Web Bluetooth، وفاتورة المتجر تُطبع صامتاً على طابعة بلوتوث مربوطة فقط دون نافذة طباعة النظام. افتح التطبيق من متصفح Chrome/Edge على أندرويد أو كمبيوتر واربط الطابعة مرة واحدة من الإعدادات ← الأجهزة المتصلة، وبعدها تُحفظ وتُستخدم تلقائياً.";
}

/* الطابعة المربوطة تُحفظ على هذا الجهاز وتُعاد وصلتها تلقائياً عند فتح
   التطبيق وعند كل طباعة — الربط اليدوي مرة واحدة فقط من الإعدادات. */
const PRINTER_ID_KEY = "kh-bt-printer-id";
const PRINTER_NAME_KEY = "kh-bt-printer-name";
const DRAWER_ID_KEY = "kh-bt-drawer-id";
const DRAWER_NAME_KEY = "kh-bt-drawer-name";
export const PRINTER_SETUP_DIRECTED_KEY = "kh-printer-setup-directed";
function lsGet(k: string): string {
  try { return localStorage.getItem(k) || ""; } catch { return ""; }
}
function lsSet(k: string, v: string) {
  try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* تخزين غير متاح */ }
}
export const savedPrinterId = () => lsGet(PRINTER_ID_KEY);
export const savedPrinterName = () => lsGet(PRINTER_NAME_KEY);
/* طابعة محفوظة في إعدادات المنشأة (مسجلة عند الربط) — تُجرَّب أيضاً إن لم
   توجد نسخة على هذا الجهاز بعد، كأول فتح بعد التحديث */
export function savedPrinterBtId(settings: Any): string {
  const list: Any[] = settings?.registeredDevices || [];
  const printers = list.filter((d) => d?.type === "thermal_printer" && d?.connection === "webbluetooth" && d?.btId);
  return printers.find((d) => d.isDefault)?.btId || printers[0]?.btId || "";
}
export const hasSavedPrinter = (settings?: Any) => !!savedPrinterId() || !!savedPrinterBtId(settings);
export const savedDrawerId = () => lsGet(DRAWER_ID_KEY);
export const savedDrawerName = () => lsGet(DRAWER_NAME_KEY);
export function savedDrawerBtId(settings: Any): string {
  const list: Any[] = settings?.registeredDevices || [];
  const drawers = list.filter((d) => d?.type === "cash_drawer" && d?.connection === "webbluetooth" && d?.btId);
  return drawers.find((d) => d.isDefault)?.btId || drawers[0]?.btId || "";
}
export const hasSavedDrawer = (settings?: Any) => !!savedDrawerId() || !!savedDrawerBtId(settings);

/* خدمات طابعات BLE الحرارية الشائعة + UART + HID */
const OPTIONAL_SERVICES: Any[] = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  0x1812, 0x180a, 0x1800, 0x1801,
];

async function discover(kind: BtKind, device: Any): Promise<void> {
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let writable: Any = null;
  let notify: Any = null;
  let serviceUuid = "";
  for (const svc of services) {
    let chars: Any[] = [];
    try { chars = await svc.getCharacteristics(); } catch { continue; }
    for (const ch of chars) {
      if (!writable && (ch.properties.write || ch.properties.writeWithoutResponse)) { writable = ch; serviceUuid = svc.uuid; }
      if (!notify && (ch.properties.notify || ch.properties.indicate)) { notify = ch; if (!serviceUuid) serviceUuid = svc.uuid; }
    }
  }
  characteristics[kind] = { writable, notify };
  btState[kind] = {
    kind, id: device.id || "", name: device.name || "جهاز بلوتوث بدون اسم",
    connected: !!device.gatt.connected, writable: !!writable, notify: !!notify,
    serviceUuid, lastConnected: new Date().toISOString(), error: "",
  };
  if (kind === "printer" && writable && device.id) {
    // تُحفظ على الجهاز فتُستخدم تلقائياً في كل طباعة قادمة دون ربط جديد،
    // ويُلغى توجيه الإعداد لمرة واحدة لأن الطابعة أصبحت جاهزة
    lsSet(PRINTER_ID_KEY, device.id);
    lsSet(PRINTER_NAME_KEY, btState.printer.name);
    lsSet(PRINTER_SETUP_DIRECTED_KEY, "");
  }
  if (kind === "drawer" && writable && device.id) {
    lsSet(DRAWER_ID_KEY, device.id);
    lsSet(DRAWER_NAME_KEY, btState.drawer.name);
  }
  if (kind === "scanner" && notify) {
    await notify.startNotifications();
    notify.addEventListener("characteristicvaluechanged", (e: Any) => {
      const v: DataView = e.target.value;
      const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      // تقارير HID: بايتات مفاتيح؛ غيرها نص مباشر غالباً في ماسحات UART
      const text = new TextDecoder().decode(bytes).replace(/[^\x20-\x7E]/g, "").trim();
      if (text.length >= 3) scanListeners.forEach((fn) => fn(text));
    });
  }
  emit();
}

const watchedDevices: Record<string, WeakSet<object>> = { printer: new WeakSet(), scanner: new WeakSet(), drawer: new WeakSet() };
function watchDisconnect(kind: BtKind, device: Any) {
  if (watchedDevices[kind]?.has(device)) return; // إعادة الاتصال التلقائية لا تكرر المستمع
  watchedDevices[kind]?.add(device);
  device.addEventListener("gattserverdisconnected", () => {
    btState[kind] = { ...btState[kind], connected: false, writable: false, notify: false };
    characteristics[kind] = {};
    emit();
  });
}

export async function connectBluetooth(kind: BtKind): Promise<BtDeviceState> {
  if (!bluetoothSupported()) throw new Error(bluetoothCapabilityNote());
  const bt = (navigator as Any).bluetooth;
  let device: Any;
  try {
    device = await bt.requestDevice({ acceptAllDevices: true, optionalServices: OPTIONAL_SERVICES });
  } catch (e: Any) {
    const msg = e?.name === "NotFoundError"
      ? "لم يتم اختيار جهاز (أُلغي الاقتران أو لا أجهزة قريبة في وضع الاقتران)."
      : `فشل الاقتران: ${e?.message || e}`;
    btState[kind] = { ...btState[kind], error: msg };
    emit();
    throw new Error(msg);
  }
  devices[kind] = device;
  watchDisconnect(kind, device);
  try {
    await discover(kind, device);
  } catch (e: Any) {
    const msg = `اقترن «${device.name || device.id}» لكن تعذّر فتح اتصال GATT: ${e?.message || e}. تأكد أن الجهاز في وضع الاقتران وقريب، وأن لا تطبيقاً آخر متصلاً به.`;
    btState[kind] = { ...empty(), kind, id: device.id || "", name: device.name || "", error: msg };
    emit();
    throw new Error(msg);
  }
  if (kind === "printer" && !btState.printer.writable)
    btState.printer.error = "الجهاز متصل لكن لم نجد خاصية كتابة للطباعة — قد لا تكون طابعة BLE حرارية مدعومة (بعض الطابعات تعمل Bluetooth Classic فقط ولا تصلح للطباعة الصامتة من التطبيق).";
  if (kind === "drawer" && !btState.drawer.writable)
    btState.drawer.error = "الجهاز متصل لكن لم نجد خاصية كتابة لفتح الدرج — قد لا يكون درج كاشير بلوتوث مدعوماً. أغلب الأدراج تُوصَل بسلك الدرج في الطابعة الحرارية وتُفتح عبرها من نفس الإعدادات.";
  if (kind === "scanner" && !btState.scanner.notify)
    btState.scanner.error = "الجهاز متصل لكن لا توجد خاصية إشعارات BLE — غالباً يعمل كلوحة مفاتيح HID: اقترنه من إعدادات النظام وسيصل المسح لحقل الباركود مباشرة.";
  emit();
  return btState[kind];
}

export async function rememberedDevices(): Promise<{ id: string; name: string }[]> {
  if (!bluetoothSupported()) return [];
  const bt = (navigator as Any).bluetooth;
  if (!bt.getDevices) return [];
  try {
    const list = await bt.getDevices();
    return list.map((d: Any) => ({ id: d.id, name: d.name || "جهاز بلوتوث" }));
  } catch { return []; }
}

export async function reconnectRemembered(kind: BtKind, id: string): Promise<BtDeviceState> {
  const bt = (navigator as Any).bluetooth;
  if (!bt?.getDevices) throw new Error("المتصفح لا يدعم تذكّر الأجهزة المقترنة — استخدم زر الربط من جديد.");
  const list = await bt.getDevices();
  const device = list.find((d: Any) => d.id === id);
  if (!device) throw new Error("الجهاز المتذكَّر غير متاح الآن — شغّله واجعله قريباً ثم حاول، أو اربط من جديد.");
  devices[kind] = device;
  watchDisconnect(kind, device);
  await discover(kind, device);
  return btState[kind];
}

export function disconnectBluetooth(kind: BtKind) {
  try { devices[kind]?.gatt?.disconnect(); } catch { /* already down */ }
  btState[kind] = { ...btState[kind], connected: false, writable: false, notify: false };
  characteristics[kind] = {};
  if (kind === "printer") { lsSet(PRINTER_ID_KEY, ""); lsSet(PRINTER_NAME_KEY, ""); } // قطع صريح = لا إعادة اتصال تلقائية
  if (kind === "drawer") { lsSet(DRAWER_ID_KEY, ""); lsSet(DRAWER_NAME_KEY, ""); }
  emit();
}

export const printerConnected = () => btState.printer.connected && btState.printer.writable;

/* إعادة وصل الطابعة المحفوظة بصمت: تُستدعى عند فتح التطبيق وقبل كل طباعة
   متجر، فلا تظهر نافذة نظام ولا يُطلب ربط جديد ما دامت الطابعة مشغّلة وقريبة.
   محاولة واحدة مشتركة لكل الطبعات المتزامنة، وبمهلة حتى لا تعلّق الطباعة. */
let ensuringPrinter: Promise<boolean> | null = null;
export function ensurePrinterConnected(settings?: Any): Promise<boolean> {
  if (printerConnected()) return Promise.resolve(true);
  if (!bluetoothSupported()) return Promise.resolve(false);
  if (ensuringPrinter) return ensuringPrinter;
  const ids = [...new Set([savedPrinterId(), savedPrinterBtId(settings)].filter(Boolean))];
  if (!ids.length) return Promise.resolve(false);
  ensuringPrinter = (async () => {
    for (const id of ids) {
      try {
        await Promise.race([
          reconnectRemembered("printer", id),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 6000)),
        ]);
        if (printerConnected()) return true;
      } catch { /* الطابعة مطفأة/بعيدة أو الإذن غير محفوظ على هذا الجهاز */ }
    }
    return printerConnected();
  })().finally(() => { ensuringPrinter = null; });
  return ensuringPrinter;
}

/* ---------- ESC/POS: طباعة نقطية (Bitmap) حتى تظهر العربية صحيحة ---------- */

export function receiptLines(state: Any, inv: Any): { text: string; bold?: boolean; big?: boolean; center?: boolean }[] {
  const s = state.settings;
  const cfg = invoiceCfg(s);
  const cur = s.currency;
  const p = inv.payload || {};
  const store = state.stores?.find((x: Any) => x.id === inv.storeId);
  const isStore = inv.type === "store"; // فاتورة المتجر: مواصفات الطلب فقط، بلا أي سعر أو إجمالي
  const L: Any[] = [];
  if (cfg.showLogo && s.invoiceLogoUrl) L.push({ text: "", logoUrl: s.invoiceLogoUrl });
  else if (cfg.showLogo) L.push({ text: "KH  KHAMILA", bold: true, big: true, center: true });
  L.push({ text: s.businessName || "خميلة", bold: true, center: true });
  if (cfg.showPhone && s.phone) L.push({ text: s.phone, center: true });
  if (cfg.showAddress && s.address) L.push({ text: s.address, center: true });
  if (!isStore && cfg.showTaxNumber && s.taxEnabled && s.vatNumber) L.push({ text: `الرقم الضريبي: ${s.vatNumber}`, center: true });
  L.push({ text: "--------------------------------", center: true });
  L.push({ text: `فاتورة ${TYPE_AR[inv.type] || ""}${store ? " — " + store.name : ""}`, bold: true, center: true });
  L.push({ text: inv.number, center: true });
  L.push({ text: timeAr(inv.createdAt), center: true });
  L.push({ text: `العميل: ${inv.customerName}` });
  if (cfg.showCustomerPhone && inv.phone) L.push({ text: `الجوال: ${inv.phone}` });
  if (cfg.showDueDate && inv.dueDate) L.push({ text: `موعد التسليم: ${dateAr(inv.dueDate)}` });
  if (p.modelSnapshot?.name) L.push({ text: `الموديل: ${p.modelSnapshot.name}${p.modelSnapshot.sku ? " " + p.modelSnapshot.sku : ""}`, bold: true });
  if (p.modelSnapshot?.description || p.modelSnapshot?.notes) L.push({ text: `وصف العباية: ${p.modelSnapshot.description || p.modelSnapshot.notes}` });
  const modelImgUrl = p.modelSnapshot?.imageUrl || state.models?.find((x: Any) => x.id === inv.modelId)?.imageUrl;
  if (modelImgUrl) L.push({ text: "", imageUrl: modelImgUrl });
  if (cfg.showMeasurements && inv.type !== "alteration" && p.measurements)
    for (const [k, label] of MEASURE_FIELDS) if (p.measurements[k] && !(k === "cloosh" && p.kloshChoice)) L.push({ text: `${label}: ${p.measurements[k]}`, measure: k });
  if (p.cloosh && !p.kloshChoice && !p.measurements?.cloosh) L.push({ text: `الكلوش: ${p.cloosh}`, measure: "cloosh" });
  if (inv.type === "store") {
    L.push({ text: `●● ${p.veilType || (p.veil ? "طرحة سادة" : "بدون طرحة")}`, bold: true, big: true, center: true });
    L.push({ text: `●● ${p.buttons ? "بطقطق" : "بدون طقطق"}`, bold: true, big: true, center: true });
    if (p.kloshChoice) L.push({ text: `●● ${kloshLabel(p.kloshChoice, cfg)}`, bold: true, big: true, center: true, measure: "cloosh" });
  }
  if (inv.type !== "alteration" && p.fabricName) L.push({ text: `القماش: ${p.fabricName}${p.fabricColor ? " — " + p.fabricColor : ""}` });
  if (inv.type !== "alteration" && p.basePrice > 0 && inv.type !== "store") L.push({ text: `السعر الأساسي: ${fmt(p.basePrice, cur)}` });
  for (const i of p.items || []) L.push({ text: isStore
    ? `${i.name}${i.details ? " — " + i.details : ""}${(i.qty || 1) > 1 ? ` ×${i.qty}` : ""}`
    : `${i.name}${i.details ? " — " + i.details : ""}: ${fmt((i.price || 0) * (i.qty || 1), cur)}` });
  if (cfg.showAdditions && inv.type !== "alteration")
    for (const i of p.additions || []) L.push({ text: isStore
      ? `${i.name}${i.details ? " — " + i.details : ""}`
      : `${i.name}${i.details ? " — " + i.details : ""}: ${fmt(i.price || 0, cur)}` });
  if (p.source === "salla" && p.salla) {
    L.push({ text: `طلب سلة رقم ${p.salla.referenceId}${p.salla.size ? ` — المقاس: ${p.salla.size}` : ""}`, bold: true, center: true });
    for (const o of p.salla.options || []) L.push({ text: `${o.name}: ${o.value}` });
    if (p.salla.orderNote) L.push({ text: `ملاحظات العميلة: ${p.salla.orderNote}` });
    if (p.salla.itemNote) L.push({ text: `ملاحظة على المنتج: ${p.salla.itemNote}` });
    if (p.needsReview) L.push({ text: "منتج سلة بانتظار الربط بموديل — السعر لم يُحدد بعد", bold: true });
  }
  if (cfg.showNotes && p.notes) L.push({ text: `ملاحظات: ${p.notes}` });
  if (!isStore) {
    L.push({ text: "--------------------------------", center: true });
    L.push({ text: `المجموع الفرعي: ${fmt(inv.subtotal, cur)}` });
    if (inv.discount > 0) L.push({ text: `الخصم: -${fmt(inv.discount, cur)}` });
    if (s.taxEnabled && s.showTaxOnInvoice) L.push({ text: `الضريبة ${s.taxRate}%: ${fmt(inv.taxAmount, cur)}` });
    L.push({ text: `الإجمالي: ${fmt(inv.total, cur)}`, bold: true, big: true });
    if (cfg.showPayment) L.push({ text: `المدفوع: ${fmt(inv.paid, cur)}` });
    if (cfg.showRemaining) L.push({ text: `المتبقي: ${fmt(inv.remaining, cur)}`, bold: true });
  }
  if (cfg.showBarcode && inv.barcode) L.push({ text: inv.barcode, center: true });
  if (s.footerText) L.push({ text: s.footerText, center: true });
  return L;
}

/* نفس رسم العباية التوضيحي على قماش الطباعة الحرارية: خط سميك يبيّن موضع القياس */
function drawMeasureDiagram(ctx: CanvasRenderingContext2D, field: string, x: number, y: number, w: number, h: number) {
  const segs: Record<string, [number, number, number, number][]> = {
    length: [[24, 8, 24, 50], [19, 8, 29, 8], [19, 50, 29, 50]],
    width: [[15, 27, 33, 27], [15, 22, 15, 32], [33, 22, 33, 32]],
    shoulder: [[13, 9, 35, 9], [13, 5, 13, 13], [35, 5, 35, 13]],
    sleeveLength: [[34.5, 11, 40.5, 33]],
    sleeveOpening: [[35.5, 37.5, 44, 34]],
    cloosh: [[14, 27, 9.5, 49], [34, 27, 38.5, 49]],
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 48, h / 56);
  ctx.strokeStyle = "#000";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = 1.7;
  ctx.stroke(new Path2D("M18 6 Q24 10 30 6 L36 9 L43 34 L37 36 L35 24 L39 50 Q24 54 9 50 L13 24 L11 36 L5 34 L12 9 Z"));
  ctx.lineWidth = 3.4;
  for (const [x1, y1, x2, y2] of segs[field] || []) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  if (field === "cloosh") ctx.stroke(new Path2D("M9.5 49 Q24 55 38.5 49"));
  ctx.restore();
}

/* ترميز النقطية بأشرطة: الأسطر البيضاء الكاملة لا تُرسل بايتاتها، بل تُغذّى
   الورقة بمقدارها (ESC J) — بايتات أقل بكثير وإرسال أسرع، والنتيجة مطابقة. */
export function encodeRaster(raster: Uint8Array, bytesPerRow: number, height: number): Uint8Array {
  const rowWhite = (row: number) => {
    const off = row * bytesPerRow;
    for (let i = 0; i < bytesPerRow; i++) if (raster[off + i]) return false;
    return true;
  };
  const parts: Uint8Array[] = [new Uint8Array([0x1b, 0x40])]; // ESC @ تهيئة
  let row = 0;
  while (row < height) {
    if (rowWhite(row)) {
      let gap = 0;
      while (row + gap < height && rowWhite(row + gap)) gap++;
      // تغذية الورقة بمقدار الفراغ دون إرسال بايتات بيضاء (ESC J بحد 255 نقطة)
      let left = gap;
      while (left > 0) {
        const step = Math.min(255, left);
        parts.push(new Uint8Array([0x1b, 0x4a, step]));
        left -= step;
      }
      row += gap;
      continue;
    }
    let end = row;
    while (end < height && end - row < 512 && !rowWhite(end)) end++;
    const bandH = end - row;
    parts.push(new Uint8Array([
      0x1d, 0x76, 0x30, 0x00, // GS v 0 نقطية
      bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff,
      bandH & 0xff, (bandH >> 8) & 0xff,
    ]));
    parts.push(raster.subarray(row * bytesPerRow, end * bytesPerRow));
    row = end;
  }
  parts.push(new Uint8Array([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00])); // تغذية + قص جزئي
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

export function renderReceiptBitmap(lines: Any[], widthDots: number, modelImg?: HTMLImageElement | null, logoImg?: HTMLImageElement | null): { bytes: Uint8Array; height: number } {
  const lineH = 32;
  const imgW = widthDots - 24;
  const imgH = modelImg ? Math.min(420, Math.round(imgW * 0.78), Math.max(150, Math.round(imgW * (modelImg.naturalHeight / Math.max(1, modelImg.naturalWidth))))) : 0;
  const logoH = logoImg ? Math.min(120, Math.max(50, Math.round((widthDots * 0.62) * (logoImg.naturalHeight / Math.max(1, logoImg.naturalWidth))))) : 0;
  const height = Math.max(lineH, lines.reduce((a, l) => a + (l.logoUrl ? (logoImg ? logoH + 14 : 0) : l.imageUrl ? (modelImg ? imgH + 14 : 0) : l.measure ? 46 : l.big ? lineH + 14 : lineH), 16));
  const canvas = document.createElement("canvas");
  canvas.width = widthDots;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, widthDots, height);
  ctx.fillStyle = "#000";
  ctx.direction = "rtl";
  let y = 8;
  for (const l of lines) {
    if (l.logoUrl) {
      if (logoImg) {
        const w = Math.min(widthDots * 0.62, logoH * (logoImg.naturalWidth / Math.max(1, logoImg.naturalHeight)));
        ctx.drawImage(logoImg, (widthDots - w) / 2, y + 6, w, logoH);
        y += logoH + 14;
      }
      continue;
    }
    if (l.imageUrl) {
      if (modelImg) {
        // قصّ مركزي يملأ عرض الفاتورة، والتدرج الرمادي يتحول لنقاط بتظليل باير عند التحويل
        const scale = Math.max(imgW / modelImg.naturalWidth, imgH / modelImg.naturalHeight);
        const sw = imgW / scale, sh = imgH / scale;
        ctx.drawImage(modelImg, (modelImg.naturalWidth - sw) / 2, (modelImg.naturalHeight - sh) / 2, sw, sh, 12, y + 6, imgW, imgH);
        ctx.strokeStyle = "#000"; ctx.lineWidth = 2; ctx.strokeRect(12, y + 6, imgW, imgH);
        y += imgH + 14;
      }
      continue;
    }
    const size = l.big ? 34 : 24;
    ctx.font = `${l.bold ? "bold " : ""}${size}px "Rubik", sans-serif`;
    ctx.textAlign = l.center ? "center" : "right";
    const x = l.center ? widthDots / 2 : widthDots - 10;
    if (l.measure) drawMeasureDiagram(ctx, l.measure, 6, y + 3, 32, 38);
    ctx.fillText(String(l.text), x, y + size, widthDots - 16 - (l.measure ? 46 : 0));
    y += l.measure ? 46 : l.big ? lineH + 14 : lineH;
  }
  const img = ctx.getImageData(0, 0, widthDots, height).data;
  const bytesPerRow = Math.ceil(widthDots / 8);
  const raster = new Uint8Array(bytesPerRow * height);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < widthDots; col++) {
      const i = (row * widthDots + col) * 4;
      const lum = 0.299 * (img[i] ?? 255) + 0.587 * (img[i + 1] ?? 255) + 0.114 * (img[i + 2] ?? 255);
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5][(row & 3) * 4 + (col & 3)] ?? 8;
      if (lum < 70 + bayer * 9) {
        const idx = row * bytesPerRow + (col >> 3);
        raster[idx] = (raster[idx] ?? 0) | (0x80 >> (col & 7));
      }
    }
  }
  return { bytes: encodeRaster(raster, bytesPerRow, height), height };
}

/* صور الطباعة تُحمَّل بالتوازي وتُخزَّن: الطباعة الثانية لنفس الموديل/اللوقو
   فورية، ومهلة قصيرة حتى لا تعلّق الطباعة ثوانيَ على صورة بطيئة. */
const printImageCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadPrintImage(url: string): Promise<HTMLImageElement | null> {
  const hit = printImageCache.get(url);
  if (hit) return hit;
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 1500);
    img.onload = () => { clearTimeout(timer); resolve(img.naturalWidth ? img : null); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
  printImageCache.set(url, p);
  if (printImageCache.size > 60) {
    const oldest = printImageCache.keys().next().value;
    if (oldest) printImageCache.delete(oldest);
  }
  return p;
}

export async function escposForInvoice(state: Any, inv: Any, size: string, customWidthMm = 80): Promise<Uint8Array> {
  const widthDots = size === "58" ? 384 : size === "80" ? 576
    : Math.max(256, Math.min(832, Math.round((Number(customWidthMm) || 80) * 8)));
  const url = inv?.payload?.modelSnapshot?.imageUrl
    || state?.models?.find((m: Any) => m.id === inv?.modelId)?.imageUrl || "";
  const logoUrl = invoiceCfg(state?.settings || {}).showLogo ? state?.settings?.invoiceLogoUrl : "";
  const [img, logoImg] = await Promise.all([
    url ? loadPrintImage(url) : Promise.resolve(null),
    logoUrl ? loadPrintImage(logoUrl) : Promise.resolve(null),
  ]);
  return renderReceiptBitmap(receiptLines(state, inv), widthDots, img, logoImg).bytes;
}

export function escposTestReceipt(businessName: string): Uint8Array {
  return renderReceiptBitmap([
    { text: "KH  KHAMILA", bold: true, big: true, center: true },
    { text: businessName || "خميلة", bold: true, center: true },
    { text: "--------------------------------", center: true },
    { text: "طباعة اختبار — طابعة بلوتوث", bold: true, center: true },
    { text: "إذا قرأت هذه الأسطر بالعربية بوضوح", center: true },
    { text: "فالطابعة متصلة وتعمل فعلياً", center: true },
    { text: timeAr(new Date().toISOString()), center: true },
  ], 576).bytes;
}

/* خطة الإرسال: قطع أكبر وبلا نوم مصطنع بين كل قطعة (كان 12ms × مئات القطع
   = ثوانٍ ضائعة) — الانتظار الفعلي لكتابة البلوتوث ينظّم الإيقاع، ووقفة
   قصيرة كل 16KB حتى لا يفيض مخزن الطابعات الحرارية الرخيصة. */
export function chunkPlan(totalBytes: number, withoutResponse: boolean): { chunk: number; chunks: number; pauses: number } {
  const chunk = withoutResponse ? 240 : 180;
  return { chunk, chunks: Math.ceil(totalBytes / chunk), pauses: Math.floor(totalBytes / 16384) };
}

async function writeChunks(ch: Any, bytes: Uint8Array) {
  const withoutResponse = !!ch.properties.writeWithoutResponse;
  const { chunk } = chunkPlan(bytes.length, withoutResponse);
  let sincePause = 0;
  for (let i = 0; i < bytes.length; i += chunk) {
    const part = bytes.subarray(i, i + chunk);
    if (withoutResponse) await ch.writeValueWithoutResponse(part);
    else await ch.writeValueWithResponse(part);
    sincePause += part.length;
    if (sincePause >= 16384 && i + chunk < bytes.length) {
      sincePause = 0;
      await new Promise((r) => setTimeout(r, 25));
    }
  }
}

export async function printViaBluetooth(bytes: Uint8Array): Promise<void> {
  const ch = characteristics.printer?.writable;
  if (!printerConnected() || !ch)
    throw new Error("طابعة البلوتوث غير متصلة — شغّلها واربطها مرة واحدة من الإعدادات ← الأجهزة المتصلة، وبعدها تُستخدم تلقائياً.");
  await writeChunks(ch, bytes);
}

/* ---------- درج الكاشير ----------
   الدرج الموصول بسلك RJ في الطابعة الحرارية يُفتح بأمر ESC/POS القياسي
   ESC p m t1 t2 (نبضة على منفذ 2 أو 5). والدرج البلوتوث المستقل يستقبل
   نفس الأمر عبر قناة كتابته. الإعداد (طريقة التوصيل + الفتح عند الطباعة
   أو لا) من الإعدادات ← الأجهزة المتصلة ← درج الكاشير. */
export const drawerConnected = () => btState.drawer.connected && btState.drawer.writable;
export function drawerKickBytes(pin: Any): Uint8Array {
  return new Uint8Array([0x1b, 0x70, Number(pin) === 5 ? 1 : 0, 0x19, 0xfa]);
}
let ensuringDrawer: Promise<boolean> | null = null;
export function ensureDrawerConnected(settings?: Any): Promise<boolean> {
  if (drawerConnected()) return Promise.resolve(true);
  if (!bluetoothSupported()) return Promise.resolve(false);
  if (ensuringDrawer) return ensuringDrawer;
  const ids = [...new Set([savedDrawerId(), savedDrawerBtId(settings)].filter(Boolean))];
  if (!ids.length) return Promise.resolve(false);
  ensuringDrawer = (async () => {
    for (const id of ids) {
      try {
        await Promise.race([
          reconnectRemembered("drawer", id),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 6000)),
        ]);
        if (drawerConnected()) return true;
      } catch { /* الدرج مطفأ/بعيد أو الإذن غير محفوظ على هذا الجهاز */ }
    }
    return drawerConnected();
  })().finally(() => { ensuringDrawer = null; });
  return ensuringDrawer;
}
/* فتح الدرج الآن حسب إعدادات التوصيل — يرمي خطأ عربياً واضحاً عند التعذر */
export async function openCashDrawer(settings: Any): Promise<void> {
  const cfg = drawerCfg(settings);
  const kick = drawerKickBytes(cfg.pin);
  if (cfg.mode === "bluetooth") {
    if (!(await ensureDrawerConnected(settings)) || !characteristics.drawer?.writable)
      throw new Error("درج الكاشير البلوتوث غير متصل — شغّله واربطه مرة واحدة من الإعدادات ← الأجهزة المتصلة ← درج الكاشير، وبعدها يُعاد وصله تلقائياً.");
    await writeChunks(characteristics.drawer.writable, kick);
    return;
  }
  if (!(await ensurePrinterConnected(settings)) || !characteristics.printer?.writable)
    throw new Error("الدرج موصول بالطابعة لكن طابعة البلوتوث غير متصلة — شغّلها واجعلها قريبة، أو اربطها من الإعدادات ← الأجهزة المتصلة.");
  await writeChunks(characteristics.printer.writable, kick);
}
/* بعد طباعة الفاتورة: يفتح الدرج فقط إن فعّل المالك «فتح الدرج عند طباعة
   الفاتورة» في الإعدادات. فشل الدرج لا يُفشل الطباعة أبداً — تنبيه فقط. */
export async function maybeOpenDrawerOnPrint(settings: Any, toast?: Any): Promise<void> {
  if (!drawerCfg(settings).openOnPrint) return;
  try { await openCashDrawer(settings); }
  catch (e: Any) { toast?.(`طُبعت الفاتورة لكن تعذّر فتح درج الكاشير: ${e?.message || e}`); }
}
