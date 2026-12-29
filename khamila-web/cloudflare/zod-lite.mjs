/* مدقّق خفيف متوافق مع مخططات أكشنز خميلة فقط (object/looseObject/string/
   number/boolean/enum/array/record/any + trim/min/max/positive/optional/
   nullable) — بديل zod الكامل في حزمة Worker حتى تبقى تحت حد وسيط
   النشر. السلوك: تحقق نوع وحدود وتحويل trim، وخطأ يحمل issues[].path
   كما يتوقع معالج /api. نسختا Space وVercel تبقيان على zod الحقيقي،
   والتحقق الجوهري (صلاحيات/أرقام/حالات) داخل الأكشنز نفسها أصلاً. */
class V {
  constructor(fn, opt = false, nul = false) { this.fn = fn; this.opt = opt; this.nul = nul; }
  optional() { return new V(this.fn, true, this.nul); }
  nullable() { return new V(this.fn, this.opt, true); }
  parse(v, path = []) {
    if (v === undefined && this.opt) return undefined;
    if (v === null && this.nul) return null;
    return this.fn(v, path);
  }
  safeParse(v) {
    try { return { success: true, data: this.parse(v) }; }
    catch { return { success: false }; }
  }
}
function fail(path) {
  const e = new Error("بيانات غير مكتملة أو غير صحيحة، راجع الحقول وحاول مرة أخرى");
  e.issues = [{ path }];
  throw e;
}
function strV(checks = []) {
  const v = new V((val, path) => {
    if (typeof val !== "string") fail(path);
    let out = val;
    for (const c of checks) {
      if (c === "trim") out = out.trim();
      else if (c.min !== undefined && out.length < c.min) fail(path);
      else if (c.max !== undefined && out.length > c.max) fail(path);
    }
    return out;
  });
  v.trim = () => strV([...checks, "trim"]);
  v.min = (n) => strV([...checks, { min: n }]);
  v.max = (n) => strV([...checks, { max: n }]);
  return v;
}
function numV(checks = []) {
  const v = new V((val, path) => {
    if (typeof val !== "number" || !Number.isFinite(val)) fail(path);
    for (const c of checks) {
      if (c.min !== undefined && val < c.min) fail(path);
      else if (c.max !== undefined && val > c.max) fail(path);
      else if (c.positive && val <= 0) fail(path);
    }
    return val;
  });
  v.min = (n) => numV([...checks, { min: n }]);
  v.max = (n) => numV([...checks, { max: n }]);
  v.positive = () => numV([...checks, { positive: true }]);
  return v;
}
function arrV(item, checks = []) {
  const v = new V((val, path) => {
    if (!Array.isArray(val)) fail(path);
    for (const c of checks) {
      if (c.min !== undefined && val.length < c.min) fail(path);
      else if (c.max !== undefined && val.length > c.max) fail(path);
    }
    return val.map((x, i) => item.parse(x, [...path, i]));
  });
  v.min = (n) => arrV(item, [...checks, { min: n }]);
  v.max = (n) => arrV(item, [...checks, { max: n }]);
  return v;
}
function objV(shape, loose) {
  return new V((val, path) => {
    if (!val || typeof val !== "object" || Array.isArray(val)) fail(path);
    const out = loose ? { ...val } : {};
    for (const [k, schema] of Object.entries(shape)) {
      const parsed = schema.parse(val[k], [...path, k]);
      if (parsed !== undefined || k in val) out[k] = parsed;
      else delete out[k];
    }
    return out;
  });
}
export const z = {
  any: () => new V((v) => v),
  string: () => strV(),
  number: () => numV(),
  boolean: () => new V((v, p) => (typeof v === "boolean" ? v : fail(p))),
  enum: (vals) => new V((v, p) => (vals.includes(v) ? v : fail(p))),
  literal: (lit) => new V((v, p) => (v === lit ? v : fail(p))),
  array: (item) => arrV(item),
  record: (_k, valSchema) => new V((v, p) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) fail(p);
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = valSchema.parse(x, [...p, k]);
    return out;
  }),
  object: (shape) => objV(shape, false),
  looseObject: (shape) => objV(shape, true),
};
