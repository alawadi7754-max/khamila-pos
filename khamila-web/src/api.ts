import type { Actions } from "../server/actions";
import { createActionClient } from "./shims/transport";

const raw = createActionClient<typeof Actions>();

/* =====================================================================
   خميلة محلياً أولاً (Local-First):
   كل حفظ/إضافة/تأكيد يُكتب فوراً على الجهاز (IndexedDB) ويظهر في الواجهة
   في نفس اللحظة دون انتظار خادم أو إنترنت، ثم تُزامَن العمليات في الخلفية
   دفعة واحدة (syncOps) عند توفر الاتصال، بمعرّف فريد لكل عملية فلا تتكرر
   أبداً عند إعادة الإرسال. الإنترنت للمزامنة فقط، لا للعمل.
   ===================================================================== */

type Any = any;

function sessionInfo(): Any {
  try { return JSON.parse(localStorage.getItem("khamila-session") || "null"); } catch { return null; }
}
function sessionId(): string | undefined { return sessionInfo()?.sessionId; }
function currentUserId(): number | null { return sessionInfo()?.user?.id ?? null; }
function uuid(): string {
  const c = (globalThis as Any).crypto;
  return c?.randomUUID ? c.randomUUID() : `op-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
const clone = <T,>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)));
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/* ---------------- IndexedDB: حالة، صندوق مزامنة، صور ---------------- */
const DB_NAME = "khamila-local-v1";
let dbPromise: Promise<IDBDatabase | null> | null = null;
function idb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of ["kv", "ops", "images"]) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbPromise;
}
async function idbOp<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await idb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      tx.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}
const kvGet = (k: string) => idbOp<Any>("kv", "readonly", (s) => s.get(k));
const kvPut = (k: string, v: Any) => idbOp("kv", "readwrite", (s) => s.put(v, k));

/* تشفير الحقول الحساسة في صندوق المزامنة (كلمة مرور متجر/موظف، رمز بوابة)
   بمفتاح جهاز غير قابل للتصدير محفوظ في IndexedDB — لا نص صريح على القرص. */
let deviceKeyPromise: Promise<CryptoKey | null> | null = null;
function deviceKey(): Promise<CryptoKey | null> {
  if (deviceKeyPromise) return deviceKeyPromise;
  deviceKeyPromise = (async () => {
    try {
      const existing = await kvGet("device-key");
      if (existing) return existing as CryptoKey;
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await kvPut("device-key", key);
      return key;
    } catch { return null; }
  })();
  return deviceKeyPromise;
}
const SENSITIVE = ["portalCode", "password", "token", "code"];
async function sealOp(op: OutboxOp): Promise<Any> {
  const args: Any = { ...op.args };
  const secret: Any = {};
  for (const k of SENSITIVE) if (args[k]) { secret[k] = args[k]; delete args[k]; }
  const stored: Any = { ...op, args };
  if (Object.keys(secret).length) {
    const key = await deviceKey();
    if (key) {
      try {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
          new TextEncoder().encode(JSON.stringify(secret)));
        stored.sealed = { iv: [...iv], data: [...new Uint8Array(data)] };
      } catch { /* يبقى الحقل محذوفاً من القرص */ }
    }
  }
  return stored;
}
async function unsealOp(stored: Any): Promise<OutboxOp> {
  const op: OutboxOp = { ...stored, args: { ...(stored.args || {}) } };
  delete (op as Any).sealed;
  if (stored.sealed) {
    const key = await deviceKey();
    if (key) {
      try {
        const plain = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: new Uint8Array(stored.sealed.iv) }, key, new Uint8Array(stored.sealed.data));
        Object.assign(op.args, JSON.parse(new TextDecoder().decode(plain)));
      } catch { /* مفتاح مختلف: العملية تبقى بلا الحقل السري */ }
    }
  }
  return op;
}

/* ---------------- صندوق المزامنة ---------------- */
export interface OutboxOp {
  opId: string; action: string; args: Record<string, unknown>; label: string; at: string;
  tempId?: number; portalStore?: string; failed?: string; attempts?: number;
}
const OUTBOX_KEY = "khamila-outbox";
const QUEUEABLE: Record<string, string> = {
  saveInvoice: "فاتورة", recordStoreSettlement: "دفعة مصممة", addPayment: "دفعة",
  saveExpense: "مصروف", saveCustomer: "عميلة", deleteCustomer: "حذف عميلة",
  updateOrderStatus: "حالة طلب", confirmScan: "مسح باركود", markPrinted: "تعليم طباعة",
  stockMovement: "حركة مخزون", staffTransaction: "حركة موظف",
  supplierPayment: "دفعة مورد", saveClosing: "إقفال", reopenClosing: "إعادة فتح إقفال",
  saveStore: "مصممة", deleteStore: "حذف مصممة", saveModel: "موديل", deleteModel: "حذف موديل",
  restoreModelVersion: "استعادة إصدار موديل", manageStoreShare: "كلمة مرور متجر",
  saveInventoryItem: "صنف مخزون", deleteInventoryItem: "حذف صنف", deleteExpense: "حذف مصروف",
  saveStaff: "موظف", deleteStaffTx: "حذف حركة موظف", saveSupplier: "مورد", savePurchase: "مشتريات مورد",
  saveSettings: "إعدادات", cancelInvoice: "إلغاء فاتورة",
  saveBranch: "فرع", saveWholesaleDoc: "مستند جملة", deleteWholesaleDoc: "حذف مستند جملة",
  saveStoreAdvance: "مشتريات مقدمة لمتجر", deleteStoreAdvance: "حذف مشتريات مقدمة",
  verifyStoreSettlement: "تأكيد دفعة متجر", reverseStoreSettlement: "عكس دفعة متجر",
  saveUser: "حساب موظف", deleteUser: "حذف حساب موظف",
  submitStoreOrder: "طلب متجر", updateStoreOrder: "تعديل طلب متجر",
  deleteStoreOrder: "حذف طلب متجر", reportStorePayment: "دفعة متجر",
};
const PORTAL_ACTIONS = new Set(["submitStoreOrder", "updateStoreOrder", "deleteStoreOrder", "reportStorePayment"]);

let ops: OutboxOp[] = [];
let opsHydrated = false;
export function listOutbox(): OutboxOp[] { return ops; }
export function listFailedOps(): OutboxOp[] { return ops.filter((o) => o.failed); }

function notifyOutbox() {
  try { window.dispatchEvent(new Event("khamila-outbox")); } catch { /* ignore */ }
}
function mirrorOps() {
  try {
    const mirror = ops.map((o) => {
      const args: Any = { ...o.args };
      for (const k of SENSITIVE) delete args[k];
      return { ...o, args };
    });
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(mirror));
  } catch { /* ممتلئ: IndexedDB هي الأساس */ }
}
async function persistOps() {
  mirrorOps();
  const sealed = await Promise.all(ops.map(sealOp));
  await kvPut("outbox", sealed);
}
let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persistOpsSoon() {
  mirrorOps();
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => { void persistOps(); }, 120);
  notifyOutbox();
}
export async function hydrateOutbox(): Promise<void> {
  if (opsHydrated) return;
  opsHydrated = true;
  let stored: Any[] = [];
  try { stored = (await kvGet("outbox")) || []; } catch { stored = []; }
  const fromIdb: OutboxOp[] = [];
  for (const s of Array.isArray(stored) ? stored : []) {
    try { fromIdb.push(await unsealOp(s)); } catch { /* عملية تالفة تُتخطى */ }
  }
  let mirror: OutboxOp[] = [];
  try { mirror = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]"); } catch { mirror = []; }
  const byId = new Map<string, OutboxOp>();
  for (const o of mirror) if (o?.opId) byId.set(o.opId, o);
  for (const o of fromIdb) if (o?.opId) byId.set(o.opId, o);
  const early = ops.filter((o) => !byId.has(o.opId));
  ops = [...[...byId.values()].sort((a, b) => String(a.at).localeCompare(String(b.at))), ...early];
  notifyOutbox();
  if (ops.length) scheduleSync(600);
}
void hydrateOutbox();

/* ---------------- الحالة المحلية (مصدر الحقيقة للواجهة) ---------------- */
const localStates = new Map<number, Any>();
const stateTimers = new Map<number, ReturnType<typeof setTimeout>>();
function notifyState() {
  try { window.dispatchEvent(new Event("khamila-local-state")); } catch { /* ignore */ }
}
export function getLocalState(userId?: number | null): Any {
  const id = userId ?? currentUserId();
  return id ? localStates.get(id) || null : null;
}
function persistState(userId: number) {
  const prev = stateTimers.get(userId);
  if (prev) clearTimeout(prev);
  stateTimers.set(userId, setTimeout(() => {
    const st = localStates.get(userId);
    if (st) void kvPut(`state:${userId}`, st);
  }, 200));
}
export async function loadLocalState(userId: number): Promise<Any> {
  if (localStates.has(userId)) return localStates.get(userId);
  let st = await kvGet(`state:${userId}`);
  if (!st) {
    try {
      const legacy = JSON.parse(localStorage.getItem(`khamila-state-cache-${userId}`) || "null");
      if (legacy && legacy.__userId === userId) st = legacy;
    } catch { /* لا نسخة قديمة */ }
  }
  if (st && !localStates.has(userId)) {
    localStates.set(userId, st);
    notifyState();
  }
  return localStates.get(userId) || null;
}
/* حماية بيانات الجهاز عند نقل التخزين: إن كانت على الجهاز سجلات غير
   موجودة على الخادم (فاتورة برقمها، متجر باسمه، موديل، عميلة بجوالها)
   فلا تُستبدل الحالة المحلية بحالة الخادم أبداً قبل مصالحة ناجحة ترفع
   الناقص إلى الخادم وتعيد الحالة المدمجة. فشل المصالحة يُبقي بيانات
   الجهاز كما هي ويُعاد المحاولة مع كل جلب لاحق. */
const reconciling = new Set<number>();
function localOnlyCount(local: Any, server: Any): number {
  if (!local || !server) return 0;
  let n = 0;
  const serverInvoices = new Set((server.invoices || []).map((i: Any) => i.number));
  for (const i of local.invoices || [])
    if (i.id > 0 && i.number && !serverInvoices.has(i.number)) n++;
  const serverStores = new Set((server.stores || []).map((s: Any) => String(s.name || "").trim()));
  for (const s of local.stores || [])
    if (s.id > 0 && s.name && !serverStores.has(String(s.name).trim())) n++;
  const storeName = (list: Any[], id: Any) =>
    String((list || []).find((s: Any) => s.id === id)?.name || "").trim();
  const serverModels = new Set((server.models || []).map((m: Any) =>
    `${storeName(server.stores, m.storeId)}|${m.sku || m.name}`));
  for (const m of local.models || [])
    if (m.id > 0 && !serverModels.has(`${storeName(local.stores, m.storeId)}|${m.sku || m.name}`)) n++;
  const norm = (p: Any) => String(p || "").replace(/[^\d]/g, "").replace(/^966/, "0");
  const serverPhones = new Set((server.customers || []).map((c: Any) => norm(c.phone)));
  for (const c of local.customers || [])
    if (c.id > 0 && c.phone && !serverPhones.has(norm(c.phone))) n++;
  const serverWholesale = new Set((server.wholesale || []).map((w: Any) => w.number));
  for (const w of local.wholesale || [])
    if (w.id > 0 && w.number && !serverWholesale.has(w.number)) n++;
  return n;
}
function reconcilePayload(local: Any): Any {
  const data = clone(local);
  const attach = (row: Any, url: Any) => {
    if (row && typeof url === "string" && url.startsWith("data:image/")) row._imageDataUrl = url;
  };
  for (const m of data.models || []) {
    attach(m, m.imageUrl);
    // صور الموديل الإضافية (أكثر من عشر) تُرفع بايتاتها مع المصالحة أيضاً
    if (Array.isArray(m.extraImageUrls))
      m._extraImageDataUrls = m.extraImageUrls.map((u: Any) =>
        typeof u === "string" && u.startsWith("data:image/") ? u : "");
  }
  for (const s of data.stores || []) attach(s, s.logoUrl);
  for (const e of data.expenses || []) attach(e, e.receiptUrl);
  for (const p of data.purchases || []) attach(p, p.imageUrl);
  for (const a of data.advances || []) attach(a, a.receiptUrl);
  for (const i of data.invoices || []) {
    const snap = i.payload?.modelSnapshot;
    if (snap) attach(snap, snap.imageUrl);
  }
  if (data.settings && typeof data.settings.invoiceLogoUrl === "string"
      && data.settings.invoiceLogoUrl.startsWith("data:image/"))
    data.settings._logoDataUrl = data.settings.invoiceLogoUrl;
  delete data.users; delete data.sessions; delete data.audit; delete data.notificationReads;
  return data;
}
async function reconcileWithServer(userId: number, local: Any) {
  if (reconciling.has(userId)) return;
  reconciling.add(userId);
  try {
    const sid = sessionId();
    if (!sid || String(sid).startsWith("offline:")) return;
    const res: Any = await (raw as Any).reconcileLocalState({
      actorId: userId, sessionId: sid, data: reconcilePayload(local),
    });
    if (res?.state) {
      const next = applyCachedImages(clone(res.state));
      localStates.set(userId, next);
      persistState(userId);
      notifyState();
      void cacheStateImages(next, () => { persistState(userId); notifyState(); });
      try {
        window.dispatchEvent(new CustomEvent("khamila-synced", { detail: { count: 1 } }));
      } catch { /* ignore */ }
    }
  } catch (e: Any) {
    try {
      window.dispatchEvent(new CustomEvent("khamila-sync-failed", {
        detail: { label: "نقل بيانات الجهاز إلى التخزين الجديد", error: String(e?.message || "") },
      }));
    } catch { /* ignore */ }
  } finally {
    reconciling.delete(userId);
  }
}
export function setServerState(userId: number, data: Any) {
  if (!data) return;
  const pendingMine = ops.some((o) => !PORTAL_ACTIONS.has(o.action) && (o.args as Any).actorId === userId);
  if (pendingMine && localStates.has(userId)) return;
  const local = localStates.get(userId);
  if (local && localOnlyCount(local, data) > 0) {
    void reconcileWithServer(userId, local);
    return;
  }
  const next = applyCachedImages(clone(data));
  localStates.set(userId, next);
  persistState(userId);
  notifyState();
  void cacheStateImages(next, () => { persistState(userId); notifyState(); });
}
function touchState(userId: number | null) {
  if (!userId) return;
  persistState(userId);
  notifyState();
}

/* ---------------- صور محلية ---------------- */
const imageUrlCache = new Map<string, string>();
let imageCacheLoaded = false;
async function loadImageCache() {
  if (imageCacheLoaded) return;
  imageCacheLoaded = true;
  const idx = (await kvGet("image-index")) || {};
  for (const [url, key] of Object.entries(idx)) {
    const rec = await kvGet(`imgcache:${key}`);
    if (rec?.dataUrl) imageUrlCache.set(url, rec.dataUrl);
  }
}
void loadImageCache();
function swapUrl(u: Any): Any {
  return typeof u === "string" && imageUrlCache.has(u) ? imageUrlCache.get(u) : u;
}
function applyCachedImages(state: Any): Any {
  if (!state || !imageUrlCache.size) return state;
  for (const m of state.models || []) {
    m.imageUrl = swapUrl(m.imageUrl);
    if (Array.isArray(m.extraImageUrls)) m.extraImageUrls = m.extraImageUrls.map(swapUrl);
  }
  for (const s of state.stores || []) s.logoUrl = swapUrl(s.logoUrl);
  if (state.settings) state.settings.invoiceLogoUrl = swapUrl(state.settings.invoiceLogoUrl);
  for (const i of state.invoices || []) {
    const snap = i.payload?.modelSnapshot;
    if (snap) snap.imageUrl = swapUrl(snap.imageUrl);
  }
  for (const e of state.expenses || []) e.receiptUrl = swapUrl(e.receiptUrl);
  for (const p of state.purchases || []) p.imageUrl = swapUrl(p.imageUrl);
  for (const a of state.advances || []) a.receiptUrl = swapUrl(a.receiptUrl);
  return state;
}
const cachingUrls = new Set<string>();
async function cacheStateImages(state: Any, onDone: () => void) {
  /* لا بوابة navigator.onLine: على أندرويد قد يقول «غير متصل» والشبكة تعمل،
     فتتعطل المزامنة والدخول خطأً. المحاولة الفعلية هي الحكم. */
  const urls = new Set<string>();
  const add = (u: Any) => { if (typeof u === "string" && /^https?:|^\/api\//.test(u) && !imageUrlCache.has(u)) urls.add(u); };
  for (const m of state.models || []) { add(m.imageUrl); for (const u of m.extraImageUrls || []) add(u); }
  for (const s of state.stores || []) add(s.logoUrl);
  add(state.settings?.invoiceLogoUrl);
  for (const i of state.invoices || []) add(i.payload?.modelSnapshot?.imageUrl);
  const list = [...urls].filter((u) => !cachingUrls.has(u)).slice(0, 300); // صور موديلات كثيرة (أكثر من عشر للموديل) تُخزَّن كلها للعمل دون نت
  if (!list.length) return;
  let changed = false;
  let cursor = 0;
  const worker = async () => {
    while (cursor < list.length) {
      const url = list[cursor++]!;
      cachingUrls.add(url);
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const blob = await res.blob();
        if (!blob.type.startsWith("image/") || blob.size > 4 * 1024 * 1024) continue;
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(String(fr.result));
          fr.onerror = reject;
          fr.readAsDataURL(blob);
        });
        const key = uuid();
        await kvPut(`imgcache:${key}`, { dataUrl });
        const idx = (await kvGet("image-index")) || {};
        idx[url] = key;
        await kvPut("image-index", idx);
        imageUrlCache.set(url, dataUrl);
        changed = true;
      } catch { /* تبقى برابطها وتظهر عند الاتصال */ }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (changed) { applyCachedImages(state); onDone(); }
}

const memImages = new Map<string, Any>();
async function localUpload(args: Any): Promise<{ key: string; url: string }> {
  const key = `local:${uuid()}`;
  const dataUrl = `data:${args.mimeType || "image/jpeg"};base64,${args.dataBase64}`;
  const rec = { dataUrl, mimeType: args.mimeType || "image/jpeg", actorId: args.actorId };
  memImages.set(key, rec);
  await idbOp("images", "readwrite", (s) => s.put(rec, key));
  return { key, url: dataUrl };
}
/* صورة داخل إعدادات (لوقو الفاتورة) أو أي حقل متداخل: تُرفع قبل إرسال العملية */
async function uploadNestedLocalImages(value: Any, actorId: Any): Promise<Any> {
  if (typeof value === "string" && value.startsWith("local:")) {
    const rec = memImages.get(value) || await idbOp<Any>("images", "readonly", (s) => s.get(value));
    if (!rec?.dataUrl) return "";
    const up: Any = await (raw as Any).uploadImage({
      actorId, sessionId: sessionId(),
      dataBase64: String(rec.dataUrl).split(",")[1] || "", mimeType: rec.mimeType || "image/jpeg",
    });
    memImages.delete(value);
    await idbOp("images", "readwrite", (s) => s.delete(value));
    return up.key;
  }
  if (Array.isArray(value)) {
    const out = [];
    for (const v of value) out.push(await uploadNestedLocalImages(v, actorId));
    return out;
  }
  if (value && typeof value === "object") {
    const out: Any = {};
    for (const [k, v] of Object.entries(value)) out[k] = await uploadNestedLocalImages(v, actorId);
    return out;
  }
  return value;
}
async function uploadLocalImages(op: OutboxOp): Promise<void> {
  const before = JSON.stringify(op.args);
  if (!before.includes("local:")) return;
  op.args = await uploadNestedLocalImages(op.args, (op.args as Any).actorId);
}

/* ---------------- معرّفات مؤقتة وأرقام محلية ---------------- */
let tempSeq = 0;
function tempId(): number {
  tempSeq = (tempSeq + 1) % 1000;
  return -((Date.now() - 1700000000000) * 1000 + tempSeq);
}
function nextInvoiceNumber(state: Any, type: string): string {
  const prefix = type === "tailoring" ? "KH-T" : type === "alteration" ? "KH-A" : "KH-S";
  let max = 0;
  for (const i of state?.invoices || []) {
    if (i.type !== type) continue;
    const n = Number(String(i.number || "").split("-").pop()) || 0;
    if (n > max) max = n;
  }
  return `${prefix}-${String(max + 1).padStart(4, "0")}`;
}

/* ---------------- تطبيق العملية على الحالة المحلية فوراً ---------------- */
function upsert(list: Any[], row: Any) {
  const ix = list.findIndex((x) => x.id === row.id);
  if (ix >= 0) list[ix] = { ...list[ix], ...row };
  else list.unshift(row);
  return list;
}
function applyLocal(state: Any, action: string, args: Any, result: Any) {
  if (!state) return;
  const now = new Date().toISOString();
  const base = { id: result?.id ?? args.id ?? tempId(), createdAt: now, updatedAt: now };
  state.invoices = state.invoices || []; state.models = state.models || []; state.stores = state.stores || [];
  state.customers = state.customers || []; state.payments = state.payments || [];
  switch (action) {
    case "saveInvoice": {
      if (args.id && args.id > 0) {
        const inv = state.invoices.find((i: Any) => i.id === args.id);
        if (inv) {
          Object.assign(inv, {
            customerName: args.customerName, phone: args.phone || inv.phone, dueDate: args.dueDate ?? inv.dueDate,
            storeId: args.storeId ?? inv.storeId, modelId: args.modelId ?? inv.modelId,
            subtotal: result.subtotal, discount: result.discount, taxAmount: result.taxAmount,
            total: result.total, remaining: r2(Math.max(0, result.total - inv.paid)),
            payload: { ...args.payload, printed: inv.payload?.printed, printCount: inv.payload?.printCount, source: inv.payload?.source },
            updatedAt: now,
          });
          inv.paymentStatus = inv.remaining <= 0 ? "paid" : inv.paid > 0 ? "partial" : "unpaid";
        }
      } else if (!state.invoices.some((i: Any) => i.id === result.id)) {
        state.invoices.unshift(result);
        if (result.paid > 0) state.payments.unshift({ id: tempId(), invoiceId: result.id,
          cash: Number(args.cash) || 0, card: Number(args.card) || 0, employee: "", createdAt: now });
        if (args.type === "tailoring" && args.phone) {
          const ex = state.customers.find((c: Any) => c.phone === args.phone);
          if (ex) Object.assign(ex, { name: args.customerName, measurements: args.payload?.measurements || ex.measurements, updatedAt: now });
          else state.customers.unshift({ id: tempId(), name: args.customerName, phone: args.phone, notes: "",
            measurements: args.payload?.measurements || {}, usualAdditions: args.payload?.additions || [],
            createdAt: now, updatedAt: now });
        }
        const fid = Number(args.payload?.fabricItemId) || 0;
        const fqty = Number(args.payload?.fabricQty) || 0;
        if (fid && fqty > 0) {
          const item = (state.inventory || []).find((i: Any) => i.id === fid);
          if (item) item.qty = r2(item.qty - fqty);
        }
      }
      break;
    }
    case "addPayment": {
      const inv = state.invoices.find((i: Any) => i.id === args.invoiceId);
      if (inv) {
        const add = (Number(args.cash) || 0) + (Number(args.card) || 0);
        inv.paid = r2(inv.paid + add);
        inv.remaining = Math.max(0, r2(inv.total - inv.paid));
        inv.paymentStatus = inv.remaining <= 0 ? "paid" : inv.paid > 0 ? "partial" : "unpaid";
        state.payments.unshift({ id: tempId(), invoiceId: inv.id, cash: Number(args.cash) || 0,
          card: Number(args.card) || 0, employee: "", createdAt: now });
      }
      break;
    }
    case "recordStoreSettlement": {
      let left = Number(args.amount) || 0;
      const dues = state.invoices.filter((i: Any) => i.storeId === args.storeId && !i.cancelled && i.remaining > 0)
        .sort((a: Any, b: Any) => String(a.createdAt).localeCompare(String(b.createdAt)));
      for (const inv of dues) {
        if (left <= 0) break;
        const pay = Math.min(left, inv.remaining);
        inv.paid = r2(inv.paid + pay); inv.remaining = r2(inv.total - inv.paid);
        inv.paymentStatus = inv.remaining <= 0 ? "paid" : "partial";
        left = r2(left - pay);
      }
      for (const adv of (state.advances || []).filter((x: Any) => x.storeId === args.storeId && x.remaining > 0)) {
        if (left <= 0) break;
        const pay = Math.min(left, adv.remaining);
        adv.paidAmount = r2(adv.paidAmount + pay); adv.remaining = r2(adv.amount - adv.paidAmount);
        left = r2(left - pay);
      }
      state.settlements = [{ id: tempId(), storeId: args.storeId, amount: Number(args.amount) || 0,
        method: args.method || "cash", date: args.date || now.slice(0, 10), note: args.note || "",
        employee: "", source: "admin", verified: 1, upToNumber: "", ordersCount: 0, periodFrom: "", createdAt: now },
        ...(state.settlements || [])];
      break;
    }
    case "verifyStoreSettlement": {
      const st = (state.settlements || []).find((x: Any) => x.id === args.settlementId);
      if (st) st.verified = 1;
      break;
    }
    case "reverseStoreSettlement":
      state.settlements = (state.settlements || []).filter((x: Any) => x.id !== args.settlementId);
      break;
    case "updateOrderStatus": {
      const inv = state.invoices.find((i: Any) => i.id === args.invoiceId);
      if (inv) { if (args.productionStatus) inv.productionStatus = args.productionStatus;
        if (args.receiptStatus) {
          // ختم تاريخ الاستلام: منه يُحسب تنبيه المبلغ المتبقي بعد ٥ و١٠ أيام
          if (args.receiptStatus === "received" && inv.receiptStatus !== "received")
            inv.payload = { ...(inv.payload || {}), receivedAt: now, deliveredAt: now };
          inv.receiptStatus = args.receiptStatus;
        }
        if (args.dueDate) inv.dueDate = args.dueDate; }
      break;
    }
    case "confirmScan": {
      const inv = state.invoices.find((i: Any) => i.id === args.invoiceId);
      if (inv) { if (args.step === "ready") inv.productionStatus = "ready";
        if (args.step === "receive" || args.step === "deliver") {
          if (args.step === "deliver") inv.productionStatus = "ready";
          inv.receiptStatus = "received";
          inv.payload = { ...(inv.payload || {}), receivedAt: now, deliveredAt: now };
        } }
      break;
    }
    case "markNotificationsRead": {
      // قراءة «الجديد» العابر تُحفظ محلياً فوراً (حتى دون اتصال) فلا يرجع
      // بعد إغلاق التنبيهات، وتُزامَن للخادم مع بقية العمليات.
      const have = new Set<string>(state.notificationReads || []);
      for (const k of (args.keys || [])) have.add(String(k));
      state.notificationReads = [...have];
      break;
    }
    case "markPrinted": {
      const inv = state.invoices.find((i: Any) => i.id === args.invoiceId);
      if (inv) inv.payload = { ...(inv.payload || {}), printed: true,
        printCount: Number(inv.payload?.printCount || 0) + 1, lastPrintedAt: now };
      break;
    }
    case "cancelInvoice": {
      const inv = state.invoices.find((i: Any) => i.id === (args.invoiceId ?? args.id));
      if (inv) inv.cancelled = true;
      break;
    }
    case "saveCustomer": {
      const ex = state.customers.find((x: Any) => x.id === args.id || x.phone === args.phone);
      if (ex) Object.assign(ex, { name: args.name, phone: args.phone, notes: args.notes ?? ex.notes,
        measurements: args.measurements ?? ex.measurements, updatedAt: now });
      else state.customers.unshift({ ...base, name: args.name, phone: args.phone, notes: args.notes || "",
        measurements: args.measurements || {}, usualAdditions: args.usualAdditions || [] });
      break;
    }
    case "deleteCustomer":
      state.customers = state.customers.filter((x: Any) => x.id !== args.id); break;
    case "saveStore":
      upsert(state.stores, { ...base, name: args.name, phone: args.phone || "", manager: args.manager || "",
        notes: args.notes || "", status: args.status || "active", logoBlob: args.logoBlob || null,
        logoUrl: args.logoUrl || state.stores.find((s: Any) => s.id === base.id)?.logoUrl || null,
        shareShowPrice: state.stores.find((s: Any) => s.id === base.id)?.shareShowPrice || false,
        hasPortalCode: !!args.portalCode || !!state.stores.find((s: Any) => s.id === base.id)?.hasPortalCode });
      break;
    case "deleteStore":
      state.stores = state.stores.filter((x: Any) => x.id !== args.id);
      state.models = state.models.filter((m: Any) => m.storeId !== args.id);
      break;
    case "manageStoreShare": {
      const st = state.stores.find((x: Any) => x.id === args.storeId);
      if (st) {
        if (args.op === "setCode") st.hasPortalCode = true;
        if (args.op === "revoke") st.hasPortalCode = false;
        if (args.op === "setShowPrice") st.shareShowPrice = !!args.showPrice;
      }
      break;
    }
    case "saveModel":
      upsert(state.models, { ...base, storeId: args.storeId, name: args.name, sku: args.sku || "",
        description: args.description || "", fabric: args.fabric || "", color: args.color || "",
        cut: args.cut || "", sleeve: args.sleeve || "", cloosh: args.cloosh || "",
        additions: args.additions || "", fabricQty: Number(args.fabricQty) || 0,
        basePrice: Number(args.basePrice) || 0, notes: args.notes || "",
        imageBlob: args.imageBlob || null,
        imageUrl: args.imageUrl || state.models.find((m: Any) => m.id === base.id)?.imageUrl || null,
        extraImages: args.extraImages || [],
        extraImageUrls: args.extraImageUrls || state.models.find((m: Any) => m.id === base.id)?.extraImageUrls || [],
        versions: state.models.find((m: Any) => m.id === base.id)?.versions || [] });
      break;
    case "deleteModel":
      state.models = state.models.filter((x: Any) => x.id !== args.id); break;
    case "saveInventoryItem":
      state.inventory = upsert(state.inventory || [], { ...base, ownerType: args.ownerType || "workshop",
        storeId: args.storeId ?? null, name: args.name, code: args.code || "", type: args.type || "",
        color: args.color || "", width: args.width || "", unit: args.unit || "متر",
        qty: Number(args.qty) || 0, minQty: Number(args.minQty) || 0, supplierName: args.supplierName || "",
        purchasePrice: Number(args.purchasePrice) || 0, lastSupply: args.lastSupply || "",
        location: args.location || "", notes: args.notes || "" });
      break;
    case "deleteInventoryItem":
      state.inventory = (state.inventory || []).filter((x: Any) => x.id !== args.id); break;
    case "stockMovement": {
      const it = (state.inventory || []).find((i: Any) => i.id === args.itemId);
      if (it) { const q = Number(args.qty) || 0;
        it.qty = args.kind === "count" ? q : r2(it.qty + (["add", "return"].includes(args.kind) ? q : -q)); }
      state.movements = [{ id: tempId(), itemId: args.itemId, kind: args.kind, qty: Number(args.qty) || 0,
        reason: args.reason || "", invoiceId: null, actor: "", createdAt: now }, ...(state.movements || [])];
      break;
    }
    case "saveExpense":
      state.expenses = upsert(state.expenses || [], { ...base, name: args.name, category: args.category || "أخرى",
        amount: Number(args.amount) || 0, date: args.date || now.slice(0, 10), method: args.method || "cash",
        beneficiary: args.beneficiary || "", employee: "", description: args.description || "",
        receiptBlob: args.receiptBlob || null, receiptUrl: args.receiptUrl || null });
      break;
    case "deleteExpense":
      state.expenses = (state.expenses || []).filter((x: Any) => x.id !== args.id); break;
    case "saveStaff":
      state.staff = upsert(state.staff || [], { ...base, name: args.name, code: args.code || "",
        phone: args.phone || "", job: args.job || "", startDate: args.startDate || "",
        salary: Number(args.salary) || 0, status: args.status || "active", notes: args.notes || "" });
      break;
    case "staffTransaction":
      state.staffTx = [{ id: tempId(), staffId: args.staffId, kind: args.kind, amount: Number(args.amount) || 0,
        method: args.method || "cash", date: args.date || now.slice(0, 10), notes: args.notes || "", createdAt: now },
        ...(state.staffTx || [])];
      break;
    case "deleteStaffTx":
      state.staffTx = (state.staffTx || []).filter((x: Any) => x.id !== args.id); break;
    case "saveSupplier":
      state.suppliers = upsert(state.suppliers || [], { ...base, name: args.name, phone: args.phone || "",
        company: args.company || "", goods: args.goods || "", notes: args.notes || "" });
      break;
    case "savePurchase": {
      const total = r2((Number(args.qty) || 0) * (Number(args.pricePerMeter) || 0));
      state.purchases = upsert(state.purchases || [], { ...base, supplierId: args.supplierId,
        fabric: args.fabric || "", qty: Number(args.qty) || 0, pricePerMeter: Number(args.pricePerMeter) || 0,
        total, paid: Number(args.paid) || 0, remaining: Math.max(0, r2(total - (Number(args.paid) || 0))),
        method: args.method || "cash", invoiceNo: args.invoiceNo || "", date: args.date || now.slice(0, 10),
        imageBlob: null, imageUrl: null, inventoryItemId: null });
      break;
    }
    case "supplierPayment":
      state.supplierPayments = [{ id: tempId(), supplierId: args.supplierId, purchaseId: null,
        amount: Number(args.amount) || 0, method: args.method || "cash", createdAt: now },
        ...(state.supplierPayments || [])];
      break;
    case "saveSettings":
      state.settings = { ...(state.settings || {}), ...(args.settings || args.values || {}) }; break;
    case "saveUser":
      state.users = upsert(state.users || [], { ...base, displayName: args.displayName,
        role: args.role || "staff", permissions: args.permissions || [], branchId: args.branchId ?? null,
        active: args.active === false ? false : true });
      break;
    case "deleteUser":
      state.users = (state.users || []).filter((x: Any) => x.id !== args.id); break;
    case "saveBranch":
      state.branches = upsert(state.branches || [], { ...base, name: args.name, active: true }); break;
    case "saveClosing":
      state.closings = upsert(state.closings || [], { ...base, periodType: args.periodType,
        periodKey: args.periodKey, summary: args.summary || {}, status: "closed", actor: "", reopenedReason: "" });
      break;
    case "reopenClosing": {
      const cl = (state.closings || []).find((x: Any) => x.id === args.id);
      if (cl) { cl.status = "reopened"; cl.reopenedReason = args.reason || ""; }
      break;
    }
    case "saveWholesaleDoc":
      state.wholesale = upsert(state.wholesale || [], { ...result, ...base, id: result.id,
        kind: args.kind, customerName: args.customerName, phone: args.phone || "",
        items: (args.items || []).map((i: Any) => ({ ...i, lineTotal: r2((Number(i.qty) || 0) * (Number(i.price) || 0)) })),
        discount: Number(args.discount) || 0, prepDays: Number(args.prepDays) || 0,
        deliveryDate: args.deliveryDate || "", terms: args.terms || "", body: args.body || "",
        status: args.status || "active", employee: "", branchId: null });
      break;
    case "deleteWholesaleDoc":
      state.wholesale = (state.wholesale || []).filter((x: Any) => x.id !== args.id); break;
    case "saveStoreAdvance": {
      const ex = (state.advances || []).find((x: Any) => x.id === args.id);
      const paidAmount = ex?.paidAmount || 0;
      const amount = Number(args.amount) || 0;
      state.advances = upsert(state.advances || [], { ...base, storeId: args.storeId, name: args.name,
        amount, paidAmount, remaining: Math.max(0, r2(amount - paidAmount)),
        date: args.date || now.slice(0, 10), note: args.note || "",
        receiptBlob: args.receiptBlob || ex?.receiptBlob || null, receiptUrl: args.receiptUrl || ex?.receiptUrl || null,
        employee: ex?.employee || "" });
      break;
    }
    case "deleteStoreAdvance":
      state.advances = (state.advances || []).filter((x: Any) => x.id !== args.id); break;
    default:
      break;
  }
}

function synthetic(state: Any, action: string, args: Any, tid: number): Any {
  const now = new Date().toISOString();
  if (action === "saveInvoice") {
    const p = args.payload || {};
    const itemsSum = (Array.isArray(p.items) ? p.items : [])
      .reduce((a: number, i: Any) => a + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
    const addSum = (args.type === "alteration" ? [] : (Array.isArray(p.additions) ? p.additions : []))
      .reduce((a: number, i: Any) => a + (Number(i.price) || 0), 0);
    const custom = args.type === "store" ? 0 : Number(p.customTotal) || 0;
    const subtotal = r2((Number(p.basePrice) || 0) + itemsSum + addSum + custom);
    const discount = Math.min(Number(p.discount) || 0, subtotal);
    let taxAmount = 0;
    let total = r2(subtotal - discount);
    const s = state?.settings || {};
    if (s.taxEnabled) {
      const rate = Number(s.taxRate) || 0;
      if (s.pricesIncludeTax) taxAmount = r2(total - total / (1 + rate / 100));
      else { taxAmount = r2(total * rate / 100); total = r2(total + taxAmount); }
    }
    const existing = args.id && args.id > 0 ? state?.invoices?.find((i: Any) => i.id === args.id) : null;
    const paid = existing ? existing.paid
      : args.type === "store" ? 0 : r2((Number(args.cash) || 0) + (Number(args.card) || 0));
    const number = existing?.number || args.clientNumber || nextInvoiceNumber(state, args.type);
    const barcode = existing?.barcode || args.clientBarcode || `KH${String(Date.now()).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
    const trackingToken = existing?.trackingToken || args.clientTrackingToken || uuid().replace(/-/g, "");
    return { id: existing?.id ?? tid, number, type: args.type, storeId: args.storeId ?? null,
      modelId: args.modelId ?? null, customerId: null, customerName: args.customerName || "",
      phone: args.phone || "", dueDate: args.dueDate || "", createdAt: existing?.createdAt || now,
      updatedAt: now, cancelled: false, branchId: null, employee: "",
      productionStatus: existing?.productionStatus || "in_progress",
      receiptStatus: existing?.receiptStatus || "not_received",
      paymentStatus: total - paid <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid",
      subtotal, discount, taxAmount, total, paid, remaining: Math.max(0, r2(total - paid)),
      barcode, trackingToken,
      payload: { ...p, printed: existing?.payload?.printed || false,
        printCount: existing?.payload?.printCount || 0, clientOpId: args.clientOpId },
      queued: true, local: true };
  }
  if (action === "saveWholesaleDoc") {
    const items = args.items || [];
    const subtotal = r2(items.reduce((a: number, i: Any) => a + (Number(i.qty) || 0) * (Number(i.price) || 0), 0));
    const discount = Math.min(Number(args.discount) || 0, subtotal);
    let taxAmount = 0;
    let total = r2(subtotal - discount);
    const s = state?.settings || {};
    if (args.kind === "invoice" && s.taxEnabled) {
      const rate = Number(s.taxRate) || 0;
      if (s.pricesIncludeTax) taxAmount = r2(total - total / (1 + rate / 100));
      else { taxAmount = r2(total * rate / 100); total = r2(total + taxAmount); }
    }
    const paid = args.kind === "quote" ? 0 : Math.min(Number(args.paid) || 0, total);
    const prefix = args.kind === "invoice" ? "KH-W" : args.kind === "quote" ? "KH-Q" : "KH-C";
    const existing = args.id && args.id > 0 ? state?.wholesale?.find((w: Any) => w.id === args.id) : null;
    let max = 0;
    for (const w of state?.wholesale || []) if (w.kind === args.kind)
      max = Math.max(max, Number(String(w.number || "").split("-").pop()) || 0);
    return { id: existing?.id ?? tid, number: existing?.number || `${prefix}-${String(max + 1).padStart(4, "0")}`,
      subtotal, discount, taxAmount, total, paid, remaining: Math.max(0, r2(total - paid)),
      queued: true, local: true, createdAt: now };
  }
  return { id: args.id && args.id > 0 ? args.id : tid, ok: true, queued: true, local: true };
}

const CREATE_OF: Record<string, string> = {
  saveInvoice: "saveInvoice", saveModel: "saveModel", saveStore: "saveStore",
  saveCustomer: "saveCustomer", saveInventoryItem: "saveInventoryItem", saveExpense: "saveExpense",
  saveStaff: "saveStaff", saveSupplier: "saveSupplier", savePurchase: "savePurchase",
  saveWholesaleDoc: "saveWholesaleDoc", saveStoreAdvance: "saveStoreAdvance", saveUser: "saveUser",
  saveBranch: "saveBranch", saveClosing: "saveClosing",
};
const DELETE_OF: Record<string, string> = {
  deleteModel: "saveModel", deleteStore: "saveStore", deleteCustomer: "saveCustomer",
  deleteInventoryItem: "saveInventoryItem", deleteExpense: "saveExpense",
  deleteWholesaleDoc: "saveWholesaleDoc", deleteStoreAdvance: "saveStoreAdvance", deleteUser: "saveUser",
};
function findCreateOp(action: string, id: number): OutboxOp | undefined {
  return ops.find((o) => o.action === action && o.tempId === id);
}
function referencesTemp(value: Any, tid: number): boolean {
  if (value === tid) return true;
  if (Array.isArray(value)) return value.some((v) => referencesTemp(v, tid));
  if (value && typeof value === "object") return Object.values(value).some((v) => referencesTemp(v, tid));
  return false;
}
function replaceTemp(value: Any, tid: number, real: number): Any {
  if (value === tid) return real;
  if (Array.isArray(value)) return value.map((v) => replaceTemp(v, tid, real));
  if (value && typeof value === "object") {
    const out: Any = {};
    for (const [k, v] of Object.entries(value)) out[k] = replaceTemp(v, tid, real);
    return out;
  }
  return value;
}

/* ---------------- بوابة المتجر محلياً ---------------- */
const portalStates = new Map<string, Any>();
export function getPortalState(storeName: string): Any { return portalStates.get(storeName) || null; }
export async function loadPortalState(storeName: string): Promise<Any> {
  if (portalStates.has(storeName)) return portalStates.get(storeName);
  const st = await kvGet(`portal:${storeName}`);
  if (st && !portalStates.has(storeName)) { portalStates.set(storeName, st); notifyState(); }
  return portalStates.get(storeName) || null;
}
export function setPortalServerState(storeName: string, data: Any) {
  if (!data) return;
  const pending = ops.some((o) => PORTAL_ACTIONS.has(o.action) && o.portalStore === storeName);
  if (pending && portalStates.has(storeName)) return;
  portalStates.set(storeName, clone(data));
  void kvPut(`portal:${storeName}`, portalStates.get(storeName));
  notifyState();
}
function touchPortal(storeName: string) {
  const st = portalStates.get(storeName);
  if (st) void kvPut(`portal:${storeName}`, st);
  notifyState();
}
function applyPortalLocal(storeName: string, action: string, args: Any, result: Any) {
  const d = portalStates.get(storeName);
  if (!d) return;
  d.myOrders = d.myOrders || [];
  const model = (d.models || []).find((m: Any) => m.id === args.modelId);
  if (action === "submitStoreOrder" || action === "updateStoreOrder") {
    const row = { id: result.id, number: result.number, modelId: args.modelId,
      customerName: args.customerName, modelName: model?.name || "",
      imageUrl: model?.imageUrl || null, modelDescription: model?.description || model?.notes || "",
      measurements: args.measurements || {}, veilType: args.veilType || "بدون طرحة",
      buttons: !!args.buttons, kloshChoice: args.kloshChoice || "", notes: args.notes || "",
      customVals: args.customVals || {}, productionStatus: "in_progress",
      printed: false, printCount: 0, lastPrintedAt: "", canEdit: true,
      total: null, createdAt: new Date().toISOString(), local: true };
    if (action === "updateStoreOrder") {
      const ix = d.myOrders.findIndex((o: Any) => o.id === args.invoiceId);
      if (ix >= 0) d.myOrders[ix] = { ...d.myOrders[ix], ...row, id: args.invoiceId, number: d.myOrders[ix].number };
    } else d.myOrders.unshift(row);
  } else if (action === "deleteStoreOrder") {
    d.myOrders = d.myOrders.filter((o: Any) => o.id !== args.invoiceId);
  } else if (action === "reportStorePayment") {
    const amount = Number(result.amount) || 0;
    if (d.account) d.account.balance = Math.max(0, r2((d.account.balance || 0) - amount));
    d.paymentHistory = [{ id: tempId(), amount, method: args.method || "transfer",
      date: new Date().toISOString().slice(0, 10), source: "store_portal", verified: false,
      upToNumber: "", ordersCount: 0, periodFrom: "", note: "محفوظة على الجهاز — تُرسل للمشغل عند عودة الاتصال",
      createdAt: new Date().toISOString() }, ...(d.paymentHistory || [])];
  }
  touchPortal(storeName);
}

/* ---------------- تنفيذ محلي فوري ---------------- */
function localExecute(action: string, argsIn: Any): Any {
  const args: Any = { ...argsIn };
  const isPortal = PORTAL_ACTIONS.has(action);
  const uid = args.actorId ?? currentUserId();
  if (!isPortal && args.actorId == null && uid) args.actorId = uid;
  const state = uid ? localStates.get(uid) : null;
  const storeName = String(args.__storeName || "");
  delete args.__storeName;

  const delCreate = DELETE_OF[action];
  if (delCreate && typeof args.id === "number" && args.id < 0) {
    const create = findCreateOp(delCreate, args.id);
    if (create) {
      ops = ops.filter((o) => o !== create && !referencesTemp(o.args, args.id));
      if (state) { applyLocal(state, action, args, { id: args.id }); touchState(uid); }
      persistOpsSoon();
      return { ok: true, queued: true, local: true };
    }
  }
  const createAction = CREATE_OF[action];
  if (createAction && typeof args.id === "number" && args.id < 0) {
    const create = findCreateOp(createAction, args.id);
    if (create) {
      const { id: _drop, ...rest } = args;
      create.args = { ...create.args, ...rest, clientOpId: create.opId };
      create.failed = undefined;
      const result = synthetic(state, action, { ...create.args, id: args.id }, args.id);
      if (action === "saveInvoice") {
        result.number = (create.args as Any).clientNumber || result.number;
        result.barcode = (create.args as Any).clientBarcode || result.barcode;
        result.trackingToken = (create.args as Any).clientTrackingToken || result.trackingToken;
        const inv = state?.invoices?.find((i: Any) => i.id === args.id);
        if (inv) Object.assign(inv, result);
      } else if (state) applyLocal(state, action, { ...args }, result);
      touchState(uid);
      persistOpsSoon();
      scheduleSync(500);
      return result;
    }
  }
  if ((action === "updateStoreOrder" || action === "deleteStoreOrder")
      && typeof args.invoiceId === "number" && args.invoiceId < 0) {
    const create = findCreateOp("submitStoreOrder", args.invoiceId);
    if (create) {
      if (action === "deleteStoreOrder") ops = ops.filter((o) => o !== create);
      else {
        const { invoiceId: _drop, token: _t, ...rest } = args;
        create.args = { ...create.args, ...rest, clientOpId: create.opId };
        create.failed = undefined;
      }
      const result = { ok: true, id: args.invoiceId, queued: true, local: true,
        number: (create.args as Any).clientNumber || "" };
      applyPortalLocal(storeName, action, args, result);
      persistOpsSoon();
      scheduleSync(500);
      return result;
    }
  }

  const tid = tempId();
  const opId = String(args.clientOpId || uuid());
  args.clientOpId = opId;
  let result: Any;
  if (action === "saveInvoice" && !(args.id > 0)) {
    args.clientNumber = args.clientNumber || nextInvoiceNumber(state, args.type);
    args.clientBarcode = args.clientBarcode || `KH${String(Date.now()).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
    args.clientTrackingToken = args.clientTrackingToken || uuid().replace(/-/g, "");
  }
  if (action === "submitStoreOrder") {
    const d = portalStates.get(storeName);
    let max = 0;
    for (const o of d?.myOrders || []) max = Math.max(max, Number(String(o.number || "").split("-").pop()) || 0);
    args.clientNumber = args.clientNumber || `KH-S-${String(max + 1).padStart(4, "0")}`;
    args.clientBarcode = args.clientBarcode || `KH${String(Date.now()).slice(-8)}${Math.floor(Math.random() * 90 + 10)}`;
    result = { ok: true, id: tid, number: args.clientNumber, queued: true, local: true };
  } else if (action === "reportStorePayment") {
    const d = portalStates.get(storeName);
    const balance = Number(d?.account?.balance) || 0;
    const amount = args.full || args.amount == null ? balance : r2(Number(args.amount) || 0);
    result = { ok: true, amount, balanceAfter: Math.max(0, r2(balance - amount)),
      full: balance - amount <= 0.001, queued: true, local: true };
  } else {
    result = synthetic(state, action, args, tid);
  }
  const isCreate = (!!createAction && !(args.id > 0)) || action === "submitStoreOrder";
  const op: OutboxOp = { opId, action, args: clone(args), label: QUEUEABLE[action] || action,
    at: new Date().toISOString(), tempId: isCreate ? tid : undefined,
    portalStore: isPortal ? storeName : undefined };
  delete (op.args as Any).sessionId;
  ops = [...ops, op];
  if (isPortal) applyPortalLocal(storeName, action, args, result);
  else if (state) { applyLocal(state, action, args, result); touchState(uid); }
  persistOpsSoon();
  scheduleSync(450);
  return result;
}

/* ---------------- المزامنة الخلفية ---------------- */
let syncing = false;
let syncAgain = false;
let syncStartedAt = 0;
let syncNeedsAuth = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
export function scheduleSync(delay = 450) {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { void syncOutbox(); }, delay);
}
/* حالة المزامنة الحقيقية للواجهة: لا «جارٍ مزامنة» إلا وهي تجري فعلاً،
   وإن تعذّر التحقق من دخول الجهاز على الخادم يُقال ذلك دون إخراج المستخدم. */
export function getSyncStatus() {
  const failed = ops.filter((o) => o.failed).length;
  return { pending: ops.length, failed, syncing, needsAuth: syncNeedsAuth && ops.length > 0 };
}
export function clearSyncAuth() { syncNeedsAuth = false; notifyOutbox(); }
const isNetworkError = (e: Any) =>
  /fetch|network|failed to|load failed|offline|تعذّر الاتصال|networkerror|aborted|timeout|timed out|__sync_timeout__/i.test(String(e?.message || e || ""));
/* مهلة صارمة لكل طلب مزامنة: طلب معلّق على شبكة جوال متقطعة كان يجمّد
   المزامنة كلها (syncing=true للأبد) فتتراكم العمليات ولا تصل أبداً. */
function withSyncTimeout<T>(pr: Promise<T>, ms = 25000): Promise<T> {
  return Promise.race([pr, new Promise<never>((_, rej) =>
    setTimeout(() => rej(new Error("__sync_timeout__ تعذّر الاتصال بالخادم")), ms))]);
}
export function announceNet(ok: boolean) {
  try { window.dispatchEvent(new CustomEvent("khamila-net", { detail: { ok } })); } catch { /* ignore */ }
}
/* كشف رفض التحقق من الدخول داخلياً فقط لتسمية حالة المزامنة — لا قفل ولا
   خروج ولا رسالة انتهاء أبداً؛ الدخول دائم والخروج يدوي فقط. */
const isAuthError = (msg: string) =>
  /تعذّر التحقق من دخول|انتهت\s+جل|جلسة غير صالحة|جلسة غير موثّقة/.test(msg);

async function runBatch(batch: OutboxOp[], envelope: Any): Promise<Any[]> {
  try {
    const res: Any = await withSyncTimeout((raw as Any).syncOps({
      ...envelope,
      ops: batch.map((o) => ({ action: o.action, args: o.args })),
    }));
    if (Array.isArray(res?.results) && res.results.length === batch.length) return res.results;
    throw new Error("__bad_batch__");
  } catch (e: Any) {
    if (isNetworkError(e) || isAuthError(String(e?.message || ""))) throw e;
    const results: Any[] = [];
    for (const o of batch) {
      try {
        const fn = (raw as Any)[o.action];
        const args = envelope.token ? { ...o.args, token: envelope.token }
          : { ...o.args, actorId: envelope.actorId, sessionId: envelope.sessionId };
        results.push({ ok: true, result: await withSyncTimeout(fn(args)) });
      } catch (err: Any) {
        if (isNetworkError(err)) throw err;
        results.push({ ok: false, error: String(err?.message || "تعذّرت المزامنة") });
      }
    }
    return results;
  }
}

export async function syncOutbox(): Promise<number> {
  // جولة جارية: لا يُبتلع الطلب، تُعاد الجولة فور انتهائها. وحارس زمني
  // يحرّر القفل إن علقت جولة رغم المهلة (طلب لا يستجيب أبداً).
  if (syncing && Date.now() - syncStartedAt < 90000) { syncAgain = true; return 0; }
  await hydrateOutbox();
  const sid = sessionId();
  const uid = currentUserId();
  const staffReady = !!sid && !String(sid).startsWith("offline:") && !!uid;
  if (!staffReady && ops.some((o) => !PORTAL_ACTIONS.has(o.action))) {
    // عمليات موظف بلا رمز خادم بعد (دخول دون نت): تنتظر وصول رمز حقيقي،
    // ويجب أن تقول الواجهة ذلك لا «جارٍ مزامنة» — دون إخراج المستخدم.
    syncNeedsAuth = true; notifyOutbox();
  }
  syncing = true;
  syncStartedAt = Date.now();
  notifyOutbox();
  let done = 0;
  try {
    for (let round = 0; round < 20; round++) {
      // التوابع (طباعة/تسليم/دفعة على فاتورة أُنشئت دون نت) تنتظر جولة لاحقة
      // بعد إنشاء أصلها واستبدال معرّفه المؤقت بالحقيقي — لا تُرسل بمعرّف مؤقت أبداً
      const pendingTemps = ops.filter((o) => !o.failed && o.tempId).map((o) => o.tempId!);
      const ready = ops.filter((o) => !o.failed
        && !pendingTemps.some((tid) => tid !== o.tempId && referencesTemp(o.args, tid))
        && (PORTAL_ACTIONS.has(o.action)
        ? !!(o.args as Any).token && !String((o.args as Any).token).startsWith("offline")
        // عملية بلا actorId (أُنشئت قبل ختمه) تُتبنّى لحساب الدخول الحالي
        // بدل أن تبقى معلقة للأبد لا تُرسل ولا تفشل.
        : staffReady && ((o.args as Any).actorId === uid || (o.args as Any).actorId == null)));
      if (!ready.length) break;
      const groups = new Map<string, OutboxOp[]>();
      for (const o of ready) {
        const key = PORTAL_ACTIONS.has(o.action) ? `portal:${(o.args as Any).token}` : "staff";
        groups.set(key, [...(groups.get(key) || []), o]);
      }
      let progressed = false;
      for (const [key, group] of groups) {
        const sliced = group.slice(0, 50);
        // رفع صورة عملية واحدة إن فشل لا يحجب بقية الدفعة كلها خلفه:
        // تُعلَّم عمليته فاشلة ظاهرة وتُعاد، والباقي يكمل في نفس الجولة.
        const batch: OutboxOp[] = [];
        for (const o of sliced) {
          try { await withSyncTimeout(uploadLocalImages(o), 30000); batch.push(o); }
          catch (e: Any) {
            if (isNetworkError(e)) throw e;
            o.failed = `تعذّر رفع صورة العملية: ${String(e?.message || "خطأ غير معروف")}`;
            o.attempts = (o.attempts || 0) + 1;
          }
        }
        if (!batch.length) { persistOpsSoon(); continue; }
        const envelope = key === "staff"
          ? { actorId: uid, sessionId: sid }
          : { token: (batch[0]!.args as Any).token };
        let results: Any[];
        try {
          results = await runBatch(batch, envelope);
        } catch (e: Any) {
          if (isAuthError(String(e?.message || ""))) { syncNeedsAuth = true; }
          throw e;
        }
        for (let i = 0; i < batch.length; i++) {
          const op = batch[i]!;
          const r = results[i];
          if (r?.ok) {
            ops = ops.filter((o) => o.opId !== op.opId);
            done++; progressed = true;
            const realId = Number(r.result?.id) || 0;
            if (op.tempId && realId && realId !== op.tempId) {
              for (const o of ops) o.args = replaceTemp(o.args, op.tempId, realId);
              const st = uid ? localStates.get(uid) : null;
              if (st && !PORTAL_ACTIONS.has(op.action) && uid) {
                localStates.set(uid, replaceTemp(st, op.tempId, realId));
                touchState(uid);
              }
              if (op.portalStore) {
                const pd = portalStates.get(op.portalStore);
                if (pd) { portalStates.set(op.portalStore, replaceTemp(pd, op.tempId, realId)); touchPortal(op.portalStore); }
              }
            }
            if (op.action === "saveInvoice" && r.result?.number && uid) {
              const st = localStates.get(uid);
              const inv = st?.invoices?.find((x: Any) => x.id === realId);
              if (inv) { inv.number = r.result.number; inv.barcode = r.result.barcode || inv.barcode;
                inv.trackingToken = r.result.trackingToken || inv.trackingToken; touchState(uid); }
            }
          } else {
            const msg = String(r?.error || "تعذّرت مزامنة العملية");
            if (isAuthError(msg)) { syncNeedsAuth = true; throw new Error(msg); }
            op.failed = msg;
            op.attempts = (op.attempts || 0) + 1;
            try {
              window.dispatchEvent(new CustomEvent("khamila-sync-failed",
                { detail: { label: op.label, error: msg, opId: op.opId } }));
            } catch { /* ignore */ }
          }
        }
        persistOpsSoon();
      }
      if (!progressed) break;
    }
  } catch (e: Any) {
    /* تبقى العمليات في الصندوق للمحاولة التالية، وحالة الاتصال من المحاولة الفعلية */
    if (isNetworkError(e)) announceNet(false);
  }
  syncing = false;
  if (done > 0) { announceNet(true); syncNeedsAuth = false; }
  persistOpsSoon();
  notifyOutbox();
  if (done > 0) {
    try { window.dispatchEvent(new CustomEvent("khamila-synced", { detail: { count: done } })); } catch { /* ignore */ }
  }
  // طلب مزامنة وصل أثناء الجولة أو عمليات جديدة أُضيفت خلالها: جولة فورية
  // تالية في نفس اللحظة، لا انتظار مؤقّت الثلاثين ثانية.
  if (syncAgain || (done > 0 && ops.some((o) => !o.failed))) { syncAgain = false; scheduleSync(250); }
  return done;
}
export function retryFailedOps() {
  for (const o of ops) o.failed = undefined;
  persistOpsSoon();
  scheduleSync(100);
}
export function discardOp(opId: string) {
  ops = ops.filter((o) => o.opId !== opId);
  persistOpsSoon();
  notifyState();
}
if (typeof window !== "undefined") {
  window.addEventListener("online", () => { retryFailedOps(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && ops.length) scheduleSync(200); });
  let tick = 0;
  setInterval(() => {
    tick++;
    if (ops.some((o) => !o.failed)) scheduleSync(0);
    // الفاشلة تُعاد تلقائياً كل دقيقتين (قد يكون سببها عابراً: جلسة جُدّدت،
    // خادم عاد) بدل بقائها معلقة حتى يضغط المستخدم زر إعادة المحاولة.
    else if (ops.length && tick % 4 === 0) retryFailedOps();
  }, 30000);
}

/* ---------------- واجهة api ---------------- */
const ONLINE_ONLY: Record<string, string> = {
  aiAsk: "مساعد KH AI يحتاج اتصالاً بالإنترنت — بقية التطبيق يعمل كاملاً دون نت",
  aiExpert: "مساعد KH AI يحتاج اتصالاً بالإنترنت — بقية التطبيق يعمل كاملاً دون نت",
  storeAiAsk: "مساعد KH AI يحتاج اتصالاً بالإنترنت — بقية البوابة تعمل كاملة دون نت",
  aiWholesaleQuote: "كتابة تعريف السعر بالذكاء الاصطناعي تحتاج اتصالاً — يمكنك كتابته يدوياً دون نت",
  backupExport: "النسخ الاحتياطي يحتاج اتصالاً بالإنترنت",
  backupImport: "استعادة النسخة الاحتياطية تحتاج اتصالاً بالإنترنت",
  linkGmail: "ربط Gmail يحتاج اتصالاً بالإنترنت",
  scanBarcode: "هذا الباركود غير موجود في بيانات الجهاز — تحقق من الاتصال أو من الكود",
  getTracking: "متابعة الطلب من جهاز آخر تحتاج اتصالاً بالإنترنت",
  sallaPortalStatus: "حالة ربط سلة تحتاج اتصالاً بالإنترنت",
  sallaConnectStart: "ربط سلة يحتاج اتصالاً بالإنترنت",
  sallaSyncNow: "مزامنة طلبات سلة تحتاج اتصالاً بالإنترنت",
  sallaDisconnect: "فصل ربط سلة يحتاج اتصالاً بالإنترنت",
  sallaMapProduct: "ربط منتج سلة بموديل يحتاج اتصالاً بالإنترنت",
  sallaAdminStatus: "حالة ربط سلة تحتاج اتصالاً بالإنترنت",
  sallaAdminConfig: "حفظ بيانات تطبيق سلة يحتاج اتصالاً بالإنترنت",
  sallaRetryEvent: "إعادة معالجة حدث سلة تحتاج اتصالاً بالإنترنت",
  sallaSyncAll: "مزامنة متاجر سلة تحتاج اتصالاً بالإنترنت",
};

export const api = new Proxy(raw, {
  get(target, prop, receiver) {
    const fn = Reflect.get(target, prop, receiver);
    if (typeof fn !== "function") return fn;
    const action = String(prop);
    return async (args: Record<string, unknown> = {}) => {
      const sid = sessionId();
      if (action === "uploadImage") return localUpload(args);
      if (action in QUEUEABLE) return localExecute(action, { ...args });
      const full = sid ? { ...args, sessionId: sid } : args;
      try { const r = await fn(full); announceNet(true); return r; }
      catch (e: Any) {
        if (isNetworkError(e)) {
          announceNet(false);
          if (ONLINE_ONLY[action]) throw new Error(ONLINE_ONLY[action]);
        }
        throw e;
      }
    };
  },
}) as typeof raw;

export type { ApiRequest, ApiResponse } from "./shims/transport";
