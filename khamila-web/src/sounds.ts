import introEmbroideryUrl from "./assets/intro-embroidery.m4a";

/* محرك أصوات خميلة الفاخر — توليف حي بـ WebAudio دون أي ملفات خارجية:
   صوت الافتتاحية الافتراضي هو ماكينة التطريز نفسها بنسخة أرقى وأفخم
   (غرز منتظمة ناعمة، همهمة محرك هادئة، حركة طارة، وخاتمة ذهبية خفيفة)،
   مع بدائل موسيقية وتنبيهات راقية يختارها المستخدم من الإعدادات. */

export interface SoundCfg {
  v: number; // نسخة الإعدادات: 2 = صوت ماكينة التطريز هو الافتراضي
  introEnabled: boolean;
  introStyle: string;
  introVolume: number; // 0..100
  notificationEnabled: boolean;
  notificationStyle: string;
  notificationVolume: number; // 0..100
  vibration: boolean;
}

export const SOUND_DEFAULTS: SoundCfg = {
  v: 2,
  introEnabled: true,
  introStyle: "embroidery",
  introVolume: 85,
  notificationEnabled: true,
  notificationStyle: "royal",
  notificationVolume: 85,
  vibration: true,
};

export const INTRO_STYLES: { id: string; name: string; desc: string }[] = [
  { id: "embroidery", name: "ماكينة التطريز الفاخرة", desc: "صوت ماكينة التطريز الأصلي بنسخة أرقى: غرز ناعمة منتظمة وهمهمة محرك هادئة وخاتمة ذهبية خفيفة — الافتراضي" },
  { id: "royal", name: "الملكي الفاخر", desc: "وتريات دافئة تصعد مع بيانو ذهبي وصدى قاعة" },
  { id: "oud", name: "عود شرقي فاخر", desc: "نقرات عود على مقام حجاز مع دفّ هادئ وخلفية وترية" },
  { id: "piano", name: "بيانو وقوس", desc: "بيانو منفرد رقيق فوق قوس كمان طويل — هادئ وراقٍ" },
  { id: "golden", name: "النغمة الذهبية", desc: "أجراس كريستالية قصيرة وناعمة — أخفّ وأقصر" },
];

export const NOTIFICATION_STYLES: { id: string; name: string; desc: string }[] = [
  { id: "royal", name: "رنين ملكي", desc: "ثلاث نغمات ذهبية بصدى فاخر — الافتراضي الجديد" },
  { id: "crystal", name: "كريستال", desc: "رنين زجاجي صافٍ قصير" },
  { id: "oud", name: "نقرة عود", desc: "نقرتا عود شرقيتان دافئتان" },
  { id: "bell", name: "جرس هادئ", desc: "جرس واحد ناعم طويل الرنين" },
  { id: "classic", name: "الكلاسيكي", desc: "نغمة التنبيه السابقة بثلاث نوتات واضحة" },
];

const LS_KEY = "khamila-sound-cfg";

export function normalizeSoundCfg(raw: any): SoundCfg {
  const r = raw && typeof raw === "object" ? raw : {};
  const vol = (v: any, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : d;
  };
  // إعدادات ما قبل النسخة 2 كانت موسيقى افتتاحية؛ تُرحَّل مرة واحدة إلى
  // صوت ماكينة التطريز الفاخر، وبعدها يبقى أي اختيار صريح من الإعدادات كما هو
  const legacy = !(Number(r.v) >= 2);
  return {
    v: 2,
    introEnabled: r.introEnabled !== false,
    introStyle: legacy ? SOUND_DEFAULTS.introStyle
      : INTRO_STYLES.some((s) => s.id === r.introStyle) ? r.introStyle : SOUND_DEFAULTS.introStyle,
    introVolume: vol(r.introVolume, SOUND_DEFAULTS.introVolume),
    notificationEnabled: r.notificationEnabled !== false,
    notificationStyle: NOTIFICATION_STYLES.some((s) => s.id === r.notificationStyle) ? r.notificationStyle : SOUND_DEFAULTS.notificationStyle,
    notificationVolume: vol(r.notificationVolume, SOUND_DEFAULTS.notificationVolume),
    vibration: r.vibration !== false,
  };
}

export function loadSoundCfg(): SoundCfg {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || "null");
    const cfg = normalizeSoundCfg(raw);
    // توافق مع مفتاح كتم المقدمة القديم
    if (!raw && localStorage.getItem("khamila-intro-sound") === "off") cfg.introEnabled = false;
    return cfg;
  } catch { return { ...SOUND_DEFAULTS }; }
}

export function storeSoundCfg(cfg: Partial<SoundCfg>): SoundCfg {
  const next = normalizeSoundCfg({ ...loadSoundCfg(), ...cfg });
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(next));
    localStorage.setItem("khamila-intro-sound", next.introEnabled ? "on" : "off");
  } catch { /* التخزين ممتلئ */ }
  return next;
}

/* ---------- بنية الصوت: قناة رئيسية + صدى قاعة مولّد ---------- */
let audioCtx: AudioContext | null = null;
let master: GainNode | null = null;
let reverbSend: GainNode | null = null;

function ctx(): AudioContext | null {
  try {
    const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      const c: AudioContext = new AC();
      audioCtx = c;
      master = c.createGain();
      master.gain.value = 0.9;
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 6;
      master.connect(comp).connect(c.destination);
      // صدى قاعة: نبضة ضجيج متناقصة مولّدة — إحساس صالة فاخرة دون ملف
      const conv = c.createConvolver();
      const len = Math.floor(c.sampleRate * 2.4);
      const buf = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
      conv.buffer = buf;
      reverbSend = c.createGain();
      reverbSend.gain.value = 0.5;
      const wet = c.createGain(); wet.gain.value = 0.55;
      reverbSend.connect(conv).connect(wet).connect(master);
    }
    return audioCtx;
  } catch { return null; }
}

export function unlockAudio() {
  const unlock = () => {
    const c = ctx();
    if (c && c.state === "suspended") c.resume().catch(() => { /* يبقى التنبيه البصري */ });
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

interface Voice { stop: () => void }
const liveVoices = new Set<Voice>();

function track(nodes: AudioScheduledSourceNode[], gains: GainNode[]): Voice {
  const v: Voice = {
    stop: () => {
      for (const g of gains) {
        try {
          const c = audioCtx; if (!c) continue;
          g.gain.cancelScheduledValues(c.currentTime);
          g.gain.setTargetAtTime(0.0001, c.currentTime, 0.05);
        } catch { /* ignore */ }
      }
      setTimeout(() => { for (const o of nodes) { try { o.stop(); } catch { /* ignore */ } } }, 220);
      liveVoices.delete(v);
    },
  };
  liveVoices.add(v);
  return v;
}

/* نغمة بيانو/جرس: أساسية + توافقيات تتلاشى بسرعات مختلفة */
function pianoNote(c: AudioContext, freq: number, at: number, dur: number, peak: number, bright = 1) {
  const out = c.createGain(); out.gain.value = 1;
  out.connect(master!); out.connect(reverbSend!);
  const oscs: OscillatorNode[] = []; const gains: GainNode[] = [];
  const parts: [number, number, number][] = [
    [1, 1, 1], [2, 0.42 * bright, 0.55], [3, 0.16 * bright, 0.32], [4.02, 0.06 * bright, 0.18],
  ];
  for (const [mult, amp, decay] of parts) {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = "sine"; o.frequency.value = freq * mult;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * amp), at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur * decay + 0.25);
    o.connect(g).connect(out);
    o.start(at); o.stop(at + dur + 0.4);
    oscs.push(o); gains.push(g);
  }
  return track(oscs, gains);
}

/* نقرة عود: موجة مثلثة بتوافقية ثانية وتلاشٍ سريع مع اهتزاز خفيف */
function oudNote(c: AudioContext, freq: number, at: number, peak: number) {
  const out = c.createGain(); out.connect(master!); out.connect(reverbSend!);
  const oscs: OscillatorNode[] = []; const gains: GainNode[] = [];
  for (const [mult, amp, type] of [[1, 1, "triangle"], [2, 0.35, "sine"], [3.01, 0.12, "sine"]] as [number, number, OscillatorType][]) {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq * mult * 1.004, at);
    o.frequency.exponentialRampToValueAtTime(freq * mult, at + 0.06);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * amp), at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 1.15);
    o.connect(g).connect(out);
    o.start(at); o.stop(at + 1.3);
    oscs.push(o); gains.push(g);
  }
  return track(oscs, gains);
}

/* وسادة وترية: مناشير مزدوجة منزاحة عبر مرشح منخفض — دفء سينمائي */
function stringPad(c: AudioContext, freqs: number[], at: number, dur: number, peak: number) {
  const filter = c.createBiquadFilter();
  filter.type = "lowpass"; filter.Q.value = 0.4;
  filter.frequency.setValueAtTime(420, at);
  filter.frequency.exponentialRampToValueAtTime(1500, at + dur * 0.55);
  filter.frequency.exponentialRampToValueAtTime(650, at + dur);
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(peak, at + Math.min(1.4, dur * 0.35));
  out.gain.setValueAtTime(peak, at + dur * 0.62);
  out.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  filter.connect(out); out.connect(master!); out.connect(reverbSend!);
  const oscs: OscillatorNode[] = [];
  for (const f of freqs) {
    for (const det of [-5, 4]) {
      const o = c.createOscillator();
      o.type = "sawtooth"; o.frequency.value = f; o.detune.value = det;
      const g = c.createGain(); g.gain.value = 1 / (freqs.length * 2);
      o.connect(g).connect(filter);
      o.start(at); o.stop(at + dur + 0.1);
      oscs.push(o);
    }
  }
  return track(oscs, [out]);
}

/* نبضة دفّ/طبل عميقة ناعمة */
function softDrum(c: AudioContext, at: number, peak: number, base = 82) {
  const o = c.createOscillator(); const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(base * 1.7, at);
  o.frequency.exponentialRampToValueAtTime(base, at + 0.16);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
  o.connect(g).connect(master!);
  o.start(at); o.stop(at + 0.65);
  return track([o], [g]);
}

const N = {
  D3: 146.83, F3: 174.61, A3: 220, C4: 261.63, D4: 293.66, Eb4: 311.13, F4: 349.23,
  Fs4: 369.99, G4: 392, A4: 440, Bb4: 466.16, C5: 523.25, Cs5: 554.37, D5: 587.33,
  E5: 659.25, F5: 698.46, Fs5: 739.99, A5: 880, D6: 1174.66, Fs6: 1479.98, A6: 1760,
};

/* ---------- ماكينة التطريز الفاخرة ----------
   صوت الماكينة الأصلي لكن مصقولاً كمشغل راقٍ هادئ: إقلاع ناعم، غرز
   منتظمة تتسارع ثم تهدأ، وقفات قصيرة تتحرك فيها الطارة، وغرزة أخيرة
   حاسمة يعقبها رنين ذهبي خفيف. لا موسيقى فوقه — الماكينة هي البطل. */
let noiseBuf: AudioBuffer | null = null;
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    const len = c.sampleRate * 2;
    noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      // ضجيج مُنعَّم قليلاً حتى لا تكون الغرزة حادة أو خشنة
      const white = Math.random() * 2 - 1;
      last = last * 0.35 + white * 0.65;
      d[i] = last * 1.4;
    }
  }
  return noiseBuf;
}

/* غرزة واحدة: وخزة إبرة في القماش + خبطة جسم خفيفة + لمحة معدنية رقيقة */
function stitch(c: AudioContext, at: number, peak: number, pan: number) {
  const out = c.createGain(); out.gain.value = 1;
  const wet = c.createGain(); wet.gain.value = 0.16;
  if (typeof c.createStereoPanner === "function") {
    const p = c.createStereoPanner(); p.pan.value = pan;
    out.connect(p); p.connect(master!); p.connect(wet);
  } else {
    out.connect(master!); out.connect(wet);
  }
  wet.connect(reverbSend!);
  const nodes: AudioScheduledSourceNode[] = []; const gains: GainNode[] = [];

  const needle = c.createBufferSource(); needle.buffer = noiseBuffer(c);
  needle.playbackRate.value = 0.92 + Math.random() * 0.16;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass"; bp.frequency.value = 2050 + Math.random() * 550; bp.Q.value = 1.05;
  const ng = c.createGain();
  ng.gain.setValueAtTime(0.0001, at);
  ng.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.004);
  ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.058);
  needle.connect(bp).connect(ng).connect(out);
  needle.start(at, Math.random() * 1.5); needle.stop(at + 0.09);
  nodes.push(needle); gains.push(ng);

  const thump = c.createOscillator(); const tg = c.createGain();
  thump.type = "sine";
  thump.frequency.setValueAtTime(178, at);
  thump.frequency.exponentialRampToValueAtTime(94, at + 0.07);
  tg.gain.setValueAtTime(0.0001, at);
  tg.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.52), at + 0.005);
  tg.gain.exponentialRampToValueAtTime(0.0001, at + 0.095);
  thump.connect(tg).connect(out);
  thump.start(at); thump.stop(at + 0.12);
  nodes.push(thump); gains.push(tg);

  const tick = c.createOscillator(); const kg = c.createGain();
  tick.type = "sine"; tick.frequency.value = 3300 + Math.random() * 350;
  kg.gain.setValueAtTime(0.0001, at);
  kg.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.15), at + 0.003);
  kg.gain.exponentialRampToValueAtTime(0.0001, at + 0.036);
  tick.connect(kg).connect(out);
  tick.start(at); tick.stop(at + 0.05);
  nodes.push(tick); gains.push(kg);

  return track(nodes, gains);
}

/* انزلاق طارة التطريز عند تغيير الاتجاه: همهمة سيرفو ناعمة وحفيف قماش */
function hoopGlide(c: AudioContext, at: number, peak: number, up: boolean) {
  const servo = c.createOscillator(); const sg = c.createGain();
  servo.type = "sine";
  servo.frequency.setValueAtTime(up ? 255 : 455, at);
  servo.frequency.exponentialRampToValueAtTime(up ? 460 : 268, at + 0.2);
  sg.gain.setValueAtTime(0.0001, at);
  sg.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + 0.06);
  sg.gain.exponentialRampToValueAtTime(0.0001, at + 0.26);
  servo.connect(sg).connect(master!);
  servo.start(at); servo.stop(at + 0.3);

  const swish = c.createBufferSource(); swish.buffer = noiseBuffer(c); swish.loop = true;
  const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 0.6;
  lp.frequency.setValueAtTime(up ? 520 : 1450, at);
  lp.frequency.exponentialRampToValueAtTime(up ? 1450 : 520, at + 0.22);
  const wg = c.createGain();
  wg.gain.setValueAtTime(0.0001, at);
  wg.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.75), at + 0.07);
  wg.gain.exponentialRampToValueAtTime(0.0001, at + 0.27);
  swish.connect(lp).connect(wg).connect(master!);
  swish.start(at, Math.random()); swish.stop(at + 0.3);
  return track([servo, swish], [sg, wg]);
}

/* همهمة المحرك: عميقة وهادئة، ترتفع مع سرعة الغرز وتهدأ مع توقفها */
function motorHum(c: AudioContext, t: number, vol: number) {
  const filter = c.createBiquadFilter();
  filter.type = "lowpass"; filter.frequency.value = 390; filter.Q.value = 0.5;
  const out = c.createGain();
  out.gain.setValueAtTime(0.0001, t + 0.08);
  out.gain.exponentialRampToValueAtTime(Math.max(0.0001, 0.046 * vol), t + 0.95);
  out.gain.setValueAtTime(Math.max(0.0001, 0.046 * vol), t + 4.3);
  out.gain.exponentialRampToValueAtTime(0.0001, t + 5.32);
  filter.connect(out); out.connect(master!);
  const wet = c.createGain(); wet.gain.value = 0.18;
  out.connect(wet); wet.connect(reverbSend!);
  const nodes: AudioScheduledSourceNode[] = [];
  const partials: [number, number, number, number, OscillatorType][] = [
    [74, 104, 108, 1, "sine"], [148, 208, 216, 0.34, "triangle"], [222, 312, 324, 0.07, "sine"],
  ];
  for (const [f0, f1, f2, amp, type] of partials) {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t + 0.08);
    o.frequency.exponentialRampToValueAtTime(f1, t + 0.95);
    o.frequency.setValueAtTime(f2, t + 4.3);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + 5.28);
    g.gain.value = amp;
    o.connect(g).connect(filter);
    o.start(t + 0.08); o.stop(t + 5.45);
    nodes.push(o);
  }
  // اهتزاز سرعة خفيف جداً حتى تبدو الهمهمة حية لا إلكترونية جامدة
  const lfo = c.createOscillator(); const lfoGain = c.createGain();
  lfo.type = "sine"; lfo.frequency.value = 8.6; lfoGain.gain.value = 1.6;
  lfo.connect(lfoGain);
  for (const n of nodes) lfoGain.connect((n as OscillatorNode).frequency);
  lfo.start(t + 0.08); lfo.stop(t + 5.45);
  nodes.push(lfo);
  return track(nodes, [out]);
}

/* حفيف الخيط والبكرة: طبقة هوائية رقيقة تتبع سرعة العمل */
function threadWhir(c: AudioContext, t: number, vol: number) {
  const nodes: AudioScheduledSourceNode[] = []; const gains: GainNode[] = [];
  for (const [freq, q, peak] of [[1150, 0.6, 0.013], [3550, 0.8, 0.0045]] as [number, number, number][]) {
    const src = c.createBufferSource(); src.buffer = noiseBuffer(c); src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = freq; bp.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + 0.2);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * vol), t + 1.05);
    g.gain.setValueAtTime(Math.max(0.0001, peak * vol), t + 4.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 5.2);
    src.connect(bp).connect(g).connect(master!);
    src.start(t + 0.2, Math.random()); src.stop(t + 5.35);
    nodes.push(src); gains.push(g);
  }
  return track(nodes, gains);
}

function embroideryIntro(c: AudioContext, t: number, vol: number): Voice[] {
  const v: Voice[] = [];
  // تشغيل هادئ وتموضع الطارة
  v.push(stitch(c, t + 0.06, 0.09 * vol, 0));
  v.push(softDrum(c, t + 0.06, 0.09 * vol, 64));
  v.push(hoopGlide(c, t + 0.16, 0.032 * vol, true));
  v.push(motorHum(c, t, vol));
  v.push(threadWhir(c, t, vol));

  // وقفتان قصيرتان لتغيير اتجاه التطريز كما تفعل الماكينة الحقيقية
  const pauses: [number, number][] = [[1.95, 2.15], [3.28, 3.46]];
  v.push(hoopGlide(c, t + 1.97, 0.04 * vol, false));
  v.push(hoopGlide(c, t + 3.3, 0.04 * vol, true));

  const rateAt = (x: number) => {
    if (x < 1.0) return 6 + ((x - 0.38) / 0.62) * 3.6; // إقلاع: 6 ← 9.6 غرزة/ث
    if (x < 4.35) return 10.2 + Math.sin((x - 1) * 2.1) * 0.7; // عمل منتظم حي
    return Math.max(3.2, 10 - ((x - 4.35) / 0.85) * 6.8); // تهدئة قبل التوقف
  };
  let x = 0.38; let i = 0;
  while (x < 5.22) {
    const pause = pauses.find(([a, b]) => x >= a && x < b);
    if (pause) { x = pause[1]; continue; }
    const accent = i % 4 === 0 ? 1.16 : i % 4 === 2 ? 0.92 : 1;
    const fadeIn = Math.min(1, 0.55 + ((x - 0.38) / 0.7) * 0.45);
    const fadeOut = x > 4.35 ? Math.max(0.55, 1 - (x - 4.35) * 0.35) : 1;
    const peak = 0.165 * vol * accent * fadeIn * fadeOut * (0.94 + Math.random() * 0.12);
    v.push(stitch(c, t + x, peak, Math.sin(i * 0.55) * 0.1));
    x += 1 / rateAt(x);
    i++;
  }
  // الغرزة الأخيرة الحاسمة، ثم قصّ الخيط ورنين ذهبي خفيف يوقّع خميلة
  v.push(stitch(c, t + 5.3, 0.145 * vol, 0));
  v.push(softDrum(c, t + 5.3, 0.075 * vol, 72));
  v.push(stitch(c, t + 5.47, 0.05 * vol, 0.05));
  v.push(pianoNote(c, N.D6, t + 5.56, 1.5, 0.105 * vol, 1.15));
  v.push(pianoNote(c, N.Fs6, t + 5.8, 1.25, 0.055 * vol, 1.15));
  return v;
}

/* ---------- صوت المقدمة (~6 ثوانٍ تواكب فيديو الافتتاح) ----------
   صوت ماكينة التطريز ملف واحد مُتقن مسبقاً (intro-embroidery.m4a) يُشغَّل
   بمصدر واحد فقط — بلا عشرات العقد الحية التي كانت تقطّع على الجوال —
   ومنحنى غرزه وهمهمته مضبوط على حركة إبرة الفيديو المقاسة إطاراً بإطار:
   إقلاع 0.2ث، ذروة 1–2.8ث، هدوء 2.9–3.5ث، صعود 3.6–4.1ث، غرزة أخيرة
   5.15ث ثم رنين ذهبي فوق الشعار الثابت. يُبدأ بإزاحة تساوي زمن الفيديو
   الحالي فيبقى متزامناً من أول إطار لآخره حتى لو تأخر فكّ الترميز. */
let introVoices: Voice[] = [];
let introBuffer: AudioBuffer | null = null;
let introBufferLoading: Promise<AudioBuffer | null> | null = null;
let introSource: AudioBufferSourceNode | null = null;
let introGain: GainNode | null = null;
let introToken = 0;

export function preloadIntroSound() {
  const c = ctx();
  if (!c || introBuffer || introBufferLoading) return;
  introBufferLoading = fetch(introEmbroideryUrl)
    .then((r) => r.arrayBuffer())
    .then((b) => c.decodeAudioData(b))
    .then((buf) => { introBuffer = buf; return buf; })
    .catch(() => null);
}

export function stopIntroSound() {
  introToken++;
  for (const v of introVoices) v.stop();
  introVoices = [];
  if (introSource && introGain && audioCtx) {
    const src = introSource, g = introGain;
    try {
      g.gain.cancelScheduledValues(audioCtx.currentTime);
      g.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.04);
      setTimeout(() => { try { src.stop(); } catch { /* انتهى */ } }, 180);
    } catch { /* ignore */ }
  }
  introSource = null; introGain = null;
}

function playEmbroideryFile(c: AudioContext, vol: number, offsetSec: number): boolean {
  const token = ++introToken;
  const start = (buf: AudioBuffer) => {
    if (token !== introToken || c.state !== "running") return;
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = Math.min(1, vol * 1.18);
    // مسار نظيف خاص بالافتتاحية: محدّد لطيف فقط، بلا ضاغط القناة الرئيسية
    // الذي كان يخنق صوت الماكينة — وضوح فخم بلا تقطيع أو حدة
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -3; limiter.knee.value = 12; limiter.ratio.value = 12;
    limiter.attack.value = 0.003; limiter.release.value = 0.18;
    src.connect(g).connect(limiter).connect(c.destination);
    introSource = src; introGain = g;
    src.onended = () => { if (introSource === src) { introSource = null; introGain = null; } };
    src.start(0, Math.max(0, Math.min(offsetSec, buf.duration - 0.05)));
  };
  if (introBuffer) { start(introBuffer); return true; }
  preloadIntroSound();
  if (introBufferLoading) {
    // عند جاهزية الملف نبدأ من إزاحة زمن الفيديو لحظتها — تزامن محفوظ
    const startedAt = performance.now();
    introBufferLoading.then((buf) => {
      if (buf) { offsetSec += (performance.now() - startedAt) / 1000; start(buf); }
      else if (token === introToken) {
        introVoices = embroideryIntro(c, c.currentTime + 0.03, vol);
      }
    });
    return true;
  }
  return false;
}

export function playIntroSound(cfgIn?: Partial<SoundCfg>, offsetSec = 0): boolean {
  const cfg = normalizeSoundCfg({ ...loadSoundCfg(), ...(cfgIn || {}) });
  if (!cfg.introEnabled) return false;
  const c = ctx();
  if (!c) return false;
  if (c.state !== "running") {
    // التشغيل التلقائي ممنوع قبل أول لمسة — المستدعي يعيد المحاولة عندها
    c.resume().catch(() => { /* بانتظار لمسة */ });
    return false;
  }
  stopIntroSound();
  const t = c.currentTime + 0.05;
  const vol = (cfg.introVolume / 100) * 0.9;
  const v: Voice[] = [];
  try {
    if (cfg.introStyle === "embroidery") {
      if (playEmbroideryFile(c, vol, offsetSec)) { introVoices = []; return true; }
      v.push(...embroideryIntro(c, t, vol));
    } else if (cfg.introStyle === "oud") {
      // حجاز على ري: ري — مي بيمول — فا# — صول — لا — سي بيمول — دو#
      v.push(stringPad(c, [N.D3, N.A3, N.Fs4], t, 5.9, 0.16 * vol));
      const line: [number, number, number][] = [
        [N.D4, 0.15, 0.30], [N.Fs4, 0.85, 0.26], [N.G4, 1.45, 0.26], [N.A4, 2.05, 0.30],
        [N.Bb4, 2.75, 0.24], [N.A4, 3.30, 0.28], [N.Fs4, 3.95, 0.26], [N.D5, 4.55, 0.34],
      ];
      for (const [f, d, p] of line) v.push(oudNote(c, f, t + d, p * vol));
      v.push(oudNote(c, N.D4, t + 4.58, 0.16 * vol));
      for (const d of [0.15, 1.45, 2.75, 4.05]) v.push(softDrum(c, t + d, 0.20 * vol, 73.4));
      v.push(pianoNote(c, N.A5, t + 5.05, 1.1, 0.10 * vol, 0.7));
    } else if (cfg.introStyle === "piano") {
      v.push(stringPad(c, [N.D3, N.Fs4, N.A4], t + 0.4, 5.5, 0.13 * vol));
      const arp: [number, number][] = [
        [N.D4, 0.1], [N.Fs4, 0.75], [N.A4, 1.4], [N.D5, 2.05], [N.Cs5, 2.9],
        [N.A4, 3.55], [N.Fs4, 4.15], [N.D5, 4.75],
      ];
      for (const [f, d] of arp) v.push(pianoNote(c, f, t + d, 2.2, 0.26 * vol, 0.8));
      v.push(pianoNote(c, N.D3, t + 0.1, 3.2, 0.20 * vol, 0.5));
      v.push(pianoNote(c, N.A3, t + 2.9, 2.6, 0.16 * vol, 0.5));
    } else if (cfg.introStyle === "golden") {
      const bells: [number, number, number][] = [
        [N.A5, 0.1, 0.20], [N.D6, 0.65, 0.22], [N.Fs6, 1.25, 0.18], [N.A6, 1.9, 0.16],
        [N.D6, 2.7, 0.20], [N.A5, 3.5, 0.18],
      ];
      for (const [f, d, p] of bells) v.push(pianoNote(c, f, t + d, 2.4, p * vol, 1.25));
      v.push(stringPad(c, [N.D4, N.A4], t + 0.2, 4.6, 0.07 * vol));
    } else {
      // الملكي: صعود وتري ري ماجور مع بيانو ونبضات عميقة وخاتمة متلألئة
      v.push(stringPad(c, [N.D3, N.A3, N.Fs4], t, 3.4, 0.20 * vol));
      v.push(stringPad(c, [N.G4 / 2, N.D4, N.Bb4], t + 2.2, 3.7, 0.17 * vol));
      v.push(stringPad(c, [N.D3, N.A3, N.D5], t + 4.0, 2.0, 0.15 * vol));
      const melody: [number, number, number][] = [
        [N.D5, 0.55, 0.24], [N.Fs5, 1.25, 0.24], [N.A5, 1.95, 0.27],
        [N.Fs5, 2.85, 0.22], [N.E5, 3.45, 0.22], [N.D5, 4.15, 0.30],
      ];
      for (const [f, d, p] of melody) v.push(pianoNote(c, f, t + d, 2.0, p * vol));
      v.push(pianoNote(c, N.D4, t + 0.1, 2.6, 0.18 * vol, 0.6));
      v.push(pianoNote(c, N.A3, t + 2.2, 2.4, 0.15 * vol, 0.6));
      for (const d of [0.1, 1.95, 4.15]) v.push(softDrum(c, t + d, 0.22 * vol));
      v.push(pianoNote(c, N.D6, t + 4.9, 1.4, 0.12 * vol, 1.2));
      v.push(pianoNote(c, N.Fs6, t + 5.25, 1.2, 0.09 * vol, 1.2));
    }
  } catch { return false; }
  introVoices = v;
  setTimeout(() => { if (introVoices === v) introVoices = []; }, 7000);
  return true;
}

/* ---------- أصوات الإشعارات ---------- */
export function playNotificationSound(cfgIn?: Partial<SoundCfg>): boolean {
  const cfg = normalizeSoundCfg({ ...loadSoundCfg(), ...(cfgIn || {}) });
  if (!cfg.notificationEnabled) return false;
  const c = ctx();
  if (!c) return false;
  try {
    if (c.state === "suspended") c.resume().catch(() => { /* ممنوع حتى تفاعل */ });
    const t = c.currentTime + 0.03;
    const vol = (cfg.notificationVolume / 100);
    switch (cfg.notificationStyle) {
      case "crystal":
        pianoNote(c, N.D6, t, 1.5, 0.30 * vol, 1.35);
        pianoNote(c, N.A6, t + 0.14, 1.5, 0.24 * vol, 1.35);
        break;
      case "oud":
        oudNote(c, N.A4, t, 0.38 * vol);
        oudNote(c, N.D5, t + 0.22, 0.42 * vol);
        softDrum(c, t, 0.10 * vol, 73.4);
        break;
      case "bell":
        pianoNote(c, N.A5, t, 2.6, 0.34 * vol, 0.75);
        pianoNote(c, N.E5, t + 0.02, 2.2, 0.12 * vol, 0.6);
        break;
      case "classic": {
        const notes: [number, number][] = [[880, 0], [1174.66, 0.16], [1567.98, 0.32]];
        for (const [freq, delay] of notes) pianoNote(c, freq, t + delay, 0.5, 0.32 * vol, 0.35);
        break;
      }
      default: // royal
        pianoNote(c, N.D5, t, 1.6, 0.28 * vol);
        pianoNote(c, N.Fs5, t + 0.17, 1.6, 0.30 * vol);
        pianoNote(c, N.A5, t + 0.34, 1.9, 0.34 * vol);
        pianoNote(c, N.D6, t + 0.52, 1.7, 0.16 * vol, 1.15);
        softDrum(c, t, 0.10 * vol);
    }
    if (cfg.vibration) { try { navigator.vibrate?.([90, 50, 90]); } catch { /* لا اهتزاز */ } }
    return true;
  } catch { return false; }
}
