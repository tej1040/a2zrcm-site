// Script to Video — v3
// Script -> scenes, in-browser voice-over (Web Worker), animated canvas preview,
// voice played through an <audio> element, and video export (canvas + voice) to MP4/WebM.

import { createStage } from "./stage.js?v=5";
import { createParallax } from "./parallax.js?v=7";
import { ambientKinds, drawAmbient } from "./effects.js?v=7";
import { setFormat, cloudSpeak, initStudio, fx, shotsReady, shotWindows, serializeShots, reviveShots, attachImages, pictureNote, renderShots } from "./studio.js?v=11";

const $ = (id) => document.getElementById(id);

const SAMPLE = `# Why the sky is blue
Sunlight looks white, but it is really made of every color mixed together.

# Scattering
When sunlight hits the atmosphere, tiny air molecules scatter the short blue wavelengths far more than red ones.

So wherever you look in the sky, scattered blue light is reaching your eyes.`;

const THEMES = {
  ocean:  { bg: ["#0ea5e9", "#1e3a8a"], fg: "#ffffff", accent: "#fde047" },
  sunset: { bg: ["#f97316", "#7c2d12"], fg: "#fff7ed", accent: "#fde68a" },
  dark:   { bg: ["#1e293b", "#020617"], fg: "#e2e8f0", accent: "#38bdf8" },
};

const VISUALS = ["animation", "title", "bullets", "quote"];
const MOTIF_NAMES = {
  "": "Auto-pick from the words",
  prism: "Light & colors",
  scatter: "Light scattering",
  sky: "Sky & landscape",
  space: "Space & planets",
  water: "Water & weather",
  plant: "Plants & growth",
  idea: "Ideas & learning",
  chart: "Data & business",
  network: "Tech & networks",
  story: "Story: characters, places & props",
  abstract: "Abstract",
};
const STATE_KEY = "s2v:state:v5";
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
      format: $("format").value,
      scenes: scenes.map((sc) => ({ title: sc.title, text: sc.text, visual: sc.visual, motif: sc.motif || "", shots: serializeShots(sc) })),
    }));
  } catch (e) { /* private mode or quota: ignore */ }
}
let saveTimer = null;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(saveState, 400); }

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("s2v", 2);
    req.onupgradeneeded = () => { for (const n of ["audio", "img"]) if (!req.result.objectStoreNames.contains(n)) req.result.createObjectStore(n); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key, value, store = "audio") {
  try {
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(value, key);
      tx.oncomplete = res;
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
    db.close();
  } catch (e) { console.warn("Could not cache audio", e); }
}
async function idbGet(key, store = "audio") {
  try {
    const db = await openDB();
    const v = await new Promise((res, rej) => {
      const r = db.transaction(store).objectStore(store).get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    db.close();
    return v;
  } catch (e) { return undefined; }
}
async function idbPrune(keep, storeName = "audio") {
  try {
    const db = await openDB();
    await new Promise((res, rej) => {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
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
  if (st.quality === "1080" || st.quality === "720") $("quality").value = st.quality;
  if (st.format === "tall" || st.format === "wide") $("format").value = st.format;
  applyQuality();
  if (!Array.isArray(st.scenes) || !st.scenes.length) return;

  scenes = st.scenes.map((s) => ({
    title: String(s.title || ""),
    text: String(s.text || ""),
    visual: VISUALS.includes(s.visual) ? s.visual : "animation",
    motif: typeof s.motif === "string" && MOTIF_NAMES[s.motif] !== undefined ? s.motif : "",
    shots: reviveShots(s.shots),
  }));
  $("scenesSection").hidden = false;
  $("studioSection").hidden = false;
  const keep = await attachCached();
  idbPrune(keep);
  await attachImages(scenes);
  idbPrune(new Set(scenes.flatMap((sc) => (sc.shots || []).flatMap((x) => (x.key ? [x.key, x.key + ":d"] : [])))), "img");
  renderSceneList();
  const all = showStages();
  $("status").textContent = all
    ? "Restored your last session."
    : "Restored your last session. Tap Generate to finish the voice-over (finished scenes are kept).";
  if (all) redraw();
}

// ---------- Script -> scenes ----------
function parseScript(raw) {
  // a "Scene N" line always starts a new scene, even when the blank lines were lost in pasting
  raw = raw.replace(/\r\n?/g, "\n").replace(/\n(?=[ \t]*(?:scene|chapter|part)\s*\d+\s*[\u2014\u2013:.\-])/gi, "\n\n");
  const blocks = raw.trim().split(/\n\s*\n/).filter(Boolean);
  const out = [];
  const HEAD = /^\s*(?:scene|chapter|part)\s*\d+\s*(?:[\u2014\u2013:.\-]|$)/i;
  if (blocks.length > 1 && !blocks[0].includes("\n") && !HEAD.test(blocks[0]) && !/^[#\[]/.test(blocks[0]) && blocks[0].length <= 110 && !/[.!?]$/.test(blocks[0].trim()) && blocks.slice(1).some((b) => HEAD.test(b))) {
    out.push({ title: "", text: blocks.shift().trim(), visual: "animation", motif: "" }); // video title as an opening scene
  }
  let pendingTitle = ""; // a heading on its own line belongs to the paragraph that follows it
  for (const block of blocks) {
    let title = "", visual = "animation", motif = "", explicit = false;
    const body = [];
    for (const line of block.split("\n")) {
      const t = line.trim();
      const tag = t.match(/^\[visual:\s*(\w+)\s*\]$/i);
      const atag = t.match(/^\[animation:\s*(\w+)\s*\]$/i);
      // "Scene 3 — Princes Fail", "Scene 3: Princes Fail", "Scene 3 - ...", "Scene 3. ..." -> title
      const sceneLine = t.match(/^(?:scene|chapter|part)\s*\d+\s*[—–:.\-]+\s*(.*)$/i);
      if (sceneLine) { title = sceneLine[1].trim(); explicit = true; }
      else if (/^(?:scene|chapter|part)\s*\d+\s*$/i.test(t)) { /* bare "Scene 3" line: ignore */ }
      else if (tag) visual = tag[1].toLowerCase();
      else if (atag) { visual = "animation"; if (MOTIF_NAMES[atag[1].toLowerCase()] !== undefined) motif = atag[1].toLowerCase(); }
      else if (t.startsWith("#")) { title = t.replace(/^#+\s*/, ""); explicit = true; }
      else if (t) body.push(t);
    }
    if (!VISUALS.includes(visual)) visual = "animation";
    const text = body.join(" ");
    if (!text && !title) continue;
    if (!text && title) { pendingTitle = title; continue; }
    if (!title && pendingTitle) { title = pendingTitle; explicit = true; }
    pendingTitle = "";
    // Long paragraphs: split into ~2-sentence scenes
    const sentences = text.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) || [text];
    if (sentences.length > 3 && !explicit) {
      for (let i = 0; i < sentences.length; i += 2) {
        out.push({ title: i === 0 ? title : "", text: sentences.slice(i, i + 2).join(" ").trim(), visual, motif });
      }
    } else {
      out.push({ title, text, visual, motif });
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
        <select class="vis">${VISUALS.map((v) => `<option value="${v}">${v === "animation" ? "illustrated animation" : "text only: " + v}</option>`).join("")}</select>
        <select class="mot">${Object.entries(MOTIF_NAMES).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select>
      </div>
      <textarea></textarea>
      <div class="dur"></div>`;
    const input = el.querySelector("input");
    const sel = el.querySelector("select.vis");
    const mot = el.querySelector("select.mot");
    const ta = el.querySelector("textarea");
    const dur = el.querySelector(".dur");
    input.value = s.title;
    sel.value = s.visual;
    mot.value = s.motif || "";
    mot.style.display = s.visual === "animation" ? "" : "none";
    ta.value = s.text;
    const refresh = () => {
      const m = s.visual === "animation" ? ` · Animation: ${MOTIF_NAMES[motifOf(s)] || motifOf(s)}` : "";
      dur.textContent = (isFresh(s) ? `Voice length: ${s.duration.toFixed(1)}s` : "Voice not generated yet") + m + (pictureNote(s) ? " · " + pictureNote(s) : "");
      try {
        if (s.visual === "animation" && motifOf(s) === "story") {
          const c = stage.summary(s);
          if (c.length) dur.textContent += "\nUnderstood cast: " + c.join("; ");
        }
      } catch (e) {}
    };
    input.oninput = (e) => { s.title = e.target.value; refresh(); saveSoon(); };
    sel.onchange = (e) => { s.visual = e.target.value; mot.style.display = s.visual === "animation" ? "" : "none"; refresh(); saveSoon(); redraw(); };
    mot.onchange = (e) => { s.motif = e.target.value; refresh(); saveSoon(); redraw(); };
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

// Cloud voice (Telugu): the Worker returns WAV; decode at 24 kHz, mono, to match the Kokoro pipeline.
async function cloudVoice(text, voice) {
  const parts = await cloudSpeak(text, voice.slice(3));
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new OAC(1, 24000, 24000);
  const chunks = [];
  for (const p of parts) {
    const buf = await new Promise((res, rej) => { const r = ctx.decodeAudioData(p, res, rej); if (r && r.then) r.then(res, rej); });
    const out = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += d[i] / buf.numberOfChannels; }
    chunks.push(resample(out, buf.sampleRate, 24000));
    chunks.push(new Float32Array(Math.round(24000 * 0.25))); // short pause between chunks
  }
  const total = chunks.reduce((n, c) => n + c.length, 0), audio = new Float32Array(total);
  let o = 0; for (const c of chunks) { audio.set(c, o); o += c.length; }
  return { audio, sr: 24000 };
}

let voiceWanted = false;
async function generateVoice() {
  if (generating || exporting) return;
  generating = true; voiceWanted = true;
  stop();
  $("generate").disabled = true;
  let ticker = null;
  try {
    await keepAwake();
    const voice = $("voice").value;
    const cloud = voice.startsWith("te:");
    if (!cloud) await ensureModel();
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
      const r = cloud ? await cloudVoice(narration, voice) : await call({ type: "generate", text: narration, voice }, GENERATE_TIMEOUT);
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
    voiceWanted = false;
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
let LW = 1280, LH = 720; // 1280x720 (wide) or 720x1280 (tall / vertical for Reels and Shorts)
const isTall = () => LH > LW;
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const canvas = $("stage");
const ctx = canvas.getContext("2d");
let K = 1; // canvas pixels per logical unit

function applyQuality() {
  K = $("quality").value === "1080" ? 1.5 : 1;
  const tall = $("format") && $("format").value === "tall";
  LW = tall ? 720 : 1280; LH = tall ? 1280 : 720;
  canvas.classList.toggle("tall", tall);
  setFormat(tall ? "tall" : "wide");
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

// ---------- Illustrated animations ----------
// Each scene gets a hand-built animated illustration. It is chosen from the words in the
// scene (or set by the person), and its story unfolds along the voice-over (u = 0..1).
const TAU = Math.PI * 2;

const MOTIF_WORDS = {
  prism:   /\b(sunlight|light|colou?rs?|rainbow|prism|spectrum|wavelengths?|white|refract\w*|reflect\w*|bright\w*|glow\w*|beam)\b/gi,
  scatter: /\b(scatter\w*|atmospher\w*|molecules?|particles?|air|photons?|diffus\w*)\b/gi,
  sky:     /\b(sky|skies|horizon|sunsets?|sunrises?|sunshine|look\w*|eyes?|view|daytime|landscape|hills?)\b/gi,
  space:   /\b(space|planets?|earth|orbit\w*|moon|solar|galax\w*|stars?|universe|gravity|astronaut\w*|cosmos|comet\w*)\b/gi,
  water:   /\b(rain\w*|water|oceans?|sea|rivers?|waves?|evaporat\w*|cycle|storms?|weather|flood\w*|clouds?|lakes?|drops?)\b/gi,
  plant:   /\b(plants?|trees?|seeds?|leaf|leaves|photosynthesis|flowers?|garden\w*|forests?|grow|grows|growing|nature|farm\w*|crops?)\b/gi,
  idea:    /\b(ideas?|think\w*|brain|learn\w*|knowledge|creativ\w*|innovat\w*|imagin\w*|solv\w*|mind|thought\w*|understand\w*|curious\w*|discover\w*|education|study|lesson)\b/gi,
  chart:   /\b(growth|charts?|data|money|profits?|sales|revenue|business|markets?|stocks?|income|customers?|metrics|percent\w*|increase\w*|savings?|invest\w*|prices?|economy)\b/gi,
  network: /\b(internet|networks?|connect\w*|digital|computers?|software|code|coding|ai|technology|online|web|websites?|servers?|apps?|phones?)\b/gi,
};
function detectMotif(s) {
  const text = `${s.title || ""} ${s.text || ""}`;
  let best = "abstract", score = 0;
  for (const [name, re] of Object.entries(MOTIF_WORDS)) {
    const n = (text.match(re) || []).length;
    if (n > score) { score = n; best = name; }
  }
  // Scenes with people, a place or props are staged as a story unless the words clearly describe a science/tech topic.
  let d = { cast: 0, props: 0, setting: "landscape" };
  try { d = stage.describe(s); } catch (e) { console.error(e); }
  if (d.cast > 0 && score <= 2) return "story";
  if ((d.props > 0 || d.setting !== "landscape") && score <= 1) return "story";
  return best;
}
function motifOf(s) {
  if (s.motif) return s.motif;
  const key = `${s.title}\u0000${s.text}`;
  if (s._mk !== key) { s._mk = key; s._mv = detectMotif(s); }
  return s._mv;
}

function glow(x, y, r, hex, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(hex, a)); g.addColorStop(1, rgba(hex, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
function vgrad(stops) {
  const g = ctx.createLinearGradient(0, 0, 0, LH);
  stops.forEach(([o, c]) => g.addColorStop(o, c));
  ctx.fillStyle = g; ctx.fillRect(0, 0, LW, LH);
}
function starfield(T, n, seed) {
  for (let i = 0; i < n; i++) {
    const x = rnd(i + seed) * LW, y = rnd(i + seed + 999) * LH * 0.85, r = 0.7 + rnd(i + seed + 1999) * 1.7;
    ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.6 * Math.abs(Math.sin(T * 1.3 + i))})`;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
}
function sunAt(x, y, r, T) {
  glow(x, y, r * 4.5, "#ffd84a", 0.32); glow(x, y, r * 2.2, "#fff2a8", 0.45);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(T * 0.18);
  ctx.strokeStyle = "rgba(255,226,102,0.65)"; ctx.lineWidth = 4; ctx.lineCap = "round";
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU, r0 = r * 1.35, r1 = r * (1.75 + 0.35 * Math.sin(T * 2 + i * 1.7));
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.stroke();
  }
  ctx.restore();
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, "#fffbe0"); g.addColorStop(1, "#ffc93a");
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
function cloudAt(x, y, s, a, col = "255,255,255") {
  ctx.fillStyle = `rgba(${col},${a})`;
  [[0, 0, 30], [-36, 10, 22], [36, 8, 25], [66, 16, 16], [-62, 18, 15]].forEach(([dx, dy, r]) => {
    ctx.beginPath(); ctx.arc(x + dx * s, y + dy * s, r * s, 0, TAU); ctx.fill();
  });
  rrect(x - 62 * s, y + 8 * s, 142 * s, 26 * s, 13 * s); ctx.fill();
}
function photon(x, y, dx, dy, hex, a) {
  if (a <= 0.01) return;
  const tx = x - dx * 46, ty = y - dy * 46;
  const g = ctx.createLinearGradient(tx, ty, x, y);
  g.addColorStop(0, rgba(hex, 0)); g.addColorStop(1, rgba(hex, 0.85 * a));
  ctx.strokeStyle = g; ctx.lineWidth = 3.5; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
  glow(x, y, 15, hex, 0.7 * a);
  ctx.fillStyle = rgba("#ffffff", a); ctx.beginPath(); ctx.arc(x, y, 3.2, 0, TAU); ctx.fill();
}
function label(text, x, y, a, align = "center") {
  if (a <= 0.01) return;
  ctx.save();
  ctx.font = `600 17px ${SANS}`; ctx.textAlign = align; ctx.textBaseline = "middle";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "3px";
  ctx.fillStyle = `rgba(255,255,255,${0.8 * a})`;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// 1) White light enters a prism and fans out into every color
function drawPrism({ t, T }) {
  vgrad([[0, "#050816"], [1, "#0d1438"]]);
  starfield(T, 40, 11);
  const S = [150, 290], H = [504, 262], E = [619, 268];
  sunAt(110, 290, 36, T);
  const b = easeOutCubic((t - 0.2) / 1.0);
  ctx.save();
  ctx.lineCap = "round"; ctx.strokeStyle = "#fff"; ctx.shadowColor = "rgba(255,255,255,0.9)"; ctx.shadowBlur = 24 * K; ctx.lineWidth = 12;
  ctx.beginPath(); ctx.moveTo(S[0], S[1]); ctx.lineTo(S[0] + (H[0] - S[0]) * b, S[1] + (H[1] - S[1]) * b); ctx.stroke();
  ctx.restore();
  // little pulses travelling along the beam
  for (let i = 0; i < 4 && b > 0.99; i++) {
    const k = (T * 0.5 + i / 4) % 1;
    glow(S[0] + (H[0] - S[0]) * k, S[1] + (H[1] - S[1]) * k, 16, "#ffffff", 0.9);
  }
  // glass
  ctx.save();
  ctx.beginPath(); ctx.moveTo(560, 150); ctx.lineTo(670, 370); ctx.lineTo(450, 370); ctx.closePath();
  const pg = ctx.createLinearGradient(450, 150, 670, 370);
  pg.addColorStop(0, "rgba(200,230,255,0.28)"); pg.addColorStop(1, "rgba(120,170,255,0.10)");
  ctx.fillStyle = pg; ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.stroke();
  ctx.restore();
  const ib = easeOutCubic((t - 1.1) / 0.4);
  if (ib > 0) {
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 9; ctx.lineCap = "round"; ctx.shadowColor = "#fff"; ctx.shadowBlur = 14 * K;
    ctx.beginPath(); ctx.moveTo(H[0], H[1]); ctx.lineTo(H[0] + (E[0] - H[0]) * ib, H[1] + (E[1] - H[1]) * ib); ctx.stroke();
    ctx.restore();
  }
  // the fan of colors
  const cols = ["#ff2d2d", "#ff8a1f", "#ffe11f", "#3ddc4a", "#27b5ff", "#3b4bff", "#a043ff"];
  const a0 = -0.03, step = 0.06;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  cols.forEach((col, i) => {
    const g = easeOutCubic((t - 1.5 - i * 0.12) / 0.9);
    if (g <= 0) return;
    const L = 820 * g, p1 = a0 + i * step, p2 = p1 + step;
    ctx.fillStyle = rgba(col, 0.78 + 0.1 * Math.sin(T * 3 + i));
    ctx.beginPath(); ctx.moveTo(E[0], E[1]);
    ctx.lineTo(E[0] + Math.cos(p1) * L, E[1] + Math.sin(p1) * L);
    ctx.lineTo(E[0] + Math.cos(p2) * L, E[1] + Math.sin(p2) * L);
    ctx.closePath(); ctx.fill();
  });
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 2; ctx.setLineDash([6, 26]); ctx.lineDashOffset = -T * 90;
  const gAll = easeOutCubic((t - 1.6) / 1.2);
  for (let i = 0; i <= 7 && gAll > 0; i++) {
    const p = a0 + i * step;
    ctx.beginPath(); ctx.moveTo(E[0], E[1]); ctx.lineTo(E[0] + Math.cos(p) * 820 * gAll, E[1] + Math.sin(p) * 820 * gAll); ctx.stroke();
  }
  ctx.restore();
  glow(E[0], E[1], 40 + 6 * Math.sin(T * 5), "#ffffff", 0.5 * ib);
  label("WHITE LIGHT", 300, 232, clamp01((t - 0.9) / 0.5));
  label("EVERY COLOR", 1010, 205, clamp01((t - 2.6) / 0.5));
}

// 2) Sunlight hits the atmosphere: blue scatters everywhere, red goes straight on
function drawScatter({ t, T, u }) {
  vgrad([[0, "#020617"], [0.45, "#06173a"], [1, "#0a2a5e"]]);
  starfield(T, 50, 300);
  const cx = 640, cy = 1400, R = 880;
  const gy = (x) => { const d = x - cx; return Math.abs(d) < R ? cy - Math.sqrt(R * R - d * d) : cy; };
  let g = ctx.createRadialGradient(cx, cy, R - 10, cx, cy, R + 270);
  g.addColorStop(0, rgba("#4db5ff", 0.5 + 0.3 * u)); g.addColorStop(1, rgba("#4db5ff", 0));
  ctx.fillStyle = g; ctx.fillRect(0, 0, LW, LH);
  ctx.fillStyle = "#04131f"; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
  ctx.strokeStyle = rgba("#7fd0ff", 0.55); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
  sunAt(125, 140, 32, T);

  // air molecules
  for (let i = 0; i < 64; i++) {
    const x = rnd(i + 3100) * LW, y = 300 + rnd(i + 3200) * 205;
    ctx.fillStyle = "rgba(255,255,255,0.38)";
    ctx.beginPath(); ctx.arc(x + 5 * Math.sin(T * 1.1 + i), y + 5 * Math.cos(T * 0.9 + i * 1.3), 2.2 + rnd(i + 3300) * 1.6, 0, TAU); ctx.fill();
  }

  const SX = 155, SY = 150;
  for (let i = 0; i < 26; i++) {
    if (t < 0.3 + i * 0.07) continue;
    const r1 = rnd(i * 3 + 1), r2 = rnd(i * 3 + 2), r3 = rnd(i * 3 + 3), r4 = rnd(i + 77);
    const H = [260 + r1 * 800, 310 + r2 * 190];
    const per = 2.8 + r3 * 1.4, ph = ((T / per) + r4) % 1;
    const dx = H[0] - SX, dy = H[1] - SY, len = Math.hypot(dx, dy), dir = [dx / len, dy / len];
    if (ph < 0.45) {
      const k = ph / 0.45;
      photon(SX + dx * k, SY + dy * k, dir[0], dir[1], "#ffffff", 1);
    } else {
      const k = (ph - 0.45) / 0.55;
      // warm light carries on to the ground
      let gx = H[0] + dir[0] * (520 - H[1]) / dir[1], ge = gy(gx);
      gx = H[0] + dir[0] * (ge - H[1]) / dir[1];
      photon(H[0] + (gx - H[0]) * k, H[1] + (ge - H[1]) * k, dir[0], dir[1], "#ffb36b", 1 - 0.25 * k);
      // blue light bounces off in a random direction
      const ang = fract(r1 * 7.3 + r2 * 3.1) * TAU, sd = [Math.cos(ang), Math.sin(ang)], sl = 180 * easeOutCubic(k);
      photon(H[0] + sd[0] * sl, H[1] + sd[1] * sl, sd[0], sd[1], "#4db5ff", 1 - k);
      const ang2 = fract(r2 * 5.7 + r3 * 2.3 + 0.5) * TAU, sd2 = [Math.cos(ang2), Math.sin(ang2)], sl2 = 150 * easeOutCubic(k);
      photon(H[0] + sd2[0] * sl2, H[1] + sd2[1] * sl2, sd2[0], sd2[1], "#4db5ff", 1 - k);
      if (k < 0.4) {
        ctx.strokeStyle = rgba("#7fd0ff", (1 - k / 0.4) * 0.8); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(H[0], H[1], 6 + (k / 0.4) * 30, 0, TAU); ctx.stroke();
      }
    }
  }
  label("SUNLIGHT", 125, 205, clamp01((t - 0.4) / 0.5));
  label("ATMOSPHERE", 34, 292, clamp01((t - 1.2) / 0.5), "left");
}

// 3) A person under the daytime sky; blue light arrives from every direction
function drawSky({ t, T, u }) {
  vgrad([[0, "#1b66c9"], [0.55, "#5db4f5"], [0.8, "#bfe6ff"], [1, "#e6f6ff"]]);
  sunAt(1050, 160, 40, T);
  [[0.1, 90, 1.3, 26], [0.5, 190, 1.7, 18], [0.78, 60, 1.0, 32], [0.3, 300, 1.1, 22]].forEach(([p, y, s, sp]) => {
    cloudAt(((p * LW + T * sp) % (LW + 360)) - 180, y, s, 0.92);
  });
  ctx.fillStyle = "#4aa874"; ctx.beginPath(); ctx.moveTo(0, LH);
  for (let x = 0; x <= LW; x += 20) ctx.lineTo(x, 430 + 22 * Math.sin(x * 0.006 + 0.8) + 14 * Math.sin(x * 0.013));
  ctx.lineTo(LW, LH); ctx.fill();
  ctx.fillStyle = "#2f8a58"; ctx.beginPath(); ctx.moveTo(0, LH);
  for (let x = 0; x <= LW; x += 20) ctx.lineTo(x, 480 + 18 * Math.sin(x * 0.005 + 2));
  ctx.lineTo(LW, LH); ctx.fill();

  // the observer
  const hx = 640, hy = 392;
  ctx.fillStyle = "#1b2a41";
  rrect(hx - 24, hy + 20, 48, 62, 16); ctx.fill();
  ctx.beginPath(); ctx.arc(hx, hy, 23, 0, TAU); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(hx + 7, hy - 3, 7.5, 0, TAU); ctx.fill();
  ctx.fillStyle = "#0b5fd0"; ctx.beginPath(); ctx.arc(hx + 8, hy - 5, 3.8, 0, TAU); ctx.fill();

  // blue light travelling from all over the sky to the eyes
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = clamp01((t - 0.5 - i * 0.12) / 0.5);
    if (a <= 0) continue;
    const px = 90 + (i * (LW - 180)) / (n - 1), py = 110 + 70 * Math.abs(Math.sin(i * 2.1)) + (i % 2) * 40;
    const cxp = (px + hx) / 2, cyp = Math.min(py, hy) - 30;
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${0.22 * a})`; ctx.lineWidth = 2; ctx.setLineDash([4, 12]); ctx.lineDashOffset = -T * 40;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(cxp, cyp, hx + 7, hy - 3); ctx.stroke();
    ctx.restore();
    for (let j = 0; j < 2; j++) {
      const k = (T * 0.4 + i * 0.37 + j * 0.5) % 1, m = 1 - k;
      const x = m * m * px + 2 * m * k * cxp + k * k * (hx + 7), y = m * m * py + 2 * m * k * cyp + k * k * (hy - 3);
      glow(x, y, 17, "#0a4fc4", 0.55 * a);
      ctx.fillStyle = `rgba(255,255,255,${0.95 * a})`; ctx.beginPath(); ctx.arc(x, y, 4, 0, TAU); ctx.fill();
    }
  }
  ctx.strokeStyle = `rgba(255,255,255,${0.4 + 0.25 * Math.sin(T * 4)})`; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(hx + 7, hy - 3, 24 + 7 * Math.sin(T * 4), 0, TAU); ctx.stroke();
}

// 4) A little solar system
function drawSpace({ T }) {
  vgrad([[0, "#02030b"], [1, "#0a0f2a"]]);
  glow(980, 180, 300, "#7c3aed", 0.2); glow(1100, 470, 260, "#0ea5e9", 0.16); glow(220, 430, 240, "#ec4899", 0.1);
  starfield(T, 110, 500);
  const cx = 470, cy = 300;
  const P = [
    { rx: 120, sp: 1.3, r: 6, col: "#b8a99a" }, { rx: 185, sp: 0.95, r: 10, col: "#e6c27a" },
    { rx: 270, sp: 0.62, r: 13, earth: true }, { rx: 350, sp: 0.42, r: 9, col: "#d9633b" },
    { rx: 435, sp: 0.28, r: 17, col: "#d8b27a", ring: true },
  ];
  ctx.strokeStyle = "rgba(255,255,255,0.13)"; ctx.lineWidth = 1.5;
  P.forEach((p) => { ctx.beginPath(); ctx.ellipse(cx, cy, p.rx, p.rx * 0.3, 0, 0, TAU); ctx.stroke(); });
  const pos = P.map((p, i) => { const a = T * p.sp * 0.9 + i * 1.7; return [cx + Math.cos(a) * p.rx, cy + Math.sin(a) * p.rx * 0.3, Math.sin(a)]; });
  const planet = (p, x, y) => {
    if (p.earth) {
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, p.r, 0, TAU); ctx.clip();
      const g = ctx.createRadialGradient(x - 4, y - 4, 2, x, y, p.r); g.addColorStop(0, "#7cc4ff"); g.addColorStop(1, "#0a3d91");
      ctx.fillStyle = g; ctx.fillRect(x - p.r, y - p.r, p.r * 2, p.r * 2);
      ctx.fillStyle = "#3fae5a";
      const o = ((T * 6) % 40) - 20;
      ctx.beginPath(); ctx.ellipse(x + o, y - 2, 6, 4, 0.4, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(x + o + 20, y + 3, 5, 3, 0, 0, TAU); ctx.fill();
      ctx.restore();
      const ma = T * 2.4;
      ctx.fillStyle = "#cfd3da"; ctx.beginPath(); ctx.arc(x + Math.cos(ma) * 26, y + Math.sin(ma) * 9, 3.6, 0, TAU); ctx.fill();
    } else {
      if (p.ring) { ctx.strokeStyle = "rgba(230,200,150,0.7)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(x, y, p.r * 1.9, p.r * 0.5, -0.3, 0, TAU); ctx.stroke(); }
      const g = ctx.createRadialGradient(x - p.r * 0.3, y - p.r * 0.3, 1, x, y, p.r); g.addColorStop(0, "#ffffff"); g.addColorStop(0.25, p.col); g.addColorStop(1, "#1a1a26");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, p.r, 0, TAU); ctx.fill();
    }
  };
  P.forEach((p, i) => { if (pos[i][2] < 0) planet(p, pos[i][0], pos[i][1]); });
  sunAt(cx, cy, 44, T);
  P.forEach((p, i) => { if (pos[i][2] >= 0) planet(p, pos[i][0], pos[i][1]); });
  const k = ((T + 1) % 6) / 6;
  if (k < 0.16) {
    const p = k / 0.16, x = 1200 - p * 520, y = 50 + p * 250;
    const g = ctx.createLinearGradient(x + 130, y - 56, x, y); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(255,255,255,0.9)");
    ctx.strokeStyle = g; ctx.lineWidth = 3; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x + 130, y - 56); ctx.lineTo(x, y); ctx.stroke();
  }
}

// 5) Rain, sea and evaporation
function drawWater({ t, T }) {
  vgrad([[0, "#4d7ea8"], [0.6, "#a9cbe3"], [1, "#d6e8f3"]]);
  sunAt(1100, 160, 32, T);
  const seaY = 470;
  const grow = 0.6 + 1.0 * easeOutCubic((t - 1) / 3);
  cloudAt(930, 205, grow, 0.95);
  cloudAt(330, 150, 2.3, 0.97, "98,112,132");
  cloudAt(420, 120, 1.5, 0.97, "112,126,146");
  for (let i = 0; i < 46; i++) {
    const x = 190 + rnd(i) * 340, per = 0.7 + rnd(i + 30) * 0.5, ph = ((T / per) + rnd(i + 60)) % 1;
    const y = 235 + ph * (seaY - 235);
    ctx.strokeStyle = "rgba(235,248,255,1)"; ctx.lineWidth = 3.2; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 22); ctx.stroke();
  }
  ["#2b7bb9", "#1f639c", "#164d80"].forEach((col, L) => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, LH);
    for (let x = 0; x <= LW; x += 16) ctx.lineTo(x, seaY + 16 * L + 8 * Math.sin(x * 0.012 + T * (1.2 + L * 0.4) + L * 2));
    ctx.lineTo(LW, LH); ctx.fill();
  });
  for (let i = 0; i < 46; i++) {
    const x = 190 + rnd(i) * 340, per = 0.7 + rnd(i + 30) * 0.5, ph = ((T / per) + rnd(i + 60)) % 1;
    if (ph > 0.9) {
      const k = (ph - 0.9) / 0.1;
      ctx.strokeStyle = `rgba(220,240,255,${1 - k})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(x, seaY + 4, 4 + k * 16, 2 + k * 5, 0, 0, TAU); ctx.stroke();
    }
  }
  for (let i = 0; i < 18; i++) {
    const ph = (T * 0.16 + rnd(i + 500)) % 1, x0 = 760 + rnd(i + 600) * 340;
    const x = x0 + Math.sin(ph * 9 + rnd(i + 700) * 6) * 12, y = seaY - 6 - ph * 220;
    ctx.fillStyle = `rgba(255,255,255,${Math.sin(ph * Math.PI) * 0.85})`;
    ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill();
  }
}

// 6) A seed grows into a flower using sunlight
function drawPlant({ t, T, u }) {
  vgrad([[0, "#9fdcff"], [0.7, "#e8f8ff"], [1, "#f4fff0"]]);
  sunAt(190, 165, 38, T);
  const ground = 470, bx = 640;
  ctx.fillStyle = "#4caf50"; ctx.fillRect(0, ground, LW, 16);
  ctx.fillStyle = "#7a4a26"; ctx.fillRect(0, ground + 16, LW, LH);
  for (let i = 0; i < 40; i++) { ctx.fillStyle = "rgba(60,30,10,0.35)"; ctx.beginPath(); ctx.arc(rnd(i + 900) * LW, ground + 30 + rnd(i + 950) * 200, 3 + rnd(i) * 4, 0, TAU); ctx.fill(); }
  const g = easeInOut(clamp01((u - 0.04) / 0.78));
  const stem = (s) => [bx + 22 * Math.sin(s * 2.2 + T * 0.9) * s, ground - 300 * s];
  if (g < 0.06) {
    ctx.fillStyle = "#8a5a2b"; ctx.beginPath(); ctx.ellipse(bx, ground + 20, 14, 9, 0.3, 0, TAU); ctx.fill();
  }
  if (g > 0.001) {
    ctx.strokeStyle = "#2e9d4a"; ctx.lineWidth = 10; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath();
    for (let i = 0; i <= 30; i++) { const [x, y] = stem((g * i) / 30); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
  }
  [0.3, 0.5, 0.7].forEach((f, i) => {
    if (g < f) return;
    const sc = easeOutBack((g - f) / 0.18), side = i % 2 ? 1 : -1, [px, py] = stem(f);
    ctx.save();
    ctx.strokeStyle = `rgba(255,224,102,${0.55 * clamp01(sc)})`; ctx.lineWidth = 3; ctx.setLineDash([10, 14]); ctx.lineDashOffset = -T * 70;
    ctx.beginPath(); ctx.moveTo(190, 165); ctx.lineTo(px + side * 40, py); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(px, py); ctx.rotate(side * -0.5); ctx.scale(sc, sc);
    ctx.fillStyle = "#3cb371"; ctx.beginPath(); ctx.ellipse(side * 38, 0, 40, 15, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#1f7a44"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(side * 74, 0); ctx.stroke();
    ctx.restore();
  });
  if (g > 0.9) {
    const bl = easeOutBack((g - 0.9) / 0.1), [px, py] = stem(g);
    ctx.save(); ctx.translate(px, py - 4);
    for (let i = 0; i < 8; i++) { ctx.save(); ctx.rotate((i / 8) * TAU + T * 0.15); ctx.fillStyle = "#ff6fae"; ctx.beginPath(); ctx.ellipse(0, -26 * bl, 11 * bl, 22 * bl, 0, 0, TAU); ctx.fill(); ctx.restore(); }
    ctx.fillStyle = "#ffd84a"; ctx.beginPath(); ctx.arc(0, 0, 13 * bl, 0, TAU); ctx.fill();
    ctx.restore();
  }
  if (g > 0.45) {
    for (let i = 0; i < 9; i++) {
      const ph = (T * 0.25 + i / 9) % 1, [px, py] = stem(0.5);
      ctx.strokeStyle = `rgba(255,255,255,${Math.sin(ph * Math.PI) * 0.9})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(px + 40 + ph * 140 + 8 * Math.sin(ph * 10 + i), py - ph * 150, 5 + (i % 3), 0, TAU); ctx.stroke();
    }
  }
}

// 7) A lightbulb switches on, gears turn
function drawIdea({ t, T }) {
  vgrad([[0, "#120a2e"], [1, "#2a1060"]]);
  starfield(T, 60, 800);
  const on = easeOutCubic((t - 0.5) / 0.7) * (0.93 + 0.07 * Math.sin(T * 9)), bx = 640, by = 270;
  glow(bx, by, 330 * on + 1, "#ffd84a", 0.42 * on); glow(bx, by, 150, "#fff2a8", 0.35 * on);
  ctx.save(); ctx.translate(bx, by); ctx.rotate(T * 0.3); ctx.lineCap = "round";
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * TAU, r1 = 150 + 40 * Math.sin(T * 3 + i);
    ctx.strokeStyle = `rgba(255,226,102,${0.7 * on})`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 112, Math.sin(a) * 112); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); ctx.stroke();
  }
  ctx.restore();
  for (let i = 0; i < 3; i++) {
    const ph = (T * 0.4 + i / 3) % 1;
    ctx.strokeStyle = `rgba(253,224,71,${(1 - ph) * 0.35 * on})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(bx, by, 100 + ph * 230, 0, TAU); ctx.stroke();
  }
  ctx.fillStyle = "#9aa4b8"; rrect(bx - 38, by + 70, 76, 40, 8); ctx.fill();
  ctx.fillStyle = "#7b8499"; rrect(bx - 32, by + 106, 64, 16, 6); ctx.fill();
  ctx.fillStyle = "#636b80"; rrect(bx - 24, by + 122, 48, 12, 6); ctx.fill();
  const bg = ctx.createRadialGradient(bx - 20, by - 25, 8, bx, by, 92);
  bg.addColorStop(0, `rgba(255,250,215,${0.35 + 0.6 * on})`); bg.addColorStop(1, `rgba(255,214,90,${0.15 + 0.4 * on})`);
  ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(bx, by, 88, 0, TAU); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.65)"; ctx.lineWidth = 3; ctx.stroke();
  ctx.save();
  ctx.strokeStyle = on > 0.2 ? "#ffcf3a" : "#8a8fa3"; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.shadowColor = "#ffd84a"; ctx.shadowBlur = 16 * on * K;
  ctx.beginPath(); ctx.moveTo(bx - 22, by + 72); ctx.lineTo(bx - 22, by + 20); ctx.lineTo(bx - 10, by + 4); ctx.lineTo(bx, by + 24); ctx.lineTo(bx + 10, by + 4); ctx.lineTo(bx + 22, by + 20); ctx.lineTo(bx + 22, by + 72); ctx.stroke();
  ctx.restore();
  const gear = (x, y, r, teeth, rot, col) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < teeth * 2; i++) { const a = (i / (teeth * 2)) * TAU, rr = i % 2 ? r : r * 1.22; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#1c0f45"; ctx.beginPath(); ctx.arc(0, 0, r * 0.4, 0, TAU); ctx.fill();
    ctx.restore();
  };
  const ga = clamp01((t - 0.2) / 0.5);
  gear(350, 390, 62, 10, T * 0.6, rgba("#a78bfa", 0.6 * ga));
  gear(930, 390, 50, 9, -T * 0.75 + 0.2, rgba("#38bdf8", 0.55 * ga));
  gear(280, 470, 34, 8, -T * 1.1, rgba("#f472b6", 0.55 * ga));
  for (let i = 0; i < 10; i++) {
    const a = T * 0.7 + i * 0.63, r = 200 + 30 * Math.sin(T + i), x = bx + Math.cos(a) * r * 1.5, y = by + Math.sin(a) * r * 0.7, s = (3 + 2 * Math.sin(T * 3 + i)) * on;
    ctx.strokeStyle = `rgba(255,240,170,${0.8 * on})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - s * 2, y); ctx.lineTo(x + s * 2, y); ctx.moveTo(x, y - s * 2); ctx.lineTo(x, y + s * 2); ctx.stroke();
  }
}

// 8) Bars grow, a trend line climbs, a gauge fills
function drawChart({ t, T, th }) {
  vgrad([[0, "#08122b"], [1, "#12224f"]]);
  const x0 = 150, yBase = 500, yTop = 150;
  ctx.strokeStyle = "rgba(255,255,255,0.1)"; ctx.lineWidth = 1.5;
  for (let i = 0; i <= 5; i++) { const y = yBase - ((yBase - yTop) * i) / 5; ctx.beginPath(); ctx.moveTo(x0 - 20, y); ctx.lineTo(820, y); ctx.stroke(); }
  ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.beginPath(); ctx.moveTo(x0 - 20, yBase); ctx.lineTo(820, yBase); ctx.stroke();
  const v = [0.22, 0.3, 0.28, 0.42, 0.5, 0.6, 0.72, 0.9], bw = 56, gap = (650 - 8 * bw) / 7, tops = [];
  v.forEach((val, i) => {
    const gr = easeOutBack((t - 0.4 - i * 0.18) / 0.7), h = (yBase - yTop) * val * Math.max(0, gr), x = x0 + i * (bw + gap);
    tops.push([x + bw / 2, yBase - (yBase - yTop) * val]);
    if (h <= 1) return;
    const g = ctx.createLinearGradient(0, yBase - h, 0, yBase); g.addColorStop(0, th.accent); g.addColorStop(1, "#2563eb");
    ctx.fillStyle = g; rrect(x, yBase - h, bw, h, 8); ctx.fill();
  });
  const prog = clamp01((t - 0.8) / (8 * 0.18 + 0.7)) * (tops.length - 1);
  if (prog > 0) {
    ctx.save();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 4; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.shadowColor = "#7dd3fc"; ctx.shadowBlur = 14 * K;
    ctx.beginPath(); ctx.moveTo(tops[0][0], tops[0][1] - 24);
    const seg = Math.floor(prog);
    for (let i = 1; i <= seg; i++) ctx.lineTo(tops[i][0], tops[i][1] - 24);
    let hx = tops[seg][0], hy = tops[seg][1] - 24;
    if (seg < tops.length - 1) { const f = prog - seg; hx += (tops[seg + 1][0] - tops[seg][0]) * f; hy += (tops[seg + 1][1] - tops[seg][1]) * f; ctx.lineTo(hx, hy); }
    ctx.stroke();
    ctx.restore();
    glow(hx, hy, 22, "#ffffff", 0.8);
  }
  const gx = 1010, gy2 = 300, pct = 0.78 * easeOutCubic((t - 0.8) / 3);
  ctx.lineWidth = 24; ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.beginPath(); ctx.arc(gx, gy2, 100, 0, TAU); ctx.stroke();
  ctx.strokeStyle = th.accent; ctx.beginPath(); ctx.arc(gx, gy2, 100, -Math.PI / 2, -Math.PI / 2 + TAU * pct); ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.font = `bold 52px ${SANS}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(`${Math.round(pct * 100)}%`, gx, gy2 + 2);
  label("GROWTH", gx, gy2 + 100 + 38, clamp01((t - 0.8) / 0.5));
  for (let i = 0; i < 8; i++) {
    const ph = (T * 0.3 + i / 8) % 1;
    ctx.fillStyle = rgba(th.accent, Math.sin(ph * Math.PI) * 0.6);
    ctx.beginPath(); ctx.arc(gx - 100 + rnd(i + 40) * 200, gy2 + 150 - ph * 280, 3 + rnd(i) * 3, 0, TAU); ctx.fill();
  }
}

// 9) A network of connected points with data pulses
const NET_NODES = Array.from({ length: 24 }, (_, i) => i === 0 ? [640, 290] : [110 + rnd(i + 1000) * 1060, 110 + rnd(i + 1100) * 390]);
const NET_EDGES = (() => {
  const e = [];
  for (let i = 0; i < NET_NODES.length; i++) for (let j = i + 1; j < NET_NODES.length; j++) {
    if (Math.hypot(NET_NODES[i][0] - NET_NODES[j][0], NET_NODES[i][1] - NET_NODES[j][1]) < 235) e.push([i, j]);
  }
  NET_NODES.map((n, i) => [i, Math.hypot(n[0] - 640, n[1] - 290)]).sort((a, b) => a[1] - b[1]).slice(1, 6).forEach(([i]) => { if (!e.some(([a, b]) => a === 0 && b === i)) e.push([0, i]); });
  return e;
})();
function drawNetwork({ t, T, th }) {
  vgrad([[0, "#031a1f"], [1, "#062a36"]]);
  glow(640, 290, 380, "#22d3ee", 0.14);
  const pos = NET_NODES.map(([x, y], i) => [x + 7 * Math.sin(T * 0.8 + i), y + 7 * Math.cos(T * 0.7 + i * 1.3)]);
  NET_EDGES.forEach(([a, b], k) => {
    const al = clamp01((t - 0.3 - k * 0.04) / 0.4);
    if (al <= 0) return;
    ctx.strokeStyle = `rgba(103,232,249,${0.28 * al})`; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(pos[a][0], pos[a][1]); ctx.lineTo(pos[b][0], pos[b][1]); ctx.stroke();
    const ph = (T * 0.55 + rnd(k + 5)) % 1, fwd = k % 2 ? ph : 1 - ph;
    glow(pos[a][0] + (pos[b][0] - pos[a][0]) * fwd, pos[a][1] + (pos[b][1] - pos[a][1]) * fwd, 12, th.accent, 0.85 * al);
  });
  pos.forEach(([x, y], i) => {
    const s = easeOutBack((t - 0.2 - i * 0.05) / 0.4);
    if (s <= 0) return;
    const r = (i === 0 ? 20 : 7 + 2 * Math.sin(T * 2 + i)) * s;
    glow(x, y, r * 3.2, "#22d3ee", 0.3 * s);
    ctx.fillStyle = i === 0 ? th.accent : "#e6fcff"; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  });
  for (let i = 0; i < 3; i++) {
    const ph = (T * 0.45 + i / 3) % 1;
    ctx.strokeStyle = rgba("#22d3ee", (1 - ph) * 0.4); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(pos[0][0], pos[0][1], 24 + ph * 150, 0, TAU); ctx.stroke();
  }
}

// 10) Fallback: calm abstract motion
function drawAbstract({ T, th }) {
  for (let i = 0; i < 4; i++) {
    const ph = (T * 0.25 + i / 4) % 1;
    ctx.strokeStyle = rgba(th.fg, (1 - ph) * 0.25); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(LW / 2, 280, 40 + ph * 330, 0, TAU); ctx.stroke();
  }
  for (let i = 0; i < 6; i++) {
    const a = T * (0.35 + i * 0.07) + i * 1.1, r = 120 + i * 38;
    const x = LW / 2 + Math.cos(a) * r * 1.5, y = 280 + Math.sin(a) * r * 0.55;
    glow(x, y, 34, i % 2 ? th.accent : th.fg, 0.35);
    ctx.fillStyle = rgba(i % 2 ? th.accent : th.fg, 0.85); ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.fill();
  }
}

const stage = createStage({
  ctx, LW, LH, TAU, SANS, rgba, rrect, glow, clamp01, easeOutCubic, easeOutBack, easeInOut, rnd, sunAt, cloudAt,
  getK: () => K,
});
const DRAWERS = { story: (c) => stage.draw(c), prism: drawPrism, scatter: drawScatter, sky: drawSky, space: drawSpace, water: drawWater, plant: drawPlant, idea: drawIdea, chart: drawChart, network: drawNetwork, abstract: drawAbstract };

function speechWindow(seg) {
  const s = seg.scene;
  const narrLen = (s.title ? s.title.length + 2 : 0) + s.text.length || 1;
  const titleFrac = s.title ? (s.title.length + 1) / narrLen : 0;
  return [seg.lead + seg.dur * titleFrac, seg.lead + seg.dur * 0.98];
}

function drawAnimatedScene(seg, T, th) {
  const s = seg.scene;
  const t = T - seg.start, len = seg.end - seg.start;
  const alpha = easeOutCubic(t / 0.45) * (1 - easeInOut((t - (len - 0.35)) / 0.35));
  if (alpha <= 0.002) return;
  const u = clamp01((t - seg.lead) / seg.dur);
  const [ws, we] = speechWindow(seg);

  ctx.save();
  ctx.globalAlpha = alpha;
  const z = 1 + 0.035 * (t / len);
  ctx.translate(LW / 2, LH * 0.42); ctx.scale(z, z); ctx.translate(-LW / 2, -LH * 0.42);
  const fn = DRAWERS[motifOf(s)] || drawAbstract;
  ctx.save();
  try { fn({ t, T, u, th, s, dur: seg.dur }); }
  catch (e) { if (!drawAnimatedScene.warned) { drawAnimatedScene.warned = true; console.error("animation failed", e); } ctx.restore(); ctx.save(); drawAbstract({ T, th }); }
  ctx.restore();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  // headline
  if (s.title) {
    let sz = 46;
    ctx.font = `bold ${sz}px ${SANS}`;
    while (ctx.measureText(s.title).width > LW - 80 && sz > 28) { sz -= 2; ctx.font = `bold ${sz}px ${SANS}`; }
    const p = easeOutCubic((t - 0.1) / 0.6);
    const tw = ctx.measureText(s.title).width;
    ctx.save();
    ctx.globalAlpha *= p;
    ctx.fillStyle = "rgba(2,6,23,0.5)"; rrect(LW / 2 - tw / 2 - 26, 70 - (1 - p) * 20, tw + 52, 62, 31); ctx.fill();
    ctx.fillStyle = th.accent; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(s.title, LW / 2, 102 - (1 - p) * 20);
    ctx.restore();
  }
  // caption panel with word-by-word highlight
  if (s.text) {
    let L, font;
    for (const sz of [36, 32, 28, 25]) {
      font = `${sz}px ${SANS}`;
      L = layoutWords(s.text, font, 1020, Math.round(sz * 1.35), "center");
      if (L.lines.length <= 3) break;
    }
    const panelH = L.height + 34, rise = (1 - easeOutCubic((t - 0.3) / 0.5)) * 40, py = LH - 24 - panelH + rise;
    ctx.fillStyle = "rgba(2,6,23,0.6)"; rrect(100, py, 1080, panelH, 22); ctx.fill();
    ctx.fillStyle = th.accent; rrect(100, py + 16, 5, panelH - 32, 3); ctx.fill();
    ctx.shadowColor = "rgba(0,0,0,0.4)"; ctx.shadowBlur = 6 * K;
    drawWords(L, 130, py + 17, font, t, ws, we, th);
  }
  ctx.restore();
}


// ---------- AI pictures: camera moves, crossfades, subtitles ----------
function drawCam(img, cam, p) {
  const iw = img.width || img.naturalWidth, ih = img.height || img.naturalHeight;
  if (!iw || !ih) return;
  const base = Math.max(LW / iw, LH / ih);
  let z0 = 1.0, z1 = 1.13, px0 = 0, px1 = 0, py0 = 0, py1 = 0;
  switch (cam) {
    case "pull-out": z0 = 1.15; z1 = 1.0; break;
    case "pan-left": z0 = z1 = 1.14; px0 = 0.5; px1 = -0.5; break;
    case "pan-right": z0 = z1 = 1.14; px0 = -0.5; px1 = 0.5; break;
    case "tilt-up": z0 = z1 = 1.14; py0 = 0.5; py1 = -0.5; break;
    case "tilt-down": z0 = z1 = 1.14; py0 = -0.5; py1 = 0.5; break;
    case "still": z0 = 1.0; z1 = 1.04; break;
  }
  const e = easeInOut(clamp01(p)), z = z0 + (z1 - z0) * e;
  const w = iw * base * z, h = ih * base * z, sx = w - LW, sy = h - LH;
  const x = -sx / 2 + (px0 + (px1 - px0) * e) * sx, y = -sy / 2 + (py0 + (py1 - py0) * e) * sy;
  ctx.drawImage(img, x, y, w, h);
}

let parallax = null, parallaxTried = false;
function drawShotPic(shot, p, T) {
  if (fx().d3 && shot.depth) {
    if (!parallaxTried) { parallaxTried = true; try { parallax = createParallax(); } catch (e) { parallax = null; } }
    if (parallax) {
      try { const c = parallax.render(shot, shot.cam, p, T, Math.round(LW * K), Math.round(LH * K)); ctx.drawImage(c, 0, 0, LW, LH); return; }
      catch (e) { console.warn("3D camera failed, using flat camera", e); parallax = null; }
    }
  }
  drawCam(shot.img, shot.cam, p);
}

function drawShotScene(seg, T, th) {
  const s = seg.scene, t = T - seg.start, len = seg.end - seg.start;
  const alpha = easeOutCubic(t / 0.45) * (1 - easeInOut((t - (len - 0.35)) / 0.35));
  if (alpha <= 0.002) return;
  const [ws, we] = speechWindow(seg);
  const win = shotWindows(s), n = win.length;
  const bounds = win.map((w, i) => [i === 0 ? 0 : ws + (we - ws) * w.f0, i === n - 1 ? len : ws + (we - ws) * win[i + 1].f0]);
  let cur = 0;
  for (let i = 0; i < n; i++) if (t >= bounds[i][0]) cur = i;

  ctx.save();
  for (let i = Math.max(0, cur - 1); i <= cur; i++) {
    const [a, b] = bounds[i];
    const fade = i === 0 ? 1 : easeInOut((t - a) / 0.6);
    ctx.save();
    ctx.globalAlpha = alpha * fade;
    ctx.beginPath(); ctx.rect(0, 0, LW, LH); ctx.clip();
    drawShotPic(s.shots[i], (t - a) / Math.max(0.5, b - a + 0.6), T);
    ctx.restore();
  }
  ctx.globalAlpha = alpha;
  if (fx().amb) {
    const sh = s.shots[cur];
    if (!sh._fx) sh._fx = ambientKinds([sh.mood, sh.action, sh.loc, win[cur].line].join(" "));
    drawAmbient(ctx, sh._fx, T, LW, LH, cur * 13 + 5, 1);
  }
  const vg = ctx.createRadialGradient(LW / 2, LH / 2, LH * 0.45, LW / 2, LH / 2, LH * 1.0);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.38)");
  ctx.fillStyle = vg; ctx.fillRect(0, 0, LW, LH);
  const bg = ctx.createLinearGradient(0, LH * 0.58, 0, LH);
  bg.addColorStop(0, "rgba(0,0,0,0)"); bg.addColorStop(1, "rgba(0,0,0,0.7)");
  ctx.fillStyle = bg; ctx.fillRect(0, LH * 0.58, LW, LH * 0.42);

  // scene title, first moments only
  if (s.title) {
    const p = easeOutCubic((t - 0.1) / 0.6) * (1 - easeInOut((t - 2.6) / 0.6));
    if (p > 0.01) {
      let sz = 44; ctx.font = `bold ${sz}px ${SANS}`;
      while (ctx.measureText(s.title).width > LW - 80 && sz > 28) { sz -= 2; ctx.font = `bold ${sz}px ${SANS}`; }
      const tw = ctx.measureText(s.title).width;
      ctx.save(); ctx.globalAlpha = alpha * p;
      ctx.fillStyle = "rgba(2,6,23,0.55)"; rrect(LW / 2 - tw / 2 - 26, 56 - (1 - p) * 16, tw + 52, 60, 30); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(s.title, LW / 2, 87 - (1 - p) * 16);
      ctx.restore();
    }
  }
  // subtitles for the current shot, with word-by-word highlight
  const line = win[cur].line;
  if (line) {
    const sws = ws + (we - ws) * win[cur].f0, swe = ws + (we - ws) * win[cur].f1;
    let L, font;
    for (const sz of [36, 32, 28, 25]) {
      font = `${sz}px ${SANS}`;
      L = layoutWords(line, font, LW - 240, Math.round(sz * 1.35), "center");
      if (L.lines.length <= (isTall() ? 5 : 3)) break;
    }
    const since = t - (bounds[cur][0] > 0 ? bounds[cur][0] : 0.3);
    const bottom = isTall() ? 250 : 30; // vertical video: keep captions above the Reels / Shorts buttons
    const panelH = L.height + 30, rise = (1 - easeOutCubic(since / 0.45)) * 30, py = LH - bottom - panelH + rise;
    ctx.globalAlpha = alpha * easeOutCubic(since / 0.3);
    ctx.fillStyle = "rgba(2,6,23,0.55)"; rrect(90, py, LW - 180, panelH, 20); ctx.fill();
    ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 6 * K;
    drawWords(L, 120, py + 15, font, t, sws, swe, th);
  }
  ctx.restore();
}

function drawHud(T, idx, tl, th, minimal) {
  ctx.save();
  ctx.textBaseline = "middle"; ctx.textAlign = "left";
  if (!minimal) {
  ctx.font = `600 17px ${SANS}`; ctx.fillStyle = rgba(th.fg, 0.75);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "3px";
  ctx.fillText(`SCENE ${idx + 1} / ${tl.segs.length}`, 48, 44);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

  // equalizer that follows the voice
  const amp = ampAt(tl, T), n = 14, bw = 8, gp = 6, x0 = LW - 48 - (n * (bw + gp) - gp), cy = 44;
  ctx.fillStyle = rgba(th.accent, 0.85);
  for (let i = 0; i < n; i++) {
    const h = 6 + amp * 44 * (0.35 + 0.65 * Math.abs(Math.sin(T * 8 + i * 0.9)));
    rrect(x0 + i * (bw + gp), cy - h / 2, bw, h, 4); ctx.fill();
  }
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
  const shotMode = shotsReady(seg.scene);
  if (shotMode) drawShotScene(seg, T, th);
  else if (seg.scene.visual === "animation" && !isTall()) drawAnimatedScene(seg, T, th); // the cartoon engine is widescreen only
  else drawSceneContent(seg, T, th);

  // accent wipe between scenes
  const t = T - seg.start;
  if (idx > 0 && t < 0.5 && !shotMode) {
    const edge = -0.2 * LW + easeInOut(t / 0.5) * 1.4 * LW, w = 0.32 * LW;
    const lg = ctx.createLinearGradient(edge - w, 0, edge, 0);
    lg.addColorStop(0, rgba(th.accent, 0)); lg.addColorStop(0.75, rgba(th.accent, 0.3)); lg.addColorStop(1, rgba(th.accent, 0));
    ctx.fillStyle = lg; ctx.fillRect(edge - w, 0, w, LH);
  }
  drawHud(T, idx, tl, th, shotMode);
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
  const oldShots = new Map(scenes.map((o) => [o.title + "\u0000" + o.text, o.shots]));
  parsed.forEach((n) => { const o = oldShots.get(n.title + "\u0000" + n.text); if (o) n.shots = o; });
  scenes = parsed;
  viewT = null;
  $("scenesSection").hidden = false;
  $("studioSection").hidden = false;
  renderShots();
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
$("format").onchange = () => { applyQuality(); saveSoon(); redraw(); };

$("play").onclick = play;
$("stop").onclick = () => stop();

const clearBtn = $("clear");
if (clearBtn) {
  clearBtn.onclick = async () => {
    if (!confirm("Clear the saved script and voice-over?")) return;
    skipSave = true;
    try { localStorage.removeItem(STATE_KEY); } catch (e) {}
    await idbPrune(new Set());
    await idbPrune(new Set(), "img");
    try { localStorage.removeItem("s2v:bible:v1"); } catch (e) {}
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
    // The phone may have frozen the page while it was in the background: pick the voice-over up where it stopped.
    else if (voiceWanted) { $("status").textContent = "Welcome back: continuing the voice-over from where it stopped…"; generateVoice(); }
    redraw();
  }
});
window.addEventListener("pagehide", saveState);
window.addEventListener("pageshow", redraw);

applyQuality();
initStudio({
  getScenes: () => scenes,
  changed: (light) => { saveSoon(); if (!light) renderSceneList(); redraw(); },
  idbPut: (k, v) => idbPut(k, v, "img"),
  idbGet: (k) => idbGet(k, "img"),
});
restore().catch((e) => console.error("Restore failed", e));
