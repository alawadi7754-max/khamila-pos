/* دخول دون اتصال بكلمة المرور فقط: بعد أول دخول ناجح باتصال يُحفظ لكل
   موظف مُتحقِّق محلي (ملح + PBKDF2، لا كلمة مرور صريحة أبداً) فتعرّفه
   كلمته الخاصة دون إنترنت. لا قفل زمني أبداً: يبقى داخلاً حتى يسجّل
   الخروج بنفسه يدوياً.
   رمز الجلسة الحقيقي يُحفظ مشفراً بمفتاح مشتق من كلمة المرور نفسها،
   فعند عودة النت تُستأنف المزامنة فوراً دون إعادة إدخال الكلمة. */
const KEY = "khamila-offline-cred";
const PORTAL_KEY = "khamila-portal-cred";

async function kdf(password: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 150000, hash: "SHA-256" }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function aesKey(password: string, salt: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: 150000, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function seal(password: string, salt: string, plain: string) {
  const key = await aesKey(password, salt);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return { iv: [...iv], data: [...new Uint8Array(data)] };
}
async function unseal(password: string, salt: string, sealed: any): Promise<string | null> {
  try {
    const key = await aesKey(password, salt);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(sealed.iv) }, key, new Uint8Array(sealed.data));
    return new TextDecoder().decode(plain);
  } catch { return null; }
}
function readAll(): Record<string, any> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (v?.hash) return { [v.user?.id ?? "legacy"]: v };
    return v && typeof v === "object" ? v : {};
  } catch { return {}; }
}
export function hasOfflineCred(): boolean { return Object.keys(readAll()).length > 0; }
export async function saveOfflineCred(password: string, res: any) {
  try {
    const salt = crypto.randomUUID();
    const hash = await kdf(password.trim(), salt);
    const all = readAll();
    for (const k of Object.keys(all)) if (all[k]?.user?.id === res.user.id) delete all[k];
    const sealedSession = res.sessionId && !String(res.sessionId).startsWith("offline:")
      ? await seal(password.trim(), salt, String(res.sessionId)) : null;
    all[String(res.user.id)] = { salt, hash, user: res.user, sealedSession };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* التخزين ممتلئ */ }
}
export async function verifyOffline(password: string): Promise<any | null> {
  try {
    const matches: any[] = [];
    for (const c of Object.values(readAll())) {
      if (!c?.hash || !c?.user) continue;
      if (await kdf(password.trim(), c.salt) === c.hash) matches.push(c);
    }
    if (matches.length !== 1) return null;
    const c = matches[0];
    const realSession = c.sealedSession ? await unseal(password.trim(), c.salt, c.sealedSession) : null;
    return { user: c.user, sessionId: realSession || `offline:${c.user.id}`, offline: !navigator.onLine };
  } catch { return null; }
}

/* بوابة المتجر دون نت: بعد أول دخول باتصال تُحفظ بصمة كلمتها ورمز جلستها
   مشفراً بها واسم متجرها، فتدخل بوابتها وتسجّل طلباتها دون إنترنت وتُزامَن
   عند عودة النت بنفس الرمز، فالرمز لا ينتهي بوقت أبداً. */
function readPortalAll(): Record<string, any> {
  try {
    const v = JSON.parse(localStorage.getItem(PORTAL_KEY) || "null");
    return v && typeof v === "object" ? v : {};
  } catch { return {}; }
}
export function hasPortalCred(): boolean { return Object.keys(readPortalAll()).length > 0; }
export async function savePortalCred(code: string, token: string, storeName: string) {
  try {
    const norm = code.trim().replace(/\s+/g, "").toLowerCase();
    const salt = crypto.randomUUID();
    const hash = await kdf(norm, salt);
    const all = readPortalAll();
    for (const k of Object.keys(all)) if (all[k]?.storeName === storeName) delete all[k];
    all[storeName] = { salt, hash, storeName, sealedToken: await seal(norm, salt, token) };
    localStorage.setItem(PORTAL_KEY, JSON.stringify(all));
  } catch { /* التخزين ممتلئ */ }
}
export async function verifyPortalOffline(code: string): Promise<any | null> {
  try {
    const norm = code.trim().replace(/\s+/g, "").toLowerCase();
    const matches: any[] = [];
    for (const c of Object.values(readPortalAll())) {
      if (!c?.hash || !c?.storeName) continue;
      if (await kdf(norm, c.salt) === c.hash) matches.push(c);
    }
    if (matches.length !== 1) return null;
    const c = matches[0];
    const token = c.sealedToken ? await unseal(norm, c.salt, c.sealedToken) : null;
    return { kind: "store", token: token || `offline-portal:${c.storeName}`, storeName: c.storeName, offline: !navigator.onLine };
  } catch { return null; }
}
