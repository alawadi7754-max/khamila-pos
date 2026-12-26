/* كتالوج موديلات مصممة واحدة — صور ومواصفات فقط، يُولَّد على الجهاز
   ويُشارك بضغطة واحدة (واتساب/مشاركة النظام) أو يُنزَّل، دون أي رابط خارجي. */
type Any = any;

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    /* crossOrigin يمنع تلوّث الـcanvas بصورة من نطاق آخر فيفشل toBlob بصمت؛
       إن لم يسمح الخادم بـCORS تفشل الصورة وحدها وتُستخدم الخلفية البديلة */
    img.crossOrigin = "anonymous";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}
function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number): number {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  let line = "", yy = y;
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { ctx.fillText(line, x, yy); yy += lh; line = w; }
    else line = t;
  }
  if (line) { ctx.fillText(line, x, yy); yy += lh; }
  return yy;
}

async function renderPage(store: Any, m: Any | null, i: number, total: number, showPrice: boolean, currency: string, withImage: boolean): Promise<Blob | null> {
  const W = 1080, H = 1350;
  const specs = m ? [
    m.sku && `رقم الموديل: ${m.sku}`,
    m.cloosh && `نوع الكلوش: ${m.cloosh}`,
    m.fabric && `نوع القماش: ${m.fabric}${m.color ? ` — ${m.color}` : ""}`,
    m.cut && `القصّة: ${m.cut}`,
    m.sleeve && `الكم: ${m.sleeve}`,
    m.additions && `الإضافات: ${m.additions}`,
    (m.description || m.notes) && `${m.description || m.notes}`,
    showPrice && m.basePrice > 0 && `السعر المتفق عليه: ${m.basePrice} ${currency}`,
  ].filter(Boolean) as string[] : [];
  const estLines = specs.reduce((a, t) => a + Math.max(1, Math.ceil(t.length / 34)), 0) + Math.ceil(String(m?.name || '').length / 22);
  const panel = Math.min(980, 400 + estLines * 48);
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = "#0E1F18"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#EFF3F0"; ctx.fillRect(0, H - panel, W, panel);
  ctx.fillStyle = "#0B5C46"; ctx.fillRect(0, H - panel - 8, W, 8);
  // الصورة
  const img = withImage && m?.imageUrl ? await loadImg(m.imageUrl) : null;
  if (img) {
    const boxH = H - panel, scale = Math.max(W / img.width, boxH / img.height);
    const dw = img.width * scale, dh = img.height * scale;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, boxH); ctx.clip();
    ctx.drawImage(img, (W - dw) / 2, (boxH - dh) / 2, dw, dh); ctx.restore();
  } else {
    ctx.fillStyle = "#BFD9CC"; ctx.textAlign = "center";
    ctx.font = "300 120px Rubik, sans-serif"; ctx.fillText("KH", W / 2, 420);
    ctx.font = "44px Rubik, sans-serif"; ctx.fillText("KHAMILA", W / 2, 500);
  }
  ctx.direction = "rtl"; ctx.textAlign = "right";
  let y = H - panel + 70;
  ctx.fillStyle = "#084A38"; ctx.font = "600 34px 'Rubik', sans-serif";
  ctx.fillText(`موديلات ${store.name} — خميلة`, W - 64, y); y += 66;
  ctx.fillStyle = "#0E1F18"; ctx.font = "700 58px 'Rubik', sans-serif";
  y = wrap(ctx, m ? m.name : "لا موديلات بعد", W - 64, y, W - 128, 70);
  ctx.fillStyle = "#3E4F46";
  const fs = specs.length > 6 ? 30 : specs.length > 4 ? 34 : 38;
  ctx.font = `400 ${fs}px 'Rubik', sans-serif`;
  for (const line of specs) y = wrap(ctx, line, W - 64, y + 4, W - 128, fs + 12);
  ctx.fillStyle = "#68766D"; ctx.font = "30px Rubik, sans-serif"; ctx.textAlign = "center"; ctx.direction = "ltr";
  ctx.fillText(`KHAMILA — Crafted for Excellence   ${i + 1}/${total}`, W / 2, H - 36);
  try {
    return await new Promise<Blob | null>((r) => cv.toBlob(r, "image/jpeg", 0.9));
  } catch {
    return null; // canvas ملوّث أو خطأ توليد — يعاد بلا صورة
  }
}

export async function catalogFiles(store: Any, models: Any[], showPrice: boolean, currency: string): Promise<File[]> {
  const files: File[] = [];
  const mine = models.filter((m) => m.storeId === store.id); // عزل صارم: موديلاتها فقط
  const pages: (Any | null)[] = mine.length ? mine : [null];
  for (let i = 0; i < pages.length; i++) {
    const m = pages[i] ?? null;
    let blob = await renderPage(store, m, i, pages.length, showPrice, currency, true);
    if (!blob) blob = await renderPage(store, m, i, pages.length, showPrice, currency, false);
    if (blob) files.push(new File([blob], `khamila-${store.name}-${i + 1}.jpg`, { type: "image/jpeg" }));
  }
  return files;
}

function downloadFiles(files: File[]) {
  for (const f of files) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
}

export async function shareCatalog(store: Any, models: Any[], showPrice: boolean, currency: string): Promise<string> {
  let files: File[] = [];
  try {
    files = await catalogFiles(store, models, showPrice, currency);
    if (!files.length) return "تعذّر توليد الكتالوج — حاول مرة أخرى";
    const nav: Any = navigator;
    if (nav.canShare?.({ files })) {
      try {
        await nav.share({ files, title: `موديلات ${store.name} — خميلة`, text: `مرحباً ${store.name}، هذه موديلاتك عندنا في خميلة بصورها ومواصفاتها.` });
        return "تمت مشاركة الكتالوج";
      } catch (e: Any) {
        if (e?.name === "AbortError") return "أُلغيت المشاركة";
        /* مشاركة النظام فشلت: ننزّل الملفات بديلاً بدل التوقف بصمت */
      }
    }
    downloadFiles(files);
    return "تم تنزيل الكتالوج — أرسله واتساب كمرفق";
  } catch {
    if (files.length) {
      try { downloadFiles(files); return "تم تنزيل الكتالوج — أرسله واتساب كمرفق"; } catch { /* يسقط للرسالة */ }
    }
    return "تعذّر تجهيز الكتالوج — حاول مرة أخرى";
  }
}
