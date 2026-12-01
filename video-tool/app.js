// Script to Video — v2
// UI, script -> scenes, in-browser voice-over (in a Web Worker), canvas preview,
// and saved state so a reload / tab discard doesn't wipe your work.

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
const STATE_KEY = "s2v:state:v2";
const LOAD_TIMEOUT = 10 * 60 * 1000;   // model download + init
const GENERATE_TIMEOUT = 3 * 60 * 1000; // per scene

let scenes = [];      // { title, text, visual, audio?: Float32Array, sr?, duration?, sig? }
let playing = null;   // { stop() }
let generating = false;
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

async function restore() {
  let st = null;
  try { st = JSON.parse(localStorage.getItem(STATE_KEY) || "null"); } catch (e) {}
  if (!st) return;
  $("script").value = st.script || "";
  if (THEMES[st.theme]) $("theme").value = st.theme;
  if ([...$("voice").options].some((o) => o.value === st.voice)) $("voice").value = st.voice;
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
  const all = scenes.every(isFresh);
  $("status").textContent = all
    ? "Restored your last session."
    : "Restored your last session. Tap Generate to finish the voice-over (finished scenes are kept).";
  if (all) { $("previewSection").hidden = false; redraw(); }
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
    sel.onchange = (e) => { s.visual = e.target.value; saveSoon(); };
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

// Keep the phone screen on while generating (a locked screen suspends the page).
async function keepAwake() {
  try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request("screen"); } catch (e) {}
}
function releaseAwake() {
  try { if (wakeLock) wakeLock.release(); } catch (e) {}
  wakeLock = null;
}

async function generateVoice() {
  if (generating) return;
  generating = true;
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
    $("status").textContent = "Voice-over ready. Scroll down to preview.";
    renderSceneList();
    $("previewSection").hidden = false;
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

// ---------- Canvas drawing ----------
const canvas = $("stage");
const ctx = canvas.getContext("2d");

function wrapText(text, maxWidth) {
  const words = text.split(" "), lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function drawFrame(scene, t, dur) {
  const th = THEMES[$("theme").value];
  const W = canvas.width, H = canvas.height;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, th.bg[0]); g.addColorStop(1, th.bg[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // drifting circles for a little motion
  ctx.globalAlpha = 0.12; ctx.fillStyle = th.fg;
  for (let i = 0; i < 4; i++) {
    const x = (W * (i + 1) / 5 + t * 30 * (i % 2 ? 1 : -1) + W) % W;
    ctx.beginPath(); ctx.arc(x, H * (0.2 + i * 0.2), 90 + i * 25, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  const fade = Math.min(1, t / 0.5) * Math.min(1, (dur - t) / 0.4 + 0.01);
  const slide = (1 - Math.min(1, t / 0.6)) * 40;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.globalAlpha = Math.max(0, fade);

  let y = H / 2;
  if (scene.title) {
    ctx.fillStyle = th.accent; ctx.font = "bold 64px system-ui, sans-serif";
    ctx.fillText(scene.title, W / 2, H * 0.22 + slide);
    y = H * 0.5;
  }

  // typewriter reveal tied to audio progress
  const reveal = Math.min(1, t / Math.max(0.1, dur * 0.85));
  const shown = scene.text.slice(0, Math.ceil(scene.text.length * reveal));
  ctx.fillStyle = th.fg;

  if (scene.visual === "quote") {
    ctx.font = "italic 46px Georgia, serif";
    wrapText("\u201C" + shown + "\u201D", W * 0.72).forEach((l, i, a) =>
      ctx.fillText(l, W / 2, y + (i - (a.length - 1) / 2) * 62));
  } else if (scene.visual === "bullets") {
    ctx.textAlign = "left"; ctx.font = "40px system-ui, sans-serif";
    const parts = shown.match(/[^.!?]+[.!?]*/g) || [shown];
    let yy = y - parts.length * 35;
    parts.forEach((p) => {
      ctx.fillStyle = th.accent; ctx.fillText("\u25CF", W * 0.12, yy);
      ctx.fillStyle = th.fg;
      wrapText(p.trim(), W * 0.7).forEach((l) => { ctx.fillText(l, W * 0.17, yy); yy += 56; });
      yy += 12;
    });
  } else {
    ctx.font = "44px system-ui, sans-serif";
    wrapText(shown, W * 0.75).forEach((l, i, a) =>
      ctx.fillText(l, W / 2, y + (i - (a.length - 1) / 2) * 60));
  }
  ctx.globalAlpha = 1;
}

// A "poster" frame: text fully shown and fully faded in (the old t=0.01 frame was nearly invisible).
const posterT = (dur) => Math.min(dur, Math.max(0.6, dur - 0.5));

function redraw() {
  if ($("previewSection").hidden || playing || !scenes.length) return;
  const s = scenes[0];
  if (!isFresh(s)) return;
  drawFrame(s, posterT(s.duration), s.duration);
}

// ---------- Preview player ----------
async function play() {
  stop();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  try { ac.resume(); } catch (e) {} // iOS starts contexts suspended
  let cancelled = false;
  const me = {
    stop() {
      cancelled = true;
      try { ac.close().catch(() => {}); } catch (e) {}
    },
  };
  playing = me;

  for (const s of scenes) {
    if (cancelled) return;
    const buf = ac.createBuffer(1, s.audio.length, s.sr);
    buf.copyToChannel(s.audio, 0);
    const src = ac.createBufferSource();
    src.buffer = buf; src.connect(ac.destination);
    const start = ac.currentTime; src.start();
    await new Promise((resolve) => {
      const tick = () => {
        if (cancelled) return resolve();
        const t = ac.currentTime - start;
        if (t >= s.duration) return resolve();
        drawFrame(s, t, s.duration);
        requestAnimationFrame(tick);
      };
      tick();
    });
  }
  if (playing === me) { stop(); redraw(); }
}
function stop() { if (playing) { const p = playing; playing = null; p.stop(); } }

// ---------- Wire up ----------
$("sample").onclick = () => { $("script").value = SAMPLE; saveSoon(); };
$("script").addEventListener("input", saveSoon);

$("split").onclick = async () => {
  const parsed = parseScript($("script").value);
  if (!parsed.length) return alert("Paste a script first.");
  scenes = parsed;
  $("scenesSection").hidden = false;
  $("status").textContent = "";
  await attachCached(); // reuse voice-over for scenes that haven't changed
  renderSceneList();
  const all = scenes.every(isFresh);
  $("previewSection").hidden = !all;
  if (all) redraw();
  saveState();
};

$("generate").onclick = generateVoice;

$("voice").onchange = async () => {
  if (scenes.length) {
    await attachCached();
    renderSceneList();
    $("previewSection").hidden = !scenes.every(isFresh);
    redraw();
  }
  saveSoon();
};
$("theme").onchange = () => { saveSoon(); redraw(); };

$("play").onclick = () => {
  if (scenes.length && scenes.every(isFresh)) play();
  else alert("Generate the voice-over first.");
};
$("stop").onclick = stop;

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
  if (document.visibilityState === "hidden") saveState();
  else { if (generating) keepAwake(); redraw(); }
});
window.addEventListener("pagehide", saveState);
window.addEventListener("pageshow", redraw);

restore().catch((e) => console.error("Restore failed", e));
