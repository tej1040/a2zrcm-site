// Free "AI backend" for Script to Video, running on Cloudflare Workers AI.
// Setup: see SETUP-GUIDE.md. In the dashboard add a Workers AI binding named AI.
// Optional variables: APP_TOKEN (a password), ALLOWED_ORIGIN (e.g. https://a2zrcm.co.in),
//                     CHAT_MODEL, IMAGE_MODEL, VISION_MODEL (override the defaults below).
// Telugu / Indian-language voice (optional): add a SECRET named SARVAM_KEY (your key from dashboard.sarvam.ai).

const DEFAULTS = {
  chat: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  image: "@cf/black-forest-labs/flux-1-schnell",
  vision: "@cf/llava-hf/llava-1.5-7b-hf",
};

const json = (obj, status, cors) => new Response(JSON.stringify(obj), { status: status || 200, headers: { "content-type": "application/json", ...cors } });

export default {
  async fetch(req, env) {
    const origin = req.headers.get("origin") || "";
    const allow = env.ALLOWED_ORIGIN ? (origin === env.ALLOWED_ORIGIN ? origin : env.ALLOWED_ORIGIN) : "*";
    const cors = { "access-control-allow-origin": allow, "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "POST, OPTIONS", "access-control-expose-headers": "x-neurons", vary: "origin" };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return json({ ok: true, service: "script-to-video-ai" }, 200, cors);
    if (env.APP_TOKEN && req.headers.get("authorization") !== "Bearer " + env.APP_TOKEN) return json({ error: "wrong password" }, 401, cors);
    const path = new URL(req.url).pathname;
    if (path !== "/tts" && !env.AI) return json({ error: "Workers AI binding named AI is missing" }, 500, cors);
    let body;
    try { body = await req.json(); } catch (e) { return json({ error: "bad request" }, 400, cors); }

    try {
      if (path === "/tts") {
        if (!env.SARVAM_KEY) return json({ error: "Telugu voice is not set up: add a secret named SARVAM_KEY to the Worker" }, 500, cors);
        const speaker = /^[a-z_0-9]{2,40}$/.test(body.speaker || "") ? body.speaker : "kavya";
        const r = await fetch("https://api.sarvam.ai/text-to-speech", {
          method: "POST", headers: { "content-type": "application/json", "api-subscription-key": env.SARVAM_KEY },
          body: JSON.stringify({ text: String(body.text || "").slice(0, 2500), language_code: body.lang || "te-IN", model: env.TTS_MODEL || "bulbul:v3", speaker, speech_sample_rate: 24000, output_audio_codec: "wav" }),
        });
        const t = await r.text();
        if (!r.ok) return json({ error: "Sarvam: " + t.slice(0, 300) }, r.status === 429 ? 429 : 502, cors);
        let b64 = ""; try { b64 = JSON.parse(t).audios[0]; } catch (e) { /* ignore */ }
        if (!b64) return json({ error: "Sarvam returned no audio" }, 502, cors);
        return new Response(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), { headers: { "content-type": "audio/wav", ...cors } });
      }
      if (path === "/chat") {
        const r = await env.AI.run(env.CHAT_MODEL || DEFAULTS.chat, {
          messages: body.messages, max_tokens: Math.min(body.max_tokens || 3500, 6000), temperature: body.temperature ?? 0.5,
        });
        const text = typeof r === "string" ? r : r.response ?? r.result?.response ?? r.choices?.[0]?.message?.content ?? "";
        const u = r.usage || r.result?.usage || {};
        const neurons = u.completion_tokens != null ? Math.round((u.prompt_tokens || 0) * 26668 / 1e6 + u.completion_tokens * 204805 / 1e6) : undefined;
        return json({ text: typeof text === "string" ? text : JSON.stringify(text), neurons }, 200, cors);
      }
      if (path === "/image") {
        // flux-1-schnell accepts ONLY prompt and steps (extra fields are rejected with error 5006).
        const input = { prompt: String(body.prompt || "").slice(0, 2048), steps: Math.min(body.steps || 4, 8) };
        // Other image models may accept more; set the variable IMAGE_PARAMS to "full" to also send seed/width/height.
        if (env.IMAGE_PARAMS === "full") { if (body.seed) input.seed = body.seed; if (body.width) input.width = body.width; if (body.height) input.height = body.height; }
        const r = await env.AI.run(env.IMAGE_MODEL || DEFAULTS.image, input);
        let bytes;
        if (r && r.image) bytes = Uint8Array.from(atob(r.image), (c) => c.charCodeAt(0));
        else if (r instanceof ReadableStream || r instanceof ArrayBuffer || ArrayBuffer.isView(r)) return new Response(r, { headers: { "content-type": "image/png", ...cors } });
        else return json({ error: "model returned no image" }, 502, cors);
        return new Response(bytes, { headers: { "content-type": "image/jpeg", "x-neurons": "58", ...cors } });
      }
      if (path === "/vision") {
        const b64 = String(body.image || "").split(",")[1] || "";
        const img = Array.from(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
        const r = await env.AI.run(env.VISION_MODEL || DEFAULTS.vision, { image: img, prompt: body.prompt || "Describe this person.", max_tokens: 512 });
        return json({ text: r.description || r.response || "" }, 200, cors);
      }
      return json({ error: "unknown path" }, 404, cors);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 502, cors);
    }
  },
};
