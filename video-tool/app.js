// Script to Video — v3
// Script -> scenes, in-browser voice-over (Web Worker), animated canvas preview,
// voice played through an <audio> element, and video export (canvas + voice) to MP4/WebM.

const $ = (id) => document.getElementById(id);

const SAMPLE = `# Why the sky is blue
Sunlight looks white, but it is really made of every color mixed together.

# Scattering
When sunlight hits the atmosphere, tiny air molecules scatter the short blue wavelengths far more than red ones.

[visual: quote]
So wherever you look in the sky, scattered blue light is reaching your eyes.`;

const THEMES = {
  ocean:  { bg: ["#0ea5e9", "#1e3a8a"], fg: "#ffffff", accent: "#fde047" },
  sunset: { bg: ["#f97316", "#7c2d12"], fg: "#fff7ed", accent: "#fde68a" },
  dark:   { bg: ["#1e293b", "#020617"], fg: "#e2e8f0", accent: "#38bdf8" },
};

const VISUALS = ["title", "bullets", "quote"];
const STATE_KEY = "s2v:state:v3";
const LOAD_TIMEOUT = 10 * 60 * 1000;    // model download + init
const GENERATE_TIMEOUT = 3 * 60 * 1000; // per scene

let scenes = [];      // { title, text, visual, audio?: Float32Array, sr?, duration?, sig? }
let generating = false;
let exporting = false;
let wakeLock = null;
let skipSave = false;

// A scene's audio is "fresh" only if it was made from the current text + voice.
const sigOf = (s, voice = $("voice").value) =>
  voice + "\u0000" + [s.title, s.text].filter(Boolean).join(". ");
const isFresh = (s) => !!s.audio && s.sig === sigOf(s);

// ---------- Saved state (localStorage for text, IndexedDB for audio) ----------
function saveState() {
  if (skipSave) return;
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({
      script: $("script").value,
      theme: $("theme").value,
      voice: $("voice").value,
      quality: $("quality").value,
      scenes: scenes.map(({ title, text, visual }) => ({ title, text, visual })),
    }));
  } catch (e) { /* private mode or quota: ignore */ }
}
let saveTimer = null;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 400); }

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("s2v", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("audio");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key, value) {
  try {
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction("audio", "readwrite");
      tx.objectStore("audio").put(value, key);
      tx.oncomplete = res;
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
    db.close();
  } catch (e) { console.warn("Could not cache audio", e); }
}
async function idbGet(key) {
  try {
    const db = await openDB();
    const v = await new Promise((res, rej) => {
      const r = db.transaction("audio").objectStore("audio").get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    db.close();
    return v;
  } catch (e) { return undefined; }
}
async function idbPrune(keep) {
  try {
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction("audio", "readwrite");
      const store = tx.objectStore("audio");
      const r = store.getAllKeys();
      r.onsuccess = () => { for (const k of r.result) if (!keep.has(k)) store.delete(k); };
      tx.oncomplete = res;
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
    db.close();
  } catch (e) { /* ignore */ }
}

// Re-attach cached audio to any scene whose text + voice we've already generated.
async function attachCached() {
  const keep = new Set();
  for (const s of scenes) {
    const sig = sigOf(s);
    keep.add(sig);
    if (isFresh(s)) continue;
    const rec = await idbGet(sig);
    if (rec && rec.audio) {
      s.audio = rec.audio; s.sr = rec.sr; s.duration = rec.audio.length / rec.sr; s.sig = sig;
    }
  }
  return keep;
}

function showStages() {
  const ready = scenes.length > 0 && scenes.every(isFresh);
  $("previewSection").hidden = !ready;
  $("exportSection").hidden = !ready;
  return ready;
}

async function restore() {
  let st = null;
  try { st = JSON.parse(localStorage.getItem(STATE_KEY) || "null"); } catch (e) {}
  if (!st) return;
  $("script").value = st.script || "";
  if (THEMES[st.theme]) $("theme").value = st.theme;
  if ([...$("voice").options].some((o) => o.value === st.voice)) $("voice").value = st.voice;
  if (st.quality === "1080" || st.quality === "720") { $("quality").value = st.quality; applyQuality(); }
  if (!Array.isArray(st.scenes) || !st.scenes.length) return;

  scenes = st.scenes.map((s) => ({
    title: String(s.title || ""),
    text: String(s.text || ""),
    visual: VISUALS.includes(s.visual) ? s.visual : "title",
  }));
  $("scenesSection").hidden = false;
  const keep = await attachCached();
  idbPrune(keep);
  renderSceneList();
  const all = showStages();
  $("status").textContent = all
    ? "Restored your last session."
    : "Restored your last session. Tap Generate to finish the voice-over (finished scenes are kept).";
  if (all) redraw();
}

// ---------- Script -> scenes ----------
function parseScript(raw) {
  const blocks = raw.trim().split(/\n\s*\n/).filter(Boolean);
  const out = [];
  for (const block of blocks) {
    let title = "", visual = "title";
    const body = [];
    for (const line of block.split("\n")) {
      const t = line.trim();
      const tag = t.match(/^\[visual:\s*(\w+)\s*\]$/i);
      if (tag) visual = tag[1].toLowerCase();
      else if (t.startsWith("#")) title = t.replace(/^#+\s*/, "");
      else if (t) body.push(t);
    }
    if (!VISUALS.includes(visual)) visual = "title";
    const text = body.join(" ");
    if (!text && !title) continue;
    // Long paragraphs: split into ~2-sentence scenes
    const sentences = text.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) || [text];
    if (sentences.length > 3) {
      for (let i = 0; i < sentences.length; i += 2) {
        out.push({ title: i === 0 ? title : "", text: sentences.slice(i, i + 2).join(" ").trim(), visual });
      }
    } else {
      out.push({ title, text, visual });
    }
  }
  return out;
}

function renderSceneList() {
  const wrap = $("scenes");
  wrap.innerHTML = "";
  scenes.forEach((s) => {
    const el = document.createElement("div");
    el.className = "scene";
    el.innerHTML = `
      <div class="meta">
        <input placeholder="Scene title (optional)">
        <select>${VISUALS.map((v) => `<option>${v}</option>`).join("")}</select>
      </div>
      <textarea></textarea>
      <div class="dur"></div>`;
    const input = el.querySelector("input");
    const sel = el.querySelector("select");
    const ta = el.querySelector("textarea");
    const dur = el.querySelector(".dur");
    input.value = s.title;
    sel.value = s.visual;
    ta.value = s.text;
    const refresh = () => {
      dur.textContent = isFresh(s) ? `Voice length: ${s.duration.toFixed(1)}s` : "Voice not generated yet";
    };
    input.oninput = (e) => { s.title = e.target.value; refresh(); saveSoon(); };
    sel.onchange = (e) => { s.visual = e.target.value; saveSoon(); redraw(); };
    ta.oninput = (e) => { s.text = e.target.value; refresh(); saveSoon(); };
    refresh();
    wrap.appendChild(el);
  });
}

// ---------- Voice engine (Web Worker) ----------
let worker = null;
let modelReady = false;
let nextId = 1;
const pending = new Map();

function failAll(err) {
  for (const h of pending.values()) h.reject(err);
  pending.clear();
}
function resetWorker() {
  try { if (worker) worker.terminate(); } catch (e) {}
  worker = null;
  modelReady = false;
}
function getWorker() {
  if (worker) return worker;
  worker = new Worker("tts-worker.js?v=2", { type: "module" });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === "progress") return onModelProgress(m.p);
    const h = pending.get(m.id);
    if (!h) return;
    pending.delete(m.id);
    if (m.type === "error") h.reject(new Error(m.message));
    else h.resolve(m);
  };
  worker.onerror = (e) => {
    failAll(new Error("Voice engine failed: " + (e.message || "could not start (check your connection)")));
    resetWorker();
  };
  return worker;
}
function call(msg, timeoutMs) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      resetWorker(); // kill the stuck worker so a retry starts clean
      reject(new Error(`Timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (err) => { clearTimeout(timer); reject(err); },
    });
    try { getWorker().postMessage({ ...msg, id }); }
    catch (err) { pending.delete(id); clearTimeout(timer); reject(err); }
  });
}
function onModelProgress(p) {
  if (p.status === "progress" && p.total > 1e6) {
    $("bar").value = p.loaded / p.total;
    $("status").textContent = `Downloading voice model (first time only)... ${Math.round((p.loaded / p.total) * 100)}%`;
  }
}
async function ensureModel() {
  if (modelReady) return;
  $("status").textContent = "Loading voice model (first time downloads ~80 MB)...";
  $("bar").hidden = false;
  $("bar").value = 0;
  await call({ type: "load" }, LOAD_TIMEOUT);
  modelReady = true;
}

// Keep the phone screen on while generating / exporting (a locked screen suspends the page).
async function keepAwake() {
  try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request("screen"); } catch (e) {}
}
function releaseAwake() {
  try { if (wakeLock) wakeLock.release(); } catch (e) {}
  wakeLock = null;
}

async function generateVoice() {
  if (generating || exporting) return;
  generating = true;
  stop();
  $("generate").disabled = true;
  let ticker = null;
  try {
    await keepAwake();
    await ensureModel();
    const voice = $("voice").value;
    $("bar").hidden = false;
    $("bar").value = 0;
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      $("bar").value = i / scenes.length;
      const sig = sigOf(s, voice);
      if (s.audio && s.sig === sig) continue; // already done (or restored)

      const label = `Generating voice ${i + 1} of ${scenes.length}`;
      const t0 = Date.now();
      $("status").textContent = label + "...";
      ticker = setInterval(() => {
        const secs = Math.round((Date.now() - t0) / 1000);
        $("status").textContent = `${label}... ${secs}s` +
          (secs > 20 ? " (phones can be slow: keep this tab open and the screen on)" : "");
      }, 1000);

      const narration = [s.title, s.text].filter(Boolean).join(". ");
      const r = await call({ type: "generate", text: narration, voice }, GENERATE_TIMEOUT);
      clearInterval(ticker); ticker = null;

      s.audio = r.audio;
      s.sr = r.sr;
      s.duration = r.audio.length / r.sr;
      s.sig = sig;
      await idbPut(sig, { audio: s.audio, sr: s.sr }); // survives a reload mid-way
    }
    $("bar").value = 1;
    // Sanity check: a silent result means the voice engine produced nothing usable.
    const peak = Math.max(...scenes.map((s) => peakOf(s.audio)));
    $("status").textContent = peak < 0.01
      ? "Warning: the generated voice is silent. Try another voice, or reload and generate again."
      : "Voice-over ready. Press Play to preview, then export the video below.";
    renderSceneList();
    showStages();
    viewT = null;
    redraw();
    saveState();
  } catch (e) {
    console.error(e);
    $("status").textContent = "Error: " + e.message + ". Progress so far is saved. Tap Generate to try again.";
    renderSceneList();
  } finally {
    if (ticker) clearInterval(ticker);
    releaseAwake();
    generating = false;
    $("generate").disabled = false;
  }
}

function peakOf(a) {
  let m = 0;
  for (let i = 0; i < a.length; i += 7) { const v = Math.abs(a[i]); if (v > m) m = v; }
  return m;
}

// ---------- Timeline: all scenes + voice laid out on one clock ----------
const LEAD = 0.45, TAIL = 0.6;
let tlCache = null;

function resample(a, from, to) {
  if (from === to) return a;
  const n = Math.round((a.length * to) / from), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * from) / to, i0 = Math.floor(x), f = x - i0;
    out[i] = a[i0] * (1 - f) + (a[Math.min(a.length - 1, i0 + 1)] * f);
  }
  return out;
}

function getTimeline() {
  if (!scenes.length || !scenes.every(isFresh)) return null;
  const c = tlCache;
  if (c && c.segs.length === scenes.length &&
      c.segs.every((sg, i) => sg.scene === scenes[i] && c.audios[i] === scenes[i].audio && c.sigs[i] === scenes[i].sig)) {
    return c;
  }
  if (c && c.wavUrl) URL.revokeObjectURL(c.wavUrl);
  const sr = scenes[0].sr;
  const segs = [];
  let cur = 0;
  for (const s of scenes) {
    const dur = s.audio.length / s.sr;
    const sg = { scene: s, start: cur, lead: LEAD, dur, end: cur + LEAD + dur + TAIL };
    segs.push(sg);
    cur = sg.end;
  }
  const pcm = new Float32Array(Math.ceil(cur * sr));
  segs.forEach((sg) => {
    const a = resample(sg.scene.audio, sg.scene.sr, sr);
    const off = Math.round((sg.start + sg.lead) * sr);
    pcm.set(a.subarray(0, Math.max(0, Math.min(a.length, pcm.length - off))), off);
  });
  tlCache = {
    segs, sr, pcm, total: cur, wavUrl: null,
    audios: scenes.map((s) => s.audio), sigs: scenes.map((s) => s.sig),
  };
  return tlCache;
}

function encodeWav(f32, sr) {
  const n = f32.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, n * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++, o += 2) {
    const x = Math.max(-1, Math.min(1, f32[i]));
    v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}
function wavUrlOf(tl) {
  if (!tl.wavUrl) tl.wavUrl = URL.createObjectURL(encodeWav(tl.pcm, tl.sr));
  return tl.wavUrl;
}

function ampAt(tl, T) {
  const c = Math.floor(T * tl.sr), lo = Math.max(0, c - 600), hi = Math.min(tl.pcm.length, c + 600);
  let sum = 0, n = 0;
  for (let i = lo; i < hi; i += 4) { sum += tl.pcm[i] * tl.pcm[i]; n++; }
  return n ? Math.min(1, Math.sqrt(sum / n) * 6) : 0;
}

// ---------- Animated renderer (drawn in a 1280x720 logical space) ----------
const LW = 1280, LH = 720;
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const canvas = $("stage");
const ctx = canvas.getContext("2d");
let K = 1; // canvas pixels per logical unit

function applyQuality() {
  K = $("quality").value === "1080" ? 1.5 : 1;
  canvas.width = Math.round(LW * K);
  canvas.height = Math.round(LH * K);
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInOut = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const easeOutBack = (x) => { x = clamp01(x); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const fract = (x) => x - Math.floor(x);
const rnd = (i) => fract(Math.sin(i * 12.9898 + 4.1414) * 43758.5453);

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function rrect(x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
}

const BLOBS = [[0.18, 0.30, 460, "accent"], [0.82, 0.72, 520, "fg"], [0.55, 0.12, 340, "accent"]];
const PARTS = Array.from({ length: 34 }, (_, i) => ({
  x: rnd(i + 1), y: rnd(i + 50), s: 2 + rnd(i + 90) * 5, v: 8 + rnd(i + 130) * 24, ph: rnd(i + 170) * 6.28, a: 0.12 + rnd(i + 210) * 0.28,
}));

function drawBackground(T, th) {
  const g = ctx.createLinearGradient(0, 0, LW, LH);
  g.addColorStop(0, th.bg[0]); g.addColorStop(1, th.bg[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, LW, LH);

  BLOBS.forEach(([bx, by, r, col], i) => {
    const x = LW * (bx + 0.07 * Math.sin(T * 0.35 + i * 2.1));
    const y = LH * (by + 0.09 * Math.cos(T * 0.28 + i * 1.7));
    const c = col === "accent" ? th.accent : th.fg;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, rgba(c, col === "accent" ? 0.2 : 0.12)); rg.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = rg; ctx.fillRect(0, 0, LW, LH);
  });

  // slow-rotating shapes
  ctx.save();
  ctx.strokeStyle = rgba(th.fg, 0.17); ctx.lineWidth = 3;
  ctx.setLineDash([16, 14]);
  ctx.translate(LW * 0.89, LH * 0.2); ctx.rotate(T * 0.25);
  ctx.beginPath(); ctx.arc(0, 0, 105, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = rgba(th.fg, 0.15); ctx.lineWidth = 3;
  ctx.translate(LW * 0.07, LH * 0.8); ctx.rotate(-T * 0.3);
  ctx.strokeRect(-42, -42, 84, 84);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = rgba(th.accent, 0.22); ctx.lineWidth = 3;
  ctx.translate(LW * 0.92, LH * 0.76); ctx.rotate(T * 0.35);
  ctx.beginPath(); ctx.moveTo(0, -46); ctx.lineTo(40, 28); ctx.lineTo(-40, 28); ctx.closePath(); ctx.stroke();
  ctx.restore();

  // floating particles
  PARTS.forEach((p, i) => {
    const y = ((p.y - (T * p.v) / LH) % 1 + 1) % 1 * LH;
    const x = p.x * LW + Math.sin(T * 0.6 + p.ph) * 22;
    ctx.fillStyle = rgba(i % 3 ? th.fg : th.accent, p.a * (0.6 + 0.4 * Math.sin(T + p.ph)));
    ctx.beginPath(); ctx.arc(x, y, p.s, 0, Math.PI * 2); ctx.fill();
  });

  // vignette
  const vg = ctx.createRadialGradient(LW / 2, LH / 2, LH * 0.45, LW / 2, LH / 2, LW * 0.72);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.38)");
  ctx.fillStyle = vg; ctx.fillRect(0, 0, LW, LH);
}

// ----- text layout (cached) -----
const layoutCache = new Map();
function layoutWords(text, font, maxW, lineH, align) {
  const key = `${font}|${maxW}|${lineH}|${align}|${text}`;
  let L = layoutCache.get(key);
  if (L) return L;
  ctx.save();
  ctx.font = font;
  const sp = ctx.measureText(" ").width;
  const lines = [];
  let cur = null;
  const re = /\S+/g;
  let m;
  while ((m = re.exec(text))) {
    const wd = m[0], w = ctx.measureText(wd).width;
    if (!cur || cur.width + sp + w > maxW) { cur = { words: [], width: 0 }; lines.push(cur); }
    const x = cur.words.length ? cur.width + sp : 0;
    cur.words.push({ t: wd, w, x, cs: m.index, ce: m.index + wd.length });
    cur.width = x + w;
  }
  ctx.restore();
  lines.forEach((ln) => {
    ln.x0 = align === "center" ? (maxW - ln.width) / 2 : 0;
    ln.text = ln.words.map((w) => w.t).join(" ");
  });
  L = { lines, lineH, maxW, height: lines.length * lineH, totalChars: Math.max(1, text.length) };
  if (layoutCache.size > 300) layoutCache.clear();
  layoutCache.set(key, L);
  return L;
}

// Words pop in as they are spoken; the word being spoken is highlighted.
function drawWords(L, ox, oy, font, t, ws, we, th) {
  ctx.font = font; ctx.textAlign = "left"; ctx.textBaseline = "middle";
  L.lines.forEach((ln, li) => ln.words.forEach((w) => {
    const a = ws + (we - ws) * (w.cs / L.totalChars);
    const b = ws + (we - ws) * (w.ce / L.totalChars);
    const p = clamp01((t - (a - 0.06)) / 0.28);
    if (p <= 0) return;
    const e = easeOutBack(p);
    const active = t >= a && t < b + 0.1;
    ctx.save();
    ctx.globalAlpha *= clamp01(p * 1.6);
    ctx.translate(ox + ln.x0 + w.x + w.w / 2, oy + li * L.lineH + L.lineH / 2 + (1 - e) * 18);
    const sc = 0.85 + 0.15 * e;
    ctx.scale(sc, sc);
    ctx.fillStyle = active ? th.accent : th.fg;
    ctx.fillText(w.t, -w.w / 2, 0);
    ctx.restore();
  }));
}

function buildWordBlock(text, quote, maxW, maxH) {
  for (const sz of [50, 46, 42, 38, 34, 30, 26]) {
    const font = quote ? `italic ${sz}px ${SERIF}` : `${sz}px ${SANS}`;
    const L = layoutWords(text, font, maxW, Math.round(sz * 1.35), "center");
    if (L.height <= maxH || sz === 26) return { L, font, height: L.height, maxW };
  }
}
function buildBullets(text, maxW, maxH) {
  const sents = (text.match(/[^.!?]+[.!?]*/g) || [text]).map((x) => x.trim()).filter(Boolean);
  const total = sents.reduce((a, x) => a + x.length, 0) || 1;
  for (const sz of [40, 36, 32, 28, 24]) {
    const font = `${sz}px ${SANS}`, lh = Math.round(sz * 1.35), gapB = Math.round(sz * 0.6);
    const items = sents.map((sn) => layoutWords(sn, font, maxW - 66, lh, "left"));
    const height = items.reduce((a, L) => a + L.height, 0) + gapB * (items.length - 1);
    if (height <= maxH || sz === 24) return { items, sents, total, font, lh, gapB, height };
  }
}
function drawBullets(B, ox, y0, t, ws, we, th) {
  let cum = 0, y = y0;
  B.items.forEach((L, k) => {
    const bs = ws + (we - ws) * (cum / B.total);
    const be = ws + (we - ws) * ((cum + B.sents[k].length) / B.total);
    cum += B.sents[k].length;
    const p = clamp01((t - (bs - 0.12)) / 0.45);
    if (p > 0) {
      ctx.save();
      ctx.globalAlpha *= p * (k < B.items.length - 1 && t > be + 0.4 ? 0.72 : 1);
      ctx.translate(-(1 - easeOutCubic(p)) * 70, 0);
      const r = 22, eb = easeOutBack(p);
      ctx.save();
      ctx.translate(ox + r, y + B.lh / 2); ctx.scale(eb, eb);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = th.accent; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = th.bg[1]; ctx.font = `bold 24px ${SANS}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(k + 1), 0, 1);
      ctx.restore();
      drawWords(L, ox + 66, y, B.font, t, bs, be, th);
      ctx.restore();
    }
    y += L.height + B.gapB;
  });
}

function drawSceneContent(seg, T, th) {
  const s = seg.scene;
  const t = T - seg.start, len = seg.end - seg.start;
  const inP = easeOutCubic(t / 0.55);
  const outP = easeInOut((t - (len - 0.4)) / 0.4);
  const alpha = inP * (1 - outP);
  if (alpha <= 0.002) return;

  const mx = 110, cw = LW - mx * 2;
  const narrLen = (s.title ? s.title.length + 2 : 0) + s.text.length || 1;
  const titleFrac = s.title ? (s.title.length + 1) / narrLen : 0;
  const ws = seg.lead + seg.dur * titleFrac;   // when the body text starts being spoken
  const we = seg.lead + seg.dur * 0.98;
  const left = s.visual === "bullets";

  // title layout (max 2 lines, shrinks to fit)
  let tl = null, tsz = 62;
  if (s.title) {
    for (tsz of [62, 54, 46, 40]) {
      tl = layoutWords(s.title, `bold ${tsz}px ${SANS}`, cw, Math.round(tsz * 1.2), left ? "left" : "center");
      if (tl.lines.length <= 2) break;
    }
  }
  const titleH = tl ? tl.height : 0;
  const gap = s.title ? 16 + 40 : 0;
  const extra = s.visual === "quote" ? 80 : 0;
  const maxBody = LH - 170 - titleH - gap - extra;

  let body, bodyH;
  if (s.visual === "bullets") { body = buildBullets(s.text, cw, maxBody); bodyH = body.height; }
  else { body = buildWordBlock(s.text, s.visual === "quote", s.visual === "quote" ? cw - 140 : cw - 40, maxBody); bodyH = body.height; }

  const totalH = titleH + gap + extra + bodyH;
  let y = Math.max(72, (LH - totalH) / 2 - 6);

  ctx.save();
  ctx.globalAlpha = alpha;
  const z = 1 + 0.04 * (t / len);
  ctx.translate(LW / 2, LH / 2 - outP * 18); ctx.scale(z, z); ctx.translate(-LW / 2, -LH / 2);
  ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 8 * K; ctx.shadowOffsetY = 2 * K;

  if (tl) {
    ctx.font = `bold ${tsz}px ${SANS}`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    tl.lines.forEach((ln, li) => {
      const p = easeOutCubic((t - 0.12 - li * 0.1) / 0.6);
      const ly = y + li * tl.lineH;
      ctx.save();
      ctx.beginPath(); ctx.rect(mx - 30, ly - 6, cw + 60, tl.lineH + 12); ctx.clip();
      ctx.fillStyle = th.accent;
      ctx.fillText(ln.text, mx + ln.x0, ly + tl.lineH / 2 + (1 - p) * tl.lineH * 1.0);
      ctx.restore();
    });
    const uw = 130 * easeOutCubic((t - 0.55) / 0.6);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = th.accent;
    rrect(left ? mx : LW / 2 - uw / 2, y + titleH + 10, uw, 6, 3); ctx.fill();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    y += titleH + gap;
  }

  if (s.visual === "quote") {
    const p = easeOutBack((t - 0.25) / 0.5);
    ctx.save();
    ctx.translate(LW / 2, y + 62); ctx.scale(p, p);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = rgba(th.accent, 0.55); ctx.font = `bold 190px ${SERIF}`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("“", 0, 0);
    ctx.restore();
    y += extra;
  }

  if (s.visual === "bullets") drawBullets(body, mx, y, t, ws, we, th);
  else drawWords(body.L, (LW - body.maxW) / 2, y, body.font, t, ws, we, th);
  ctx.restore();
}

function drawHud(T, idx, tl, th) {
  ctx.save();
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  ctx.font = `600 17px ${SANS}`; ctx.fillStyle = rgba(th.fg, 0.75);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "3px";
  ctx.fillText(`SCENE ${idx + 1} / ${tl.segs.length}`, 48, 44);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

  // equalizer that follows the voice
  const amp = ampAt(tl, T), n = 24, bw = 8, gp = 6, x0 = LW / 2 - (n * (bw + gp) - gp) / 2, cy = LH - 46;
  ctx.fillStyle = rgba(th.accent, 0.85);
  for (let i = 0; i < n; i++) {
    const h = 6 + amp * 44 * (0.35 + 0.65 * Math.abs(Math.sin(T * 8 + i * 0.9)));
    rrect(x0 + i * (bw + gp), cy - h / 2, bw, h, 4); ctx.fill();
  }

  // overall progress
  ctx.fillStyle = rgba(th.fg, 0.14); ctx.fillRect(0, LH - 6, LW, 6);
  ctx.fillStyle = th.accent; ctx.fillRect(0, LH - 6, LW * clamp01(T / tl.total), 6);
  ctx.restore();
}

function drawAt(T, tl) {
  T = Math.max(0, Math.min(T, tl.total - 0.001));
  ctx.setTransform(K, 0, 0, K, 0, 0);
  ctx.globalAlpha = 1;
  const th = THEMES[$("theme").value] || THEMES.ocean;
  drawBackground(T, th);
  let idx = tl.segs.findIndex((sg) => T < sg.end);
  if (idx < 0) idx = tl.segs.length - 1;
  const seg = tl.segs[idx];
  drawSceneContent(seg, T, th);

  // accent wipe between scenes
  const t = T - seg.start;
  if (idx > 0 && t < 0.5) {
    const edge = -0.2 * LW + easeInOut(t / 0.5) * 1.4 * LW, w = 0.32 * LW;
    const lg = ctx.createLinearGradient(edge - w, 0, edge, 0);
    lg.addColorStop(0, rgba(th.accent, 0)); lg.addColorStop(0.75, rgba(th.accent, 0.3)); lg.addColorStop(1, rgba(th.accent, 0));
    ctx.fillStyle = lg; ctx.fillRect(edge - w, 0, w, LH);
  }
  drawHud(T, idx, tl, th);
}

// ---------- Preview player (voice via <audio>, which iOS plays even on silent) ----------
const audioEl = $("voiceEl");
let playing = false;
let raf = 0;
let viewT = null;   // null = show a "poster" frame
let loadedUrl = "";

const fmt = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;
function updateScrub(T, tl) {
  $("scrub").value = String(Math.round((T / tl.total) * 1000));
  $("time").textContent = `${fmt(T)} / ${fmt(tl.total)}`;
}

function redraw() {
  if ($("previewSection").hidden || playing || exporting || !scenes.length) return;
  const tl = getTimeline();
  if (!tl) return;
  if (viewT === null) {
    const sg = tl.segs[0];
    drawAt(sg.start + sg.lead + sg.dur * 0.97, tl);
    updateScrub(0, tl);
  } else {
    drawAt(viewT, tl);
    updateScrub(viewT, tl);
  }
}

function play() {
  if (exporting) return;
  const tl = getTimeline();
  if (!tl) return alert("Generate the voice-over first.");
  stop();
  const url = wavUrlOf(tl);
  if (loadedUrl !== url) { audioEl.src = url; loadedUrl = url; }
  const start = viewT !== null && viewT < tl.total - 0.3 ? viewT : 0;
  try { audioEl.currentTime = start; } catch (e) {}
  playing = true;
  const startedAt = performance.now();
  const pr = audioEl.play();
  if (pr && pr.catch) {
    pr.catch((e) => {
      playing = false;
      $("status").textContent = "Could not play the voice: " + e.message + ". Tap Play again.";
    });
  }
  const loop = () => {
    if (!playing) return;
    const T = audioEl.currentTime;
    viewT = T;
    drawAt(T, tl);
    updateScrub(T, tl);
    if (audioEl.ended || T >= tl.total - 0.03) { stop(true); return; }
    if (audioEl.paused && performance.now() - startedAt > 1500) { stop(); return; }
    raf = requestAnimationFrame(loop);
  };
  cancelAnimationFrame(raf);
  loop();
}
function stop(finished) {
  const was = playing;
  playing = false;
  cancelAnimationFrame(raf);
  try { audioEl.pause(); } catch (e) {}
  if (finished) viewT = null;
  if (was || finished) redraw();
}

$("scrub").oninput = (e) => {
  const tl = getTimeline();
  if (!tl || exporting) return;
  viewT = (Number(e.target.value) / 1000) * tl.total;
  if (playing) { try { audioEl.currentTime = viewT; } catch (err) {} }
  else { drawAt(viewT, tl); updateScrub(viewT, tl); }
};

// ---------- Export: record the canvas + voice into a video file ----------
function pickMime() {
  const cands = [
    "video/mp4;codecs=avc1.640028,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
  return cands.find((m) => MediaRecorder.isTypeSupported(m)) || "";
}

let resultUrl = null;
let resultFile = null;
let hiddenDuringExport = false;

function setExportUi(busy) {
  exporting = busy;
  ["export", "wav", "play", "generate"].forEach((id) => { $(id).disabled = busy; });
}

async function exportVideo() {
  if (exporting || generating) return;
  const tl = getTimeline();
  if (!tl) return alert("Generate the voice-over first.");
  if (!window.MediaRecorder || !canvas.captureStream) {
    $("exportStatus").textContent = "This browser can't record video. Try the latest Safari or Chrome, or download the voice-over (WAV).";
    return;
  }
  stop();
  setExportUi(true);
  hiddenDuringExport = false;
  $("result").hidden = true;
  // Create the audio context right now, inside the tap, so the browser lets it run.
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  try { ac.resume(); } catch (e) {}
  $("exportBar").hidden = false;
  $("exportBar").value = 0;
  $("exportStatus").textContent = "Starting...";
  try {
    await keepAwake();
    const mime = pickMime();
    const dest = ac.createMediaStreamDestination();
    const buf = ac.createBuffer(1, tl.pcm.length, tl.sr);
    buf.copyToChannel(tl.pcm, 0);
    const src = ac.createBufferSource();
    src.buffer = buf; src.connect(dest);

    const vstream = canvas.captureStream(30);
    const stream = new MediaStream([...vstream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const opts = { videoBitsPerSecond: K > 1 ? 9e6 : 5e6, audioBitsPerSecond: 128000 };
    if (mime) opts.mimeType = mime;
    let rec;
    try { rec = new MediaRecorder(stream, opts); }
    catch (e) { rec = new MediaRecorder(stream); }

    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise((res) => { rec.onstop = res; });
    let recErr = null;
    rec.onerror = (e) => { recErr = (e.error && e.error.message) || "recording error"; };

    drawAt(0, tl);
    rec.start(1000);
    const t0 = ac.currentTime + 0.15;
    src.start(t0);

    await new Promise((resolve) => {
      const tick = () => {
        const T = Math.max(0, ac.currentTime - t0);
        if (T >= tl.total || recErr) return resolve();
        drawAt(T, tl);
        $("exportBar").value = T / tl.total;
        $("exportStatus").textContent = `Recording... ${fmt(T)} of ${fmt(tl.total)}. Keep this tab open and on screen.`;
        requestAnimationFrame(tick);
      };
      tick();
    });
    drawAt(tl.total, tl);
    await new Promise((r) => setTimeout(r, 400));
    try { rec.requestData(); } catch (e) {}
    if (rec.state !== "inactive") rec.stop();
    await stopped;
    if (recErr) throw new Error(recErr);

    const type = (rec.mimeType || mime || "video/webm").split(";")[0];
    const blob = new Blob(chunks, { type });
    if (!blob.size) throw new Error("The recording came out empty");
    const ext = type.includes("mp4") ? "mp4" : "webm";
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    resultFile = new File([blob], `script-video.${ext}`, { type });
    $("resultVideo").src = resultUrl;
    $("download").href = resultUrl;
    $("download").download = `script-video.${ext}`;
    $("download").textContent = `Download video (.${ext}, ${(blob.size / 1048576).toFixed(1)} MB)`;
    $("share").hidden = !(navigator.canShare && navigator.canShare({ files: [resultFile] }));
    $("result").hidden = false;
    $("exportStatus").textContent = hiddenDuringExport
      ? "Done, but the tab was in the background for part of it, so the picture may freeze in places. Export again and keep the tab on screen."
      : "Done. Check it below, then download it.";
    $("exportBar").value = 1;
  } catch (e) {
    console.error(e);
    $("exportStatus").textContent = "Export failed: " + e.message;
  } finally {
    try { ac.close().catch(() => {}); } catch (e) {}
    releaseAwake();
    setExportUi(false);
    redraw();
  }
}

$("export").onclick = exportVideo;
$("wav").onclick = () => {
  const tl = getTimeline();
  if (!tl) return alert("Generate the voice-over first.");
  const a = document.createElement("a");
  a.href = wavUrlOf(tl); a.download = "voice-over.wav";
  document.body.appendChild(a); a.click(); a.remove();
};
$("share").onclick = async () => {
  try { await navigator.share({ files: [resultFile], title: "Script video" }); }
  catch (e) { /* cancelled */ }
};

// ---------- Wire up ----------
$("sample").onclick = () => { $("script").value = SAMPLE; saveSoon(); };
$("script").addEventListener("input", saveSoon);

$("split").onclick = async () => {
  const parsed = parseScript($("script").value);
  if (!parsed.length) return alert("Paste a script first.");
  if (exporting || generating) return;
  stop();
  scenes = parsed;
  viewT = null;
  $("scenesSection").hidden = false;
  $("status").textContent = "";
  $("result").hidden = true;
  await attachCached(); // reuse voice-over for scenes that haven't changed
  renderSceneList();
  if (showStages()) redraw();
  saveState();
};

$("generate").onclick = generateVoice;

$("voice").onchange = async () => {
  if (scenes.length) {
    stop();
    await attachCached();
    renderSceneList();
    showStages();
    redraw();
  }
  saveSoon();
};
$("theme").onchange = () => { saveSoon(); redraw(); };
$("quality").onchange = () => { applyQuality(); saveSoon(); redraw(); };

$("play").onclick = play;
$("stop").onclick = () => stop();

const clearBtn = $("clear");
if (clearBtn) {
  clearBtn.onclick = async () => {
    if (!confirm("Clear the saved script and voice-over?")) return;
    skipSave = true;
    try { localStorage.removeItem(STATE_KEY); } catch (e) {}
    await idbPrune(new Set());
    location.reload();
  };
}

// Mobile browsers pause/discard background tabs: save on the way out, repaint on the way back.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    saveState();
    if (exporting) hiddenDuringExport = true;
  } else {
    if (generating || exporting) keepAwake();
    redraw();
  }
});
window.addEventListener("pagehide", saveState);
window.addEventListener("pageshow", redraw);

applyQuality();
restore().catch((e) => console.error("Restore failed", e));
