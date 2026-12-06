// AI Studio: story bible (characters, places), shot planning, picture generation.
// Works with: a free Cloudflare Worker (recommended), any OpenAI-compatible API, Pollinations (keyless, slow) or an offline demo mode.

const CFG_KEY = "s2v:ai:v1";
const BIBLE_KEY = "s2v:bible:v1";
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const hash = (s) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export const STYLES = {
  cinematic: ["Cinematic live-action", "cinematic photorealistic film still, dramatic lighting, shallow depth of field, rich colour grading, 35mm lens, highly detailed"],
  glossy: ["Glossy 3D character animation (reel look)", "ultra-detailed glossy 3D animated film render, smooth stylized characters with big expressive eyes and clean skin shading, vivid saturated colours, soft studio lighting, crisp sharp clean background with clear details, shallow depth of field, premium feature-film 3D animation quality"],
  pixar: ["3D animated movie", "3D animated feature film style, soft global illumination, expressive characters, vibrant colours, highly detailed, polished render"],
  storybook: ["Storybook illustration", "hand-painted storybook illustration, warm gouache textures, gentle colours, whimsical, detailed backgrounds"],
  anime: ["Anime film", "high-quality anime film still, detailed background art, soft cel shading, cinematic lighting, painterly sky"],
  epic: ["Epic painting", "epic digital oil painting, concept art, volumetric light, intricate detail, museum quality, rich colours"],
  watercolor: ["Watercolour", "delicate watercolor painting, flowing washes, soft edges, paper texture, luminous colours"],
  miniature: ["Indian miniature art", "traditional Indian miniature painting style, fine line work, flat rich colours, gold leaf details, ornate borders omitted"],
};
const CAMS = ["push-in", "pull-out", "pan-left", "pan-right", "tilt-up", "tilt-down", "still"];
const DENSITY = { few: ["Fewer pictures (1 per ~9 s)", 9], normal: ["Normal (1 per ~6 s)", 6], more: ["More pictures (1 per ~4 s)", 4], lots: ["Lots: cinematic (1 per ~3 s, about 50 per 2½ min)", 3] };

const DEFAULT_CFG = {
  textMode: "worker", imageMode: "worker",
  workerUrl: "https://story-ai.tejeshbammidi-tb.workers.dev", token: "",
  tBase: "https://generativelanguage.googleapis.com/v1beta/openai", tKey: "", tModel: "gemini-2.5-flash",
  iBase: "https://api.openai.com/v1", iKey: "", iModel: "gpt-image-1", iSize: "1536x1024",
  style: "cinematic", styleExtra: "", density: "normal", fx3d: true, fxAmbient: true, lock: true,
};
let cfg = { ...DEFAULT_CFG };
let bible = { characters: [], locations: [] };
let deps = null;
let busy = false, stopFlag = false;

/* ------------------------------------------------------------------ text helpers */
export function sentencesOf(text) {
  return ((text || "").match(/[^.!?]+(?:[.!?]+["'”’)]*|$)/g) || []).map((s) => s.trim()).filter(Boolean);
}
// fractions (0..1 of the spoken text) at which each shot starts / ends
const winCache = new WeakMap();
export function shotWindows(scene) {
  const shots = scene.shots || [];
  const key = scene.text + "\u0000" + shots.map((s) => s.from).join(",");
  const c = winCache.get(scene);
  if (c && c.key === key) return c.v;
  const text = scene.text || "", sents = sentencesOf(text), L = Math.max(1, text.length);
  const offs = []; let pos = 0;
  for (const s of sents) { const i = text.indexOf(s, pos); offs.push(i < 0 ? pos : i); pos = (i < 0 ? pos : i) + s.length; }
  const v = shots.map((sh, i) => {
    const a = clamp((sh.from || 1) - 1, 0, Math.max(0, sents.length - 1));
    const nextFrom = i + 1 < shots.length ? clamp((shots[i + 1].from || a + 2) - 1, a + 1, sents.length) : sents.length;
    const f0 = i === 0 ? 0 : (offs[a] ?? 0) / L;
    const f1 = i + 1 < shots.length ? (offs[nextFrom] ?? L) / L : 1;
    return { f0, f1: Math.max(f1, f0 + 0.02), line: sents.slice(a, nextFrom).join(" ") };
  });
  winCache.set(scene, { key, v });
  return v;
}
export function shotsReady(scene) {
  return scene.visual === "animation" && !!(scene.shots && scene.shots.length) && scene.shots.every((s) => s.img);
}
export function setFormat(f) { cfg.format = f; }
export const fx = () => ({ d3: !!cfg.fx3d, amb: !!cfg.fxAmbient });
export const serializeShots = (scene) => (scene.shots || []).map(({ from, chars, loc, shot, action, mood, cam, prompt, custom, seed, key, dirty }) => ({ from, chars, loc, shot, action, mood, cam, prompt, custom: !!custom, seed, key: key || null, dirty: !!dirty }));
export function reviveShots(raw) {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((s) => s && typeof s.prompt === "string").map((s) => ({
    from: Number(s.from) || 1, chars: Array.isArray(s.chars) ? s.chars.map(String) : [], loc: String(s.loc || ""), shot: String(s.shot || ""), action: String(s.action || ""),
    mood: String(s.mood || ""), cam: CAMS.includes(s.cam) ? s.cam : "push-in", prompt: s.prompt, custom: !!s.custom, seed: Number(s.seed) || 1, key: s.key || null, dirty: !!s.dirty,
  }));
}
async function toBitmap(blob) {
  if (typeof createImageBitmap === "function") { try { return await createImageBitmap(blob); } catch (e) { /* fall through */ } }
  return await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = URL.createObjectURL(blob); });
}
async function setShotImage(shot, blob, key) {
  const bmp = await toBitmap(blob);
  if (shot.url) URL.revokeObjectURL(shot.url);
  shot.img = bmp; shot.blob = blob; shot.url = URL.createObjectURL(blob); shot.key = key; shot.dirty = false; shot.err = ""; shot.depth = null; shot._fx = null;
  deps.idbPut(key, blob);
}
export async function attachImages(scenes) {
  for (const s of scenes) for (const sh of s.shots || []) {
    if (sh.img || !sh.key) continue;
    try { const b = await deps.idbGet(sh.key); if (b) { const bmp = await toBitmap(b); sh.img = bmp; sh.blob = b; sh.url = URL.createObjectURL(b); const d = await deps.idbGet(sh.key + ":d"); if (d && d.data) sh.depth = d; } } catch (e) { /* ignore */ }
  }
  renderShots();
}
export function pictureNote(scene) {
  if (!scene.shots || !scene.shots.length) return "";
  const n = scene.shots.filter((s) => s.img).length;
  const d = scene.shots.filter((s) => s.depth).length;
  return `AI pictures: ${n}/${scene.shots.length} ready` + (cfg.fx3d && n ? ` · 3D depth ${d}/${n}` : "");
}


/* ------------------------------------------------------------------ free-allowance meter (an ESTIMATE) */
const USAGE_KEY = "s2v:usage:v1";
const DAILY_FREE = 10000;          // Cloudflare Workers AI free neurons per day
const IMG_NEURONS = 58;            // FLUX schnell, 1024x1024, 4 steps (about)
const utcDay = () => new Date().toISOString().slice(0, 10);
function readUsage() { try { const u = JSON.parse(localStorage.getItem(USAGE_KEY) || "null"); if (u && u.day === utcDay()) return u; } catch (e) { /* ignore */ } return { day: utcDay(), n: 0, pics: 0, calls: 0 }; }
function addUsage(n, kind) {
  if (!(n > 0)) return;
  const u = readUsage(); u.n += n; if (kind === "img") u.pics++; else u.calls++;
  try { localStorage.setItem(USAGE_KEY, JSON.stringify(u)); } catch (e) { /* ignore */ }
  renderQuota();
}
const chatNeurons = (messages, out) => Math.round((JSON.stringify(messages).length / 3.6) * 26668 / 1e6 + (out.length / 3.6) * 204805 / 1e6);
function renderQuota(extra) {
  const box = $("aiQuota"); if (!box) return;
  if (cfg.textMode !== "worker" && cfg.imageMode !== "worker") { box.innerHTML = "The free-allowance meter only applies to the Cloudflare Worker option."; return; }
  const u = readUsage(), left = Math.max(0, DAILY_FREE - u.n), pct = Math.min(100, Math.round((u.n / DAILY_FREE) * 100));
  const now = new Date(), reset = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1), mins = Math.max(0, Math.round((reset - now.getTime()) / 60000));
  box.innerHTML = `<div class="qtop"><b>Free AI left today: ≈ ${left.toLocaleString()} of ${DAILY_FREE.toLocaleString()}</b><span>≈ ${Math.floor(left / IMG_NEURONS)} more pictures</span></div>
    <div class="qbar"><i style="width:${pct}%" class="${pct > 85 ? "hot" : ""}"></i></div>
    <div class="qnote">Used here today: ${u.n.toLocaleString()} (${u.pics} pictures, ${u.calls} text calls). Resets in ${Math.floor(mins / 60)}h ${mins % 60}m (00:00 UTC = 5:30 am India).${extra ? " " + extra : ""}
    <br>This is an estimate counted by this browser only. The exact figure is in Cloudflare → Workers AI. <a href="#" id="aiQuotaReset">Reset count</a></div>`;
  const r = $("aiQuotaReset"); if (r) r.onclick = (e) => { e.preventDefault(); try { localStorage.removeItem(USAGE_KEY); } catch (er) { /* ignore */ } renderQuota(); };
}
export function neuronEstimate(pictures) { return pictures * IMG_NEURONS; }
function warnIfShort(pictures) {
  if (cfg.imageMode !== "worker") return;
  const need = pictures * IMG_NEURONS, left = DAILY_FREE - readUsage().n;
  renderQuota(`This run needs ≈ ${need.toLocaleString()}${need > left ? " — more than is left, so the later pictures may fail until tomorrow. Press Stop and continue then, or use fewer pictures." : "."}`);
}

/* ------------------------------------------------------------------ cloud voice (Telugu etc., through your Worker) */
export async function cloudSpeak(text, speaker) {
  if (!cfg.workerUrl) throw new Error("Paste your Worker address first (section 3).");
  const chunks = []; let cur = "";
  for (const sent of String(text).split(/(?<=[.!?।॥])\s+/)) {
    if ((cur + " " + sent).length > 1800 && cur) { chunks.push(cur); cur = sent; } else cur = cur ? cur + " " + sent : sent;
  }
  if (cur) chunks.push(cur);
  const parts = [];
  for (const c of chunks) {
    const r = await http(wUrl() + "/tts", { method: "POST", headers: wHead(), body: JSON.stringify({ text: c, lang: "te-IN", speaker }) }, "Telugu voice", 3);
    parts.push(await r.arrayBuffer());
  }
  return parts;
}

/* ------------------------------------------------------------------ network */
async function http(url, init, label, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, init);
      if (r.ok) return r;
      const body = await r.text().catch(() => "");
      if ([402, 429, 500, 502, 503, 504, 524].includes(r.status) && i < tries - 1) {
        const ra = Number(r.headers.get("retry-after")) || 8 * (i + 1);
        await sleep(Math.min(ra, 60) * 1000); continue;
      }
      const err = new Error(`${label}: HTTP ${r.status} ${body.slice(0, 200)}`); err.status = r.status; err.body = body; throw err;
    } catch (e) {
      last = e;
      if (e instanceof TypeError && i < tries - 1) { await sleep(2000 * (i + 1)); continue; }
      if (e instanceof TypeError) throw new Error(`${label}: could not reach the server (wrong address, blocked by the browser, or offline).`);
      throw e;
    }
  }
  throw last;
}
const wUrl = () => cfg.workerUrl.replace(/\/+$/, "");
const wHead = () => ({ "content-type": "application/json", ...(cfg.token ? { authorization: "Bearer " + cfg.token } : {}) });

async function chat(messages, { maxTokens = 3500, temperature = 0.5 } = {}) {
  const m = cfg.textMode;
  if (m === "demo") throw new Error("demo mode has no text AI");
  if (m === "worker") {
    if (!cfg.workerUrl) throw new Error("Paste your Worker address first.");
    const r = await http(wUrl() + "/chat", { method: "POST", headers: wHead(), body: JSON.stringify({ messages, max_tokens: maxTokens, temperature }) }, "Story brain");
    const j = await r.json(); if (!j.text) throw new Error("Story brain returned nothing."); addUsage(typeof j.neurons === "number" ? j.neurons : chatNeurons(messages, j.text), "chat"); return j.text;
  }
  if (m === "pollinations") {
    const r = await http("https://text.pollinations.ai/openai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "openai", messages, temperature }) }, "Story brain");
    const j = await r.json(); return j.choices?.[0]?.message?.content || "";
  }
  const base = cfg.tBase.replace(/\/+$/, "");
  const headers = { "content-type": "application/json", authorization: "Bearer " + cfg.tKey };
  const body = { model: cfg.tModel, messages, temperature, max_tokens: maxTokens };
  try {
    const r = await http(base + "/chat/completions", { method: "POST", headers, body: JSON.stringify(body) }, "Story brain");
    const j = await r.json(); return j.choices?.[0]?.message?.content || "";
  } catch (e) {
    if (e.status === 400 && /max_completion_tokens|temperature/.test(e.body || "")) {
      delete body.max_tokens; delete body.temperature; body.max_completion_tokens = maxTokens;
      const r = await http(base + "/chat/completions", { method: "POST", headers, body: JSON.stringify(body) }, "Story brain");
      const j = await r.json(); return j.choices?.[0]?.message?.content || "";
    }
    throw e;
  }
}
function parseJSON(txt) {
  if (!txt) throw new Error("empty answer");
  let s = String(txt).replace(/```(?:json)?/gi, "");
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("no JSON in answer");
  s = s.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) { return JSON.parse(s.replace(/,\s*([}\]])/g, "$1")); }
}
async function chatJSON(messages, opts) {
  let last;
  for (let i = 0; i < 2; i++) {
    try { return parseJSON(await chat(messages, opts)); } catch (e) { last = e; if (/reach|HTTP 4(01|03)|Paste/.test(e.message)) throw e; }
  }
  throw last;
}

let lastPoll = 0;
async function makeImage(prompt, seed) {
  const m = cfg.imageMode;
  if (m === "demo") return await demoImage(prompt, seed);
  if (m === "worker") {
    if (!cfg.workerUrl) throw new Error("Paste your Worker address first.");
    const r = await http(wUrl() + "/image", { method: "POST", headers: wHead(), body: JSON.stringify({ prompt, seed, width: 1344, height: 768 }) }, "Picture maker");
    const nh = Number(r.headers.get("x-neurons")); addUsage(nh > 0 ? nh : IMG_NEURONS, "img");
    return await r.blob();
  }
  if (m === "pollinations") {
    const wait = lastPoll + 47000 - Date.now(); if (wait > 0) await sleep(wait);
    lastPoll = Date.now();
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 1400))}?width=1280&height=720&seed=${seed}&nologo=true`;
    const r = await http(url, {}, "Picture maker", 3);
    const b = await r.blob(); if (!/^image\//.test(b.type)) throw new Error("Picture maker did not return a picture."); return b;
  }
  const base = cfg.iBase.replace(/\/+$/, "");
  const body = { model: cfg.iModel, prompt, size: cfg.iSize, n: 1 };
  if (/dall-e/i.test(cfg.iModel)) body.response_format = "b64_json";
  const r = await http(base + "/images/generations", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + cfg.iKey }, body: JSON.stringify(body) }, "Picture maker");
  const j = await r.json(); const d = j.data?.[0];
  if (d?.b64_json) { const bin = atob(d.b64_json), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Blob([u8], { type: "image/png" }); }
  if (d?.url) { const rr = await http(d.url, {}, "Picture download", 2); return await rr.blob(); }
  throw new Error("Picture maker returned no picture.");
}
async function describePhoto(dataUrl) {
  const q = "Describe this person for an illustrator so they can be redrawn consistently: apparent age, skin tone, face shape, hair (colour, length, style), eyes, facial hair, build, clothing with colours and fabrics, jewellery and accessories. One compact paragraph, no names.";
  if (cfg.textMode === "worker") {
    const r = await http(wUrl() + "/vision", { method: "POST", headers: wHead(), body: JSON.stringify({ image: dataUrl, prompt: q }) }, "Photo reader");
    return (await r.json()).text || "";
  }
  if (cfg.textMode === "demo") throw new Error("Connect a text AI that can read pictures first (Worker or an OpenAI-compatible service).");
  const base = cfg.textMode === "pollinations" ? "https://text.pollinations.ai/openai" : cfg.tBase.replace(/\/+$/, "") + "/chat/completions";
  const r = await http(base, { method: "POST", headers: { "content-type": "application/json", ...(cfg.textMode === "openai" ? { authorization: "Bearer " + cfg.tKey } : {}) }, body: JSON.stringify({ model: cfg.textMode === "openai" ? cfg.tModel : "openai", messages: [{ role: "user", content: [{ type: "text", text: q }, { type: "image_url", image_url: { url: dataUrl } }] }] }) }, "Photo reader");
  return (await r.json()).choices?.[0]?.message?.content || "";
}

// Offline placeholder pictures, so the whole pipeline can be tried without any account.
async function demoImage(prompt, seed) {
  const c = document.createElement("canvas"); c.width = 1280; c.height = 720; const g = c.getContext("2d");
  const h = (seed * 47) % 360, night = /moon|night|dark/i.test(prompt);
  const sky = g.createLinearGradient(0, 0, 0, 720); sky.addColorStop(0, night ? "#0b1030" : `hsl(${h},70%,62%)`); sky.addColorStop(1, night ? "#2a3470" : `hsl(${(h + 40) % 360},80%,82%)`);
  g.fillStyle = sky; g.fillRect(0, 0, 1280, 720);
  g.fillStyle = night ? "#f4f1e0" : "#fff3b0"; g.beginPath(); g.arc(200 + (seed * 131) % 800, 150, 54, 0, 7); g.fill();
  for (let k = 0; k < 3; k++) { g.fillStyle = `hsl(${(h + 120) % 360},35%,${night ? 14 + k * 5 : 30 + k * 10}%)`; g.beginPath(); g.moveTo(0, 720); for (let x = 0; x <= 1280; x += 80) g.lineTo(x, 470 + k * 70 + Math.sin(x * 0.01 + seed + k) * 50); g.lineTo(1280, 720); g.fill(); }
  g.fillStyle = "rgba(0,0,0,0.5)"; g.fillRect(0, 0, 1280, 56); g.fillStyle = "#fff"; g.font = "bold 24px sans-serif"; g.fillText("DEMO PICTURE (connect a picture AI for real art)", 24, 36);
  return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.9));
}

/* ------------------------------------------------------------------ planning */
const styleText = () => (STYLES[cfg.style] ? STYLES[cfg.style][1] : STYLES.cinematic[1]) + (cfg.styleExtra ? ", " + cfg.styleExtra : "");
const SYS_BIBLE = `You are the art director of an animated story video. Read the script and return ONLY one JSON object, no commentary:
{"characters":[{"name":"...","look":"..."}],"locations":[{"name":"...","look":"..."}]}
Rules:
- "look" is ONE self-contained visual description (40-90 words) that will be pasted into every picture prompt, so the same person/place is drawn consistently: age, skin tone, face, hair, eyes, build, EXACT clothing with colours and fabrics, jewellery, accessories, held objects, animals, distinctive marks. Never write "as before".
- Copy every appearance detail the script states, exactly (skin tone, clothes, colours, weapons, animals, jewellery). Fill missing details with tasteful, period-appropriate choices that fit the story, and keep them fixed.
- Include every named or recurring character (max 8) and every distinct place (max 8: setting, architecture, lighting, season, key objects, background landmarks).
- Describe appearance only, not actions or story.
- The script may be in any language (Telugu, Hindi, ...). ALWAYS write names' looks and all descriptions in English; keep character names as written.`;
const LOCK_BIBLE = `
CONTINUITY MODE (important): every character keeps ONE fixed outfit, hairstyle, hair colour, skin tone and accessories for the WHOLE film, even across scenes, so the same person is drawn identically every time. Start each look with the most identifying features first (hair colour and style, skin tone, outfit colours). Use at most 4 places, and prefer fewer: reuse the same place for several scenes when the story allows, and describe its fixed layout, wall and furniture colours, windows, lighting and key objects so every picture of it matches.`;
const LOCK_SHOTS = `
CONTINUITY MODE: stay inside the scene's single location, use only characters from the list (never invent new ones), keep each person's outfit unchanged, and vary only pose, expression, camera angle and action.`;
const SYS_SHOTS = `You are a film director planning shots for an animated story video. The script may be in any language; write every field you return (except the quoted spoken line, if any) in English. Return ONLY one JSON object, no commentary:
{"shots":[{"from":1,"chars":["Name"],"loc":"Location name","shot":"wide establishing shot","action":"what is visibly happening, concrete and drawable","mood":"light, time of day, atmosphere","cam":"push-in"}]}
Rules:
- Make exactly the requested number of shots (fewer only if the scene has fewer sentences). "from" is the 1-based number of the first sentence that the shot illustrates; shots go in story order and "from" strictly increases, the first shot has from=1.
- "chars" uses names from the character list exactly, only for people visible in that shot. "loc" uses a name from the location list.
- "shot" varies (wide, medium, close-up, over-the-shoulder, low angle, aerial, detail). "action" describes a single frozen moment: poses, expressions, objects, what the camera sees. No dialogue, no text on screen.
- "cam" is one of: push-in, pull-out, pan-left, pan-right, tilt-up, tilt-down, still.`;

function heuristicShots(scene, n) {
  const sents = sentencesOf(scene.text), out = [];
  n = clamp(n, 1, Math.max(1, sents.length));
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * sents.length) / n) + 1;
    const line = sents[from - 1] || scene.title || "";
    out.push({ from, chars: [], loc: "", shot: ["wide establishing shot", "medium shot", "close-up", "wide shot"][i % 4], action: line, mood: "", cam: CAMS[i % 4] });
  }
  return out;
}
function wantShots(scene) {
  const words = ((scene.title || "") + " " + (scene.text || "")).split(/\s+/).length;
  const secs = words / 2.6, per = DENSITY[cfg.density]?.[1] || 6;
  return clamp(Math.round(secs / per), 1, per <= 3 ? 14 : 6);
}
const findBy = (list, name) => list.find((x) => x.name.trim().toLowerCase() === String(name || "").trim().toLowerCase());
export function buildPrompt(shot) {
  const chars = (shot.chars || []).map((n) => findBy(bible.characters, n)).filter(Boolean);
  const loc = findBy(bible.locations, shot.loc);
  const cap = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const tail = (cfg.format === "tall" ? "vertical 9:16 portrait composition, subject centered and fully in frame" : "16:9 widescreen composition") + ", no text, no captions, no watermark";
  for (const n of [360, 260, 170]) {
    const parts = cfg.lock ? [
      // continuity: the fixed place and the fixed people come first, where the picture AI pays most attention
      loc ? `Setting (identical in every picture): ${cap(loc.look, n)}` : shot.loc,
      chars.map((c) => `${c.name} (identical design, same outfit): ${cap(c.look, n)}`).join("; "),
      `${shot.shot}: ${shot.action}`, shot.mood, styleText(),
      "same character design and same room in every frame, consistent", tail,
    ] : [
      styleText(), shot.shot, shot.action,
      chars.map((c) => `${c.name}: ${cap(c.look, n)}`).join("; "),
      loc ? `Setting: ${cap(loc.look, n)}` : shot.loc, shot.mood, tail,
    ];
    const p = parts.filter(Boolean).join(". ");
    if (p.length <= 1900 || n === 170) return cap(p, 1950);
  }
}
function newShot(raw, i, scene) {
  const sh = {
    from: clamp(parseInt(raw.from, 10) || 1, 1, Math.max(1, sentencesOf(scene.text).length)),
    chars: Array.isArray(raw.chars) ? raw.chars.map(String) : [], loc: String(raw.loc || ""), shot: String(raw.shot || ""), action: String(raw.action || ""),
    mood: String(raw.mood || ""), cam: CAMS.includes(raw.cam) ? raw.cam : CAMS[i % 4], custom: false, seed: 1000 + hash(scene.title + scene.text) % 9000 + i * 7, key: null, dirty: false,
  };
  sh.prompt = buildPrompt(sh);
  return sh;
}

async function planStory() {
  const scenes = deps.getScenes();
  if (!scenes.length) return setStatus("Split your script into scenes first.");
  if (busy) return;
  busy = true; stopFlag = false; setBusy(true);
  try {
    const full = scenes.map((s, i) => `SCENE ${i + 1}${s.title ? " — " + s.title : ""}\n${s.text}`).join("\n\n");
    let usedAI = cfg.textMode !== "demo";
    if (usedAI) {
      setStatus("Reading your whole script and designing characters and places…");
      try {
        const j = await chatJSON([{ role: "system", content: SYS_BIBLE + (cfg.lock ? LOCK_BIBLE : "") + `\nVisual style of the film: ${styleText()}.` }, { role: "user", content: full }], { maxTokens: 3000, temperature: 0.4 });
        bible.characters = (j.characters || []).filter((c) => c && c.name && c.look).slice(0, 8).map((c) => ({ name: String(c.name), look: String(c.look), photo: "" }));
        bible.locations = (j.locations || []).filter((c) => c && c.name && c.look).slice(0, 8).map((c) => ({ name: String(c.name), look: String(c.look) }));
      } catch (e) { usedAI = false; setStatus("The text AI failed (" + e.message + "). Using a simple plan instead, you can still edit everything."); await sleep(1500); }
    }
    if (!usedAI) {
      bible.characters = bible.characters.length ? bible.characters : guessNames(scenes).map((n) => ({ name: n, look: "", photo: "" }));
      bible.locations = bible.locations.length ? bible.locations : [];
    }
    renderBible(); saveBible();
    const charList = bible.characters.map((c) => c.name).join(", ") || "(none)", locList = bible.locations.map((c) => c.name).join(", ") || "(none)";
    for (let i = 0; i < scenes.length; i++) {
      if (stopFlag) break;
      const s = scenes[i], n = wantShots(s), sents = sentencesOf(s.text);
      setStatus(`Planning camera shots… scene ${i + 1} of ${scenes.length}`); setBar((i + 1) / scenes.length);
      let raws = null;
      if (usedAI) {
        try {
          const msg = `Characters: ${charList}\nLocations: ${locList}\nRequested number of shots: ${Math.min(n, sents.length)}\nSCENE ${i + 1}${s.title ? " — " + s.title : ""}\n` + sents.map((x, k) => `[${k + 1}] ${x}`).join("\n");
          const j = await chatJSON([{ role: "system", content: SYS_SHOTS + (cfg.lock ? LOCK_SHOTS : "") }, { role: "user", content: msg }], { maxTokens: 3000, temperature: 0.6 });
          if (Array.isArray(j.shots) && j.shots.length) raws = j.shots;
        } catch (e) { console.warn("shot planning failed for scene", i + 1, e); }
      }
      if (!raws) raws = heuristicShots(s, n);
      raws[0].from = 1;
      let prev = 0; raws = raws.filter((r) => { const f = parseInt(r.from, 10) || prev + 1; if (f <= prev) return false; prev = f; return true; });
      const old = s.shots || [];
      s.shots = raws.slice(0, 6).map((r, k) => { const sh = newShot(r, k, s); const o = old[k]; if (o && o.custom) { sh.prompt = o.prompt; sh.custom = true; } return sh; });
    }
    deps.changed(); renderShots();
    setStatus(stopFlag ? "Stopped." : "Story planned. Check the characters and shots below (edit anything), then press “2. Paint all pictures”.");
  } catch (e) { console.error(e); setStatus("Error: " + e.message); }
  finally { busy = false; setBusy(false); setBar(0); }
}
function guessNames(scenes) {
  const text = scenes.map((s) => s.text).join(" "), counts = new Map();
  for (const m of text.matchAll(/(?<![.!?]\s)(?<!^)\b([A-Z][a-z]{2,})\b/g)) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  const skip = new Set("The This That There Their They But And Under Behind Years People From Because Without One Two Colourful Taj".split(" "));
  return [...counts].filter(([n, c]) => c >= 2 && !skip.has(n)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n);
}

/* ------------------------------------------------------------------ painting */
async function paintShots(list, label) {
  if (busy) return;
  busy = true; stopFlag = false; setBusy(true);
  let done = 0, failed = 0;
  const conc = cfg.imageMode === "pollinations" ? 1 : cfg.imageMode === "demo" ? 3 : 2;
  const queue = list.slice();
  const work = async () => {
    while (queue.length && !stopFlag) {
      const { scene, shot } = queue.shift();
      if (!shot.custom) shot.prompt = buildPrompt(shot);
      shot.busy = true; renderShots();
      try {
        const blob = await makeImage(shot.prompt, shot.seed);
        await setShotImage(shot, blob, "img:" + hash(shot.prompt + "|" + shot.seed + "|" + cfg.imageMode + cfg.iModel) + ":" + Date.now().toString(36));
      } catch (e) { failed++; shot.err = e.message; console.warn(e); }
      shot.busy = false; done++;
      setStatus(`${label} ${done} of ${list.length}${failed ? ` (${failed} failed, tap Regenerate on them)` : ""}…`); setBar(done / list.length);
      renderShots(); deps.changed(true);
    }
  };
  try {
    await Promise.all(Array.from({ length: conc }, work));
    setStatus(stopFlag ? "Stopped. Finished pictures are kept." : failed ? `Done, but ${failed} picture(s) failed: ${list.find((x) => x.shot.err)?.shot.err}` : "All pictures ready. Generate the voice-over (section 2) if you have not yet, then preview.");
  } finally { busy = false; setBusy(false); setBar(0); deps.changed(); renderShots(); }
  if (!stopFlag) await addDepth(allShots());
}
function allShots(onlyMissing) {
  const out = [];
  for (const scene of deps.getScenes()) for (const shot of scene.shots || []) {
    if (onlyMissing && shot.img && !shot.dirty) continue;
    out.push({ scene, shot });
  }
  return out;
}


/* ------------------------------------------------------------------ 3D depth (free, in the browser) */
let dw = null, dId = 1, depthBroken = false;
const dPending = new Map();
function getDepthWorker() {
  if (dw) return dw;
  dw = new Worker("depth-worker.js?v=7", { type: "module" });
  dw.onmessage = (e) => {
    const m = e.data;
    if (m.type === "progress") {
      const p = m.p || {};
      if (p.status === "progress" && p.total > 5e6) setStatus(`Downloading the 3D depth model (first time only)… ${Math.round((p.loaded / p.total) * 100)}%`);
      return;
    }
    const h = dPending.get(m.id); if (!h) return; dPending.delete(m.id);
    if (m.type === "depth") h.res(m); else h.rej(new Error(m.message || "depth failed"));
  };
  dw.onerror = () => { for (const h of dPending.values()) h.rej(new Error("the depth worker could not start")); dPending.clear(); dw = null; };
  return dw;
}
function estimateDepth(blob) {
  return new Promise((res, rej) => {
    const id = dId++; dPending.set(id, { res, rej });
    try { getDepthWorker().postMessage({ type: "depth", id, blob }); } catch (e) { dPending.delete(id); return rej(e); }
    setTimeout(() => { if (dPending.has(id)) { dPending.delete(id); rej(new Error("depth took too long")); } }, 8 * 60 * 1000);
  });
}
// Fallback when the depth model cannot run: ground is near, sky is far, centre slightly nearer.
function fakeDepth() {
  const w = 320, h = 180, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = 0.12 + 0.62 * Math.pow(y / h, 1.3) + 0.2 * (1 - Math.min(1, Math.hypot((x - w / 2) / (w / 2), (y - h * 0.6) / (h * 0.7))));
    data[y * w + x] = Math.round(255 * clamp(v, 0, 1));
  }
  return { w, h, data };
}
let depthRunning = false;
async function addDepth(list) {
  if (!cfg.fx3d || depthRunning) return;
  const todo = list.filter(({ shot }) => shot.img && !shot.depth && shot.key);
  if (!todo.length) return;
  depthRunning = true; setBusy(true);
  let done = 0, fake = 0;
  try {
    for (const { shot } of todo) {
      if (stopFlag) break;
      let d = null;
      try { d = await deps.idbGet(shot.key + ":d"); } catch (e) { /* ignore */ }
      if (!d && !depthBroken) {
        try {
          setStatus(`Preparing 3D depth… ${done + 1} of ${todo.length}${done === 0 ? " (the first one can take a minute while the model loads)" : ""}`);
          const r = await estimateDepth(shot.blob);
          d = { w: r.w, h: r.h, data: r.data };
        } catch (e) { depthBroken = true; console.warn("depth model failed", e); setStatus("The depth model could not run on this device (" + e.message + "). Using a simple depth guess instead."); await sleep(1200); }
      }
      if (!d) { d = fakeDepth(); fake++; }
      shot.depth = d; deps.idbPut(shot.key + ":d", d);
      done++; setBar(done / todo.length); deps.changed(true);
    }
    setStatus(fake ? `3D camera ready (simple depth on ${fake} picture${fake > 1 ? "s" : ""}).` : "3D camera ready.");
  } finally { depthRunning = false; setBusy(false); setBar(0); renderShots(); deps.changed(); }
}

/* ------------------------------------------------------------------ UI */
function setStatus(t) { const e = $("aiStatus"); if (e) e.textContent = t; }
function setBar(v) { const b = $("aiBar"); if (!b) return; b.hidden = !v; b.value = v || 0; }
function setBusy(on) {
  for (const id of ["aiPlan", "aiGen", "aiTest"]) { const e = $(id); if (e) e.disabled = on; }
  const st = $("aiStop"); if (st) st.hidden = !on;
}
function saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) { /* ignore */ } }
function saveBible() { try { localStorage.setItem(BIBLE_KEY, JSON.stringify({ characters: bible.characters.map((c) => ({ name: c.name, look: c.look, photo: c.photo || "" })), locations: bible.locations })); } catch (e) { /* ignore */ } }

const MODES = { demo: "Offline demo (no AI)", worker: "My free Cloudflare Worker (recommended)", openai: "OpenAI-compatible service (key)", pollinations: "Pollinations (no key, very slow)" };
function renderFields() {
  const box = $("aiFields"); if (!box) return;
  const f = (k, label, ph, type = "text") => `<label>${label}<input data-k="${k}" type="${type}" value="${esc(cfg[k])}" placeholder="${esc(ph || "")}" autocomplete="off"></label>`;
  let h = "";
  if (cfg.textMode === "worker" || cfg.imageMode === "worker") h += `<div class="row">${f("workerUrl", "Worker address", "https://your-worker.your-name.workers.dev")}${f("token", "Worker password (optional)", "", "password")}</div>`;
  if (cfg.textMode === "openai") h += `<div class="row">${f("tBase", "Text AI base address", "https://…/v1")}${f("tModel", "Text model", "")}${f("tKey", "Text AI key", "", "password")}</div>`;
  if (cfg.imageMode === "openai") h += `<div class="row">${f("iBase", "Picture AI base address", "https://…/v1")}${f("iModel", "Picture model", "")}${f("iSize", "Size", "1536x1024")}${f("iKey", "Picture AI key", "", "password")}</div>`;
  if (cfg.imageMode === "pollinations") h += `<p class="hint">Pollinations allows about one picture every 45 seconds, so 30 pictures take 25+ minutes. Fine for a test, too slow for real work.</p>`;
  box.innerHTML = h;
  box.querySelectorAll("input").forEach((i) => { i.oninput = () => { cfg[i.dataset.k] = i.value.trim(); saveCfg(); }; });
}
function renderBible() {
  const box = $("aiBible"); if (!box) return;
  const card = (kind, it, i, withPhoto) => `<div class="bcard" data-kind="${kind}" data-i="${i}">
      <div class="bhead"><input class="bname" value="${esc(it.name)}" placeholder="${kind === "c" ? "Character name" : "Place name"}">
      ${withPhoto ? `<label class="photo ghostlike">${it.photo ? `<img src="${esc(it.photo)}" alt="">` : "＋ photo"}<input type="file" accept="image/*" hidden></label>` : ""}
      <button class="ghost small" data-act="del">✕</button></div>
      <textarea class="blook" rows="3" placeholder="Describe exactly how it looks: skin tone, clothes, colours, jewellery, objects…">${esc(it.look)}</textarea></div>`;
  box.innerHTML = `<h3>Characters <small>(edit freely: these exact words go into every picture)</small></h3>${bible.characters.map((c, i) => card("c", c, i, true)).join("")}<button class="ghost small" id="addChar">＋ Add character</button>
    <h3>Places</h3>${bible.locations.map((c, i) => card("l", c, i, false)).join("")}<button class="ghost small" id="addLoc">＋ Add place</button>`;
  box.querySelectorAll(".bcard").forEach((el) => {
    const list = el.dataset.kind === "c" ? bible.characters : bible.locations, it = list[+el.dataset.i];
    el.querySelector(".bname").oninput = (e) => { it.name = e.target.value; saveBible(); };
    el.querySelector(".blook").oninput = (e) => { it.look = e.target.value; saveBible(); };
    el.querySelector('[data-act="del"]').onclick = () => { list.splice(+el.dataset.i, 1); saveBible(); renderBible(); };
    const file = el.querySelector('input[type=file]');
    if (file) file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      try {
        const url = await shrink(f, 640); it.photo = await shrink(f, 96);
        setStatus("Reading the photo…"); const d = await describePhoto(url);
        if (d) { it.look = (it.look ? it.look + " " : "") + d.trim(); setStatus("Photo described and added to this character. Check the text."); } else setStatus("Could not read the photo; describe the character in words.");
      } catch (e) { setStatus("Photo: " + e.message); }
      saveBible(); renderBible();
    };
  });
  $("addChar").onclick = () => { bible.characters.push({ name: "New character", look: "", photo: "" }); renderBible(); };
  $("addLoc").onclick = () => { bible.locations.push({ name: "New place", look: "" }); renderBible(); };
}
function shrink(file, max) {
  return new Promise((res, rej) => {
    const im = new Image(), u = URL.createObjectURL(file);
    im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", 0.8)); };
    im.onerror = () => rej(new Error("could not open that picture")); im.src = u;
  });
}
export function renderShots() {
  const box = $("aiShots"); if (!box) return;
  const scenes = deps.getScenes();
  box.innerHTML = scenes.map((s, si) => !(s.shots && s.shots.length) ? "" : `<h3>Scene ${si + 1}${s.title ? " — " + esc(s.title) : ""}</h3><div class="shots">${s.shots.map((sh, k) => `
    <div class="shot" data-s="${si}" data-k="${k}">
      <div class="thumb">${sh.url ? `<img src="${esc(sh.url)}" alt="">` : `<span>${sh.busy ? "painting…" : "no picture yet"}</span>`}${sh.busy ? '<i class="spin"></i>' : ""}</div>
      <textarea rows="4">${esc(sh.prompt)}</textarea>
      ${sh.err ? `<div class="err">${esc(sh.err.slice(0, 160))}</div>` : sh.dirty ? '<div class="hint">Prompt changed, regenerate to update</div>' : ""}
      <div class="srow"><select>${CAMS.map((c) => `<option ${c === sh.cam ? "selected" : ""}>${c}</option>`).join("")}</select>
      <button class="ghost small" data-act="re">↻</button><label class="ghost small up">⬆<input type="file" accept="image/*" hidden></label></div>
    </div>`).join("")}</div>`).join("");
  box.querySelectorAll(".shot").forEach((el) => {
    const scene = scenes[+el.dataset.s], sh = scene.shots[+el.dataset.k];
    el.querySelector("textarea").oninput = (e) => { sh.prompt = e.target.value; sh.custom = true; sh.dirty = true; deps.changed(true); };
    el.querySelector("select").onchange = (e) => { sh.cam = e.target.value; deps.changed(); };
    el.querySelector('[data-act="re"]').onclick = () => { if (busy) return; sh.seed = 1 + Math.floor(Math.random() * 99999); paintShots([{ scene, shot: sh }], "Painting"); };
    el.querySelector(".up input").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; await setShotImage(sh, f, "up:" + hash(f.name + f.size) + ":" + Date.now().toString(36)); sh.custom = true; deps.changed(); renderShots(); };
  });
}

export function initStudio(d) {
  deps = d;
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(CFG_KEY) || "{}")); } catch (e) { /* ignore */ }
  if (!cfg.workerUrl) cfg.workerUrl = DEFAULT_CFG.workerUrl;           // address is built in; the password is typed once and remembered by the browser
  if (!cfg.migrated7) { cfg.migrated7 = true; if (cfg.textMode === "demo") cfg.textMode = "worker"; if (cfg.imageMode === "demo") cfg.imageMode = "worker"; saveCfg(); }
  try { const b = JSON.parse(localStorage.getItem(BIBLE_KEY) || "null"); if (b) bible = { characters: b.characters || [], locations: b.locations || [] }; } catch (e) { /* ignore */ }
  const fill = (id, entries, key) => { const sel = $(id); sel.innerHTML = Object.entries(entries).map(([k, v]) => `<option value="${k}">${Array.isArray(v) ? v[0] : v}</option>`).join(""); sel.value = cfg[key]; sel.onchange = () => { cfg[key] = sel.value; saveCfg(); renderFields(); renderQuota(); }; };
  fill("aiTextMode", MODES, "textMode"); fill("aiImageMode", MODES, "imageMode");
  fill("aiStyle", STYLES, "style"); fill("aiDensity", DENSITY, "density");
  $("aiStyleExtra").value = cfg.styleExtra; $("aiStyleExtra").oninput = (e) => { cfg.styleExtra = e.target.value; saveCfg(); };
  renderFields(); renderBible(); renderQuota();
  const cl = $("aiLock"); if (cl) { cl.checked = !!cfg.lock; cl.onchange = () => { cfg.lock = cl.checked; saveCfg(); }; }
  const c3 = $("fx3d"), ca = $("fxAmbient");
  c3.checked = !!cfg.fx3d; ca.checked = !!cfg.fxAmbient;
  c3.onchange = () => { cfg.fx3d = c3.checked; saveCfg(); deps.changed(true); if (cfg.fx3d && !busy) addDepth(allShots()); };
  ca.onchange = () => { cfg.fxAmbient = ca.checked; saveCfg(); deps.changed(true); };
  $("aiPlan").onclick = planStory;
  $("aiGen").onclick = () => { if (!allShots().length) return setStatus("Press “1. Plan story with AI” first."); const l = allShots(true); if (!l.length) return setStatus("All pictures are already painted. Use ↻ on a picture to redo it."); warnIfShort(l.length); paintShots(l, "Painting"); };
  $("aiStop").onclick = () => { stopFlag = true; setStatus("Stopping after the current picture…"); };
  $("aiTest").onclick = async () => {
    if (busy) return; setBusy(true);
    try {
      setStatus("Testing the story brain…");
      if (cfg.textMode !== "demo") { const a = await chat([{ role: "user", content: "Reply with exactly: OK" }], { maxTokens: 20, temperature: 0 }); setStatus("Story brain answered: " + a.trim().slice(0, 40) + ". Testing the picture maker…"); }
      const b = await makeImage("a red apple on a wooden table, studio light", 7);
      const u = URL.createObjectURL(b); $("aiStatus").innerHTML = `Connection works. Test picture: <img src="${u}" style="height:60px;vertical-align:middle;border-radius:6px">`;
    } catch (e) { setStatus("Test failed: " + e.message); }
    finally { setBusy(false); }
  };
  renderShots();
}
