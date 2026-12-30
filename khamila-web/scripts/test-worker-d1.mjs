#!/usr/bin/env node
/* اختبار شامل لحزمة Worker + D1 محلياً: D1 وهمية فوق libsql ملف مؤقت،
   وتنفيذ كل أكشنز النظام بسيناريو واقعي متسلسل (دخول/كاشير/متاجر/
   بوابة/عمال/مخزون/موظفون/موردون/إقفال/جملة/نسخ/مصالحة/مزامنة).
   الاستخدام: node scripts/test-worker-d1.mjs [مسار الحزمة] */
import { createClient } from "@libsql/client";
import { rmSync } from "node:fs";
import { pathToFileURL } from "node:url";

const bundlePath = process.argv[2] || "/tmp/kh-migrate/worker-bundle.js";
const dbFile = "/tmp/kh-migrate/test-d1.db";
for (const s of ["", "-wal", "-shm"]) rmSync(dbFile + s, { force: true });
const client = createClient({ url: `file:${dbFile}` });

class Stmt {
  constructor(sql, args = []) { this.sql = sql; this.args = args; }
  bind(...args) { return new Stmt(this.sql, args); }
  async run() {
    const r = await client.execute({ sql: this.sql, args: this.args });
    return { success: true, meta: { changes: r.rowsAffected, last_row_id: Number(r.lastInsertRowid || 0) } };
  }
  async all() {
    const r = await client.execute({ sql: this.sql, args: this.args });
    return { success: true, results: r.rows.map((row) => ({ ...row })) };
  }
  async first() {
    const r = await this.all();
    return r.results[0] || null;
  }
  async raw() {
    const r = await client.execute({ sql: this.sql, args: this.args });
    return r.rows.map((row) => r.columns.map((c) => row[c]));
  }
}
const fakeD1 = {
  prepare: (sql) => new Stmt(sql),
  batch: async (stmts) => {
    const out = [];
    for (const s of stmts) out.push(await s.run());
    return out;
  },
  exec: async (sql) => { await client.executeMultiple(sql); return { count: 1 }; },
};

const worker = (await import(pathToFileURL(bundlePath).href)).default;
const env = { DB: fakeD1 };
let pass = 0, fail = 0;
const failures = [];
function check(name, cond, extra = "") {
  if (cond) { pass++; }
  else { fail++; failures.push(`${name} ${extra}`); console.log(`✗ ${name} ${extra}`); }
}
async function call(action, args = {}) {
  const res = await worker.fetch(new Request("https://khamila.test/api/action", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args }),
  }), env);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, result: data.result, error: data.error };
}
async function ok(action, args, name = action) {
  const r = await call(action, args);
  check(name, r.status === 200 && !r.error, JSON.stringify(r).slice(0, 220));
  return r.result;
}
async function err(action, args, name) {
  const r = await call(action, args);
  check(name, !!r.error, JSON.stringify(r).slice(0, 220));
  return r;
}

/* البداية والدخول */
let r = await ok("bootstrap", {});
check("bootstrap needsSetup", r.needsSetup === true && r.appVersion === "2026.12.30-3", JSON.stringify(r));
r = await ok("setupAdmin", { displayName: "مدير الاختبار", password: "admin-pass-1", device: "test" });
const adminId = r.user.id; let sid = r.sessionId;
check("setupAdmin session", !!sid && r.user.role === "super_admin");
await err("setupAdmin", { displayName: "ثانٍ", password: "admin-pass-2" }, "setupAdmin twice rejected");
r = await ok("bootstrap", {});
check("bootstrap after setup", r.needsSetup === false);
await err("login", { password: "wrong-pass" }, "login wrong password rejected");
r = await ok("login", { password: "admin-pass-1", device: "test2" });
sid = r.sessionId;
check("login ok", r.user.id === adminId && !!sid);
const A = () => ({ actorId: adminId, sessionId: sid });
await err("getState", { actorId: adminId, sessionId: "bogus" }, "getState bogus session rejected");
r = await ok("getState", A());
check("getState shape", Array.isArray(r.invoices) && Array.isArray(r.stores) && !!r.settings);

/* فروع ومستخدمون وإعدادات */
r = await ok("saveBranch", { ...A(), name: "فرع الاختبار" });
const branchId = r.id;
r = await ok("saveUser", { ...A(), displayName: "موظف اختبار", password: "staff-pass-1",
  role: "staff", permissions: ["view_invoices", "create_invoice"], branchId, active: true });
const staffUserId = r.id;
r = await ok("login", { password: "staff-pass-1", device: "staff" });
check("staff login by password only", r.user.id === staffUserId);
await ok("deleteUser", { ...A(), id: staffUserId });
r = await ok("saveSettings", { ...A(), settings: { phone: "0500000000", lateDays: 9 } });
await err("linkGmail", { ...A(), email: "owner@gmail.com", password: "wrong" }, "linkGmail wrong pw");
await ok("linkGmail", { ...A(), email: "owner@gmail.com", password: "admin-pass-1", autoBackup: "off" });

/* عميلات ومحفظة مقاسات */
r = await ok("saveCustomer", { ...A(), name: "عميلة اختبار", phone: "0551112222",
  measurements: { length: 56, chest: 24 }, usualAdditions: ["طرحة"] });
const customerId = r.id;
r = await ok("saveCustomer", { ...A(), name: "عميلة حذف", phone: "0551113333" });
await ok("deleteCustomer", { ...A(), id: r.id });

/* متجر وموديل ورمز بوابة وعمال */
r = await ok("saveStore", { ...A(), name: "مصممة اختبار", phone: "0552223333", portalCode: "store-code-1" });
const storeId = r.id;
r = await ok("saveModel", { ...A(), storeId, name: "موديل كلوش", sku: "M-1",
  description: "عباية كلوش سوداء", fabric: "كريب", basePrice: 300, cloosh: "نص كلوش" });
const modelId = r.id;
r = await ok("saveModel", { ...A(), id: modelId, storeId, name: "موديل كلوش", sku: "M-1",
  description: "عباية كلوش سوداء محدثة", fabric: "كريب", basePrice: 320, cloosh: "نص كلوش" });
r = await ok("getState", A());
const modelRow = r.models.find((m) => m.id === modelId);
check("model version recorded", (modelRow.versions || []).length >= 1, JSON.stringify(modelRow.versions));
await ok("restoreModelVersion", { ...A(), id: modelId, versionIndex: 0 });
r = await ok("saveModel", { ...A(), storeId, name: "موديل حذف", sku: "M-DEL", basePrice: 100 });
await ok("deleteModel", { ...A(), id: r.id });
await ok("manageStoreShare", { ...A(), storeId, op: "setShowPrice", showPrice: true });
await ok("setWorkerCode", { ...A(), code: "worker-123" });
r = await ok("login", { password: "worker-123", device: "worker" });
check("worker login kind", r.kind === "worker" && !!r.token);
const workerToken = r.token;
r = await ok("workerState", { token: workerToken });
check("workerState no prices", r.models.length >= 1 && !("basePrice" in r.models[0]));

/* بوابة المتجر */
r = await ok("login", { password: "store-code-1", device: "portal" });
check("store login kind", r.kind === "store" && !!r.token, JSON.stringify(r));
const portalToken = r.token;
r = await ok("getStoreShare", { token: portalToken });
check("portal state", !!r.store && Array.isArray(r.models));
r = await ok("submitStoreOrder", { token: portalToken, modelId, customerName: "عميلة بوابة",
  measurements: { length: 54 }, veilType: "طرحة", buttons: true, kloshChoice: "ربع كلوش",
  clientNumber: "KH-S-9001", clientBarcode: "KH90010001" });
const portalInvoiceId = r.id;
check("portal order number kept", r.number === "KH-S-9001", JSON.stringify(r));
r = await ok("updateStoreOrder", { token: portalToken, invoiceId: portalInvoiceId, modelId,
  customerName: "عميلة بوابة معدلة", measurements: { length: 55 } });
r = await ok("submitStoreOrder", { token: portalToken, modelId, customerName: "طلب حذف",
  measurements: {}, clientNumber: "KH-S-9002", clientBarcode: "KH90020002" });
await ok("deleteStoreOrder", { token: portalToken, invoiceId: r.id });
r = await call("storeAiAsk", { token: portalToken, question: "كم طلب عندي وكم المتبقي؟" });
/* محلياً لا ربط Workers AI في env الوهمية: إما إجابة أو رفض صادق AI_NOT_CONFIGURED؛
   حياً الربط موجود في metadata النشر. */
check("storeAiAsk answers or honest AI_NOT_CONFIGURED locally",
  (typeof r.result?.answer === "string" && r.result.answer.length > 5) || /AI_NOT_CONFIGURED/.test(r.error || ""),
  JSON.stringify(r).slice(0, 200));

/* كاشير تفصيل وتعديلات ودفع وباركود ومتابعة */
r = await ok("saveInvoice", { ...A(), type: "tailoring", customerId, customerName: "عميلة اختبار",
  phone: "0551112222", dueDate: "2027-01-10",
  payload: { measurements: { length: 56 }, basePrice: 500, additions: [{ name: "طرحة", price: 0 }] },
  paid: 200, cash: 200 });
const invId = r.id;
check("invoice totals", r.total > 0 && r.remaining === r.total - 200, JSON.stringify(r));
const trackingToken = r.trackingToken; const barcode = r.barcode;
r = await ok("addPayment", { ...A(), invoiceId: invId, cash: 100, card: 0 });
r = await ok("saveInvoice", { ...A(), type: "alteration", customerName: "عميلة تعديل",
  phone: "0553334444", payload: { alterationType: "تعديل الطول", items: [{ name: "تعديل طول", price: 80, qty: 1 }] },
  paid: 80, card: 80 });
const altId = r.id;
await ok("updateOrderStatus", { ...A(), invoiceId: invId, productionStatus: "ready" });
await ok("markPrinted", { ...A(), invoiceId: portalInvoiceId });
await err("updateStoreOrder", { token: portalToken, invoiceId: portalInvoiceId, modelId,
  customerName: "بعد الطباعة" }, "portal edit locked after print");
r = await ok("scanBarcode", { ...A(), code: barcode });
check("scan finds invoice", r.invoice?.id === invId || r.id === invId, JSON.stringify(r).slice(0, 200));
await ok("confirmScan", { ...A(), invoiceId: invId, step: "deliver" });
r = await ok("getTracking", { token: trackingToken });
check("tracking valid minimal", !!r && !JSON.stringify(r).includes("0551112222"), JSON.stringify(r).slice(0, 200));
await err("getTracking", { token: "00000000000000000000000000000000" }, "tracking invalid rejected");
r = await ok("saveInvoice", { ...A(), type: "tailoring", customerName: "إلغاء",
  payload: { basePrice: 10 }, paid: 10, cash: 10 });
await ok("cancelInvoice", { ...A(), invoiceId: r.id, reason: "اختبار" });

/* حساب المتجر: تسويات ومشتريات مقدمة ودفع بوابة */
r = await ok("saveStoreAdvance", { ...A(), storeId, name: "قماش مقدم", amount: 150, date: "2026-12-29" });
const advanceId = r.id;
r = await ok("saveStoreAdvance", { ...A(), storeId, name: "حذف", amount: 10 });
await ok("deleteStoreAdvance", { ...A(), id: r.id });
r = await ok("reportStorePayment", { token: portalToken, amount: 50, method: "transfer",
  clientOpId: "test-pay-1" });
r = await ok("getState", A());
const pendingSettlement = r.settlements.find((s) => s.source === "store_portal" && !s.verified);
check("portal payment pending verify", !!pendingSettlement, JSON.stringify(r.settlements).slice(0, 200));
if (pendingSettlement) await ok("verifyStoreSettlement", { ...A(), settlementId: pendingSettlement.id });
r = await ok("recordStoreSettlement", { ...A(), storeId, amount: 70, method: "cash",
  date: "2026-12-29", clientOpId: "test-settle-1" });
const settlementId = r.settlement?.id || r.id;
if (settlementId) await ok("reverseStoreSettlement", { ...A(), settlementId });

/* مخزون ومصروفات وموظفون وموردون */
r = await ok("saveInventoryItem", { ...A(), ownerType: "workshop", name: "كريب أسود",
  code: "FAB-1", type: "قماش", qty: 50, unit: "متر", minQty: 5 });
const itemId = r.id;
await ok("stockMovement", { ...A(), itemId, kind: "issue", qty: 3, reason: "اختبار" });
r = await ok("saveInventoryItem", { ...A(), ownerType: "store", storeId, name: "قماش متجر", qty: 0 });
await ok("deleteInventoryItem", { ...A(), id: r.id });
r = await ok("saveExpense", { ...A(), name: "إيجار اختبار", category: "إيجار", amount: 1000,
  date: "2026-12-29", method: "transfer" });
const expenseId = r.id;
r = await ok("saveExpense", { ...A(), name: "حذف", amount: 5 });
await ok("deleteExpense", { ...A(), id: r.id });
r = await ok("saveStaff", { ...A(), name: "خياط اختبار", job: "خياط", salary: 2500, phone: "0554445555" });
const staffId = r.id;
r = await ok("staffTransaction", { ...A(), staffId, kind: "advance", amount: 300,
  method: "cash", date: "2026-12-29" });
const staffTxId = r.id;
r = await ok("staffTransaction", { ...A(), staffId, kind: "advance", amount: 10 });
await ok("deleteStaffTx", { ...A(), id: r.id });
r = await ok("saveSupplier", { ...A(), name: "مورد قماش", phone: "0555556666" });
const supplierId = r.id;
r = await ok("savePurchase", { ...A(), supplierId, fabric: "كريب", qty: 20,
  pricePerMeter: 30, paid: 200, method: "cash", date: "2026-12-29" });
await ok("supplierPayment", { ...A(), supplierId, amount: 100, method: "transfer" });

/* إقفال وتنبيهات ومساعد وجملة وصورة */
r = await ok("saveClosing", { ...A(), periodType: "daily", periodKey: "2026-12-29",
  summary: { sales: 580, collections: 380 } });
const closingId = r.id;
await ok("reopenClosing", { ...A(), id: closingId, reason: "اختبار إعادة فتح" });
await ok("markNotificationsRead", { ...A(), keys: ["late:1", "stock:1"] });
r = await call("aiAsk", { ...A(), question: "كم فاتورة عندي؟" });
check("aiAsk answers or honest AI_NOT_CONFIGURED locally",
  typeof (r.result?.answer || r.result?.text) === "string" || /AI_NOT_CONFIGURED/.test(r.error || ""),
  JSON.stringify(r).slice(0, 200));
r = await call("aiExpert", { ...A(), question: "ما المقاس المناسب لطول 165 سم؟" });
check("aiExpert answers or honest AI_NOT_CONFIGURED locally",
  typeof (r.result?.answer || r.result?.text) === "string" || /AI_NOT_CONFIGURED/.test(r.error || ""),
  JSON.stringify(r).slice(0, 200));
await ok("aiFeedback", { ...A(), note: "إجابة مفيدة" });
r = await ok("saveWholesaleDoc", { ...A(), kind: "invoice", customerName: "عميل جملة",
  items: [{ name: "عباية كلوش", qty: 10, price: 180 }], paid: 500 });
const wholesaleId = r.id;
check("wholesale totals", r.total === 1800 && r.remaining === 1300, JSON.stringify(r));
r = await ok("aiWholesaleQuote", { ...A(), customerName: "عميل جملة",
  items: [{ name: "عباية", qty: 5, price: 200 }] });
check("aiWholesaleQuote text", typeof r.text === "string" && r.text.includes("1000"));
r = await ok("saveWholesaleDoc", { ...A(), kind: "quote", customerName: "حذف",
  items: [{ name: "x", qty: 1, price: 1 }] });
await ok("deleteWholesaleDoc", { ...A(), id: r.id });
const pngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
r = await ok("uploadImage", { ...A(), dataBase64: pngB64, mimeType: "image/png" });
check("uploadImage key", !!r.key, JSON.stringify(r));
const blobRes = await worker.fetch(new Request(
  `https://khamila.test/api/blob?key=${encodeURIComponent(r.key)}`), env);
check("blob served", blobRes.status === 200
  && (blobRes.headers.get("content-type") || "").includes("image/png"));

/* نسخ احتياطي ومزامنة ومصالحة */
r = await ok("backupExport", A());
check("backupExport has invoices", Array.isArray(r.data?.invoices) && r.data.invoices.length >= 3);
const backup = r;
r = await ok("syncOps", { actorId: adminId, sessionId: sid, ops: [
  { action: "saveExpense", args: { name: "مصروف مزامنة", amount: 42, clientOpId: "sync-op-1" } },
] });
check("syncOps ok", r.results?.[0]?.ok === true, JSON.stringify(r).slice(0, 200));
r = await ok("syncOps", { actorId: adminId, sessionId: sid, ops: [
  { action: "saveExpense", args: { name: "مصروف مزامنة", amount: 42, clientOpId: "sync-op-1" } },
] });
check("syncOps dedupe", r.results?.[0]?.result?.deduped === true, JSON.stringify(r).slice(0, 200));
r = await ok("getState", A());
check("sync expense once", r.expenses.filter((e) => e.name === "مصروف مزامنة").length === 1);

/* مصالحة: حالة جهاز فيها سجلات غير موجودة على الخادم + صورة محلية */
const localState = JSON.parse(JSON.stringify(r));
localState.stores.push({ id: 777, name: "مصممة من الجهاز", phone: "0559990000",
  status: "active", logoBlob: "img/local-logo", _imageDataUrl: `data:image/png;base64,${pngB64}`,
  createdAt: "2026-12-28T10:00:00.000Z" });
localState.models.push({ id: 778, storeId: 777, name: "موديل جهاز", sku: "DEV-1",
  description: "من الجهاز", basePrice: 250, imageBlob: "img/local-model",
  _imageDataUrl: `data:image/png;base64,${pngB64}`,
  createdAt: "2026-12-28T10:00:00.000Z", updatedAt: "2026-12-28T10:00:00.000Z" });
localState.customers.push({ id: 779, name: "عميلة جهاز", phone: "0559991111",
  measurements: { length: 58 }, usualAdditions: [],
  createdAt: "2026-12-28T10:00:00.000Z", updatedAt: "2026-12-28T10:00:00.000Z" });
localState.invoices.push({ id: 780, number: "KH-T-9001", type: "tailoring",
  customerId: 779, customerName: "عميلة جهاز", phone: "0559991111",
  subtotal: 600, discount: 0, taxAmount: 0, total: 600, paid: 600, remaining: 0,
  productionStatus: "ready", receiptStatus: "not_received", paymentStatus: "paid",
  barcode: "KH90010009", trackingToken: "abcdef0123456789abcdef0123456789",
  dueDate: "2027-01-05", payload: { measurements: { length: 58 } }, cancelled: false,
  createdAt: "2026-12-28T10:00:00.000Z", updatedAt: "2026-12-28T10:00:00.000Z" });
localState.payments.push({ id: 781, invoiceId: 780, cash: 600, card: 0,
  employee: "مدير الاختبار", createdAt: "2026-12-28T10:05:00.000Z" });
r = await ok("reconcileLocalState", { ...A(), data: localState });
check("reconcile merged counts", r.merged?.stores === 1 && r.merged?.models === 1
  && r.merged?.invoices === 1 && r.merged?.customers === 1 && r.merged?.payments === 1,
  JSON.stringify(r.merged));
check("reconcile state has device invoice",
  r.state.invoices.some((i) => i.number === "KH-T-9001"));
const imgRes = await worker.fetch(new Request(
  "https://khamila.test/api/blob?key=img%2Flocal-model"), env);
check("reconcile image stored", imgRes.status === 200);
r = await ok("reconcileLocalState", { ...A(), data: localState });
check("reconcile idempotent", !r.merged?.invoices && !r.merged?.stores,
  JSON.stringify(r.merged));
r = await ok("getTracking", { token: "abcdef0123456789abcdef0123456789" });
check("device invoice tracking works", !!r);

/* استعادة نسخة (بعد المصالحة حتى لا تمسحها) */
await ok("backupImport", { ...A(), data: backup });
r = await ok("getState", A());
check("backupImport restored", r.invoices.length >= 3);

/* جلسات واستعادة كلمة وخروج */
r = await ok("refreshSession", { ...A(), device: "test3" });
const sid2 = r.sessionId;
await ok("renameSession", { ...A(), targetSessionId: sid2, name: "جهاز اختبار" });
await ok("revokeSession", { ...A(), targetSessionId: sid2 });
await err("getState", { actorId: adminId, sessionId: sid2 }, "revoked session rejected");
await ok("requestPasswordReset", { email: "owner@gmail.com" });
r = await ok("managerResetCode", { ...A(), userId: adminId });
check("managerResetCode issued", /^\d{6}$/.test(r.code || ""));
await ok("resetPasswordWithCode", { code: r.code, newPassword: "admin-pass-9" });
await err("login", { password: "admin-pass-1" }, "old password rejected after reset");
r = await ok("login", { password: "admin-pass-9", device: "final" });
sid = r.sessionId;
check("login with new password", !!sid);
await ok("logout", { actorId: adminId, sessionId: sid });
await err("getState", { actorId: adminId, sessionId: sid }, "logout ends session");
await ok("setWorkerCode", { actorId: adminId, sessionId: (await ok("login",
  { password: "admin-pass-9" })).sessionId, code: "" });
await err("login", { password: "worker-123" }, "worker code revoked");
r = await ok("saveStore", { actorId: adminId,
  sessionId: (await ok("login", { password: "admin-pass-9" })).sessionId, name: "متجر حذف" });
await ok("deleteStore", { actorId: adminId,
  sessionId: (await ok("login", { password: "admin-pass-9" })).sessionId, id: r.id });
r = await ok("login", { password: "store-code-1" });
check("store still logs in at end", r.kind === "store");

/* مسارات سلة العامة: توقيع خاطئ يُرفض ولا يُسجَّل، وصفحة الرجوع ترد */
{
  const wh = await worker.fetch(new Request("https://khamila.test/salla/webhook", {
    method: "POST", headers: { "content-type": "application/json", "x-salla-signature": "deadbeef" },
    body: JSON.stringify({ event: "order.created", merchant: 999, data: { id: 1, reference_id: "T1" } }),
  }), env);
  check("salla webhook wrong signature rejected 401", wh.status === 401, String(wh.status));
  const cb = await worker.fetch(new Request("https://khamila.test/salla/callback"), env);
  const cbText = await cb.text();
  check("salla callback page responds", cb.status === 400 && cbText.includes("خميلة"), String(cb.status));
  const st = await call("sallaAdminStatus", { actorId: adminId, sessionId: (await ok("login", { password: "admin-pass-9" })).sessionId });
  check("sallaAdminStatus responds", st.status === 200 && !!st.result?.config, JSON.stringify(st).slice(0, 200));
}

console.log(`\nالنتيجة: ${pass} ناجح، ${fail} فاشل`);
if (failures.length) { console.log(failures.join("\n")); process.exit(1); }
