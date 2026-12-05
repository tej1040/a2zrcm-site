// Ambient life over a picture: drifting mist, fireflies, petals, rain, snow, embers, light rays, sparkles. All procedural, picked from the shot's words.
const TAU = Math.PI * 2;
const fract = (x) => x - Math.floor(x);
const rnd = (i) => fract(Math.sin(i * 12.9898 + 4.1414) * 43758.5453);

export function ambientKinds(text) {
  const t = (text || "").toLowerCase(), out = [];
  const add = (k, re) => { if (re.test(t) && !out.includes(k)) out.push(k); };
  add("rain", /\b(rain|storm|drizzle|monsoon|thunder)/);
  add("snow", /\b(snow|winter|frost|blizzard)/);
  add("embers", /\b(fire|flame|torch|ember|battle|lava|candle|burning|war)\b/);
  add("petals", /\b(flower|petal|blossom|garden|spring|wedding|rose|jasmine|lotus)/);
  add("fireflies", /\b(moon|night|star|lantern|firefl|dusk|evening|twilight|midnight)/);
  add("rays", /\b(sun|morning|golden|dawn|sunrise|sunset|temple|forest|palace|hall)/);
  add("mist", /\b(river|mist|fog|mountain|lake|water|sea|ocean|fountain|dew|cloud)/);
  add("sparkles", /\b(magic|love|glow|sparkl|divine|heaven|spirit|dream|romantic|miracle|blessing)/);
  if (!out.length) out.push("dust");
  return out.slice(0, 2);
}

export function drawAmbient(ctx, kinds, T, W, H, seed, alpha) {
  if (alpha <= 0.01) return;
  ctx.save();
  for (const k of kinds) {
    switch (k) {
      case "mist": {
        for (let i = 0; i < 4; i++) {
          const x = ((T * (6 + i * 3) + i * 400 + seed * 37) % (W + 800)) - 400, y = H * (0.5 + 0.12 * i) + Math.sin(T * 0.3 + i) * 14, r = 380 + i * 70;
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, `rgba(235,240,255,${0.16 * alpha})`); g.addColorStop(1, "rgba(235,240,255,0)");
          ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
        break;
      }
      case "rays": {
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 4; i++) {
          const x0 = W * (0.1 + i * 0.25) + Math.sin(T * 0.25 + i * 2) * 50, a = (0.05 + 0.04 * Math.sin(T * 0.5 + i * 1.7)) * alpha;
          const g = ctx.createLinearGradient(x0, 0, x0 + 260, H);
          g.addColorStop(0, `rgba(255,236,170,${a * 1.6})`); g.addColorStop(1, "rgba(255,236,170,0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + 120, 0); ctx.lineTo(x0 + 520, H); ctx.lineTo(x0 + 240, H); ctx.closePath(); ctx.fill();
        }
        break;
      }
      case "rain": {
        ctx.strokeStyle = `rgba(200,215,235,${0.4 * alpha})`; ctx.lineWidth = 1.6; ctx.beginPath();
        for (let i = 0; i < 110; i++) {
          const x = (rnd(i + seed) * (W + 200) - 100 + T * 60) % (W + 200) - 100, y = ((rnd(i * 3 + seed) * H + T * (700 + 300 * rnd(i))) % (H + 60)) - 30;
          ctx.moveTo(x, y); ctx.lineTo(x - 10, y + 26);
        }
        ctx.stroke(); break;
      }
      case "snow": {
        ctx.fillStyle = `rgba(255,255,255,${0.8 * alpha})`;
        for (let i = 0; i < 90; i++) {
          const x = (rnd(i + seed) * W + Math.sin(T * 0.8 + i) * 30 + W) % W, y = (rnd(i * 5 + seed) * H + T * (50 + 60 * rnd(i + 9))) % H, r = 1.8 + 3 * rnd(i + 3);
          ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
        }
        break;
      }
      case "petals": {
        for (let i = 0; i < 26; i++) {
          const x = ((rnd(i + seed) * W + T * (30 + 25 * rnd(i + 2)) + Math.sin(T * 0.9 + i) * 40) % (W + 100)) - 50, y = (rnd(i * 7 + seed) * H + T * (40 + 30 * rnd(i + 5))) % (H + 40) - 20, s = 5 + 5 * rnd(i + 8);
          ctx.save(); ctx.translate(x, y); ctx.rotate(T * (0.8 + rnd(i)) + i); ctx.fillStyle = i % 3 ? `rgba(255,190,205,${0.85 * alpha})` : `rgba(255,235,240,${0.85 * alpha})`;
          ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.55, 0, 0, TAU); ctx.fill(); ctx.restore();
        }
        break;
      }
      case "embers": {
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 50; i++) {
          const x = (rnd(i + seed) * W + Math.sin(T * 1.2 + i) * 24 + W) % W, y = H - ((rnd(i * 3 + seed) * H + T * (60 + 90 * rnd(i + 4))) % H), a = (0.35 + 0.5 * Math.sin(T * 5 + i)) * alpha;
          ctx.fillStyle = `rgba(255,${130 + 80 * rnd(i)},40,${Math.max(0, a)})`; ctx.beginPath(); ctx.arc(x, y, 1.6 + 2.4 * rnd(i + 6), 0, TAU); ctx.fill();
        }
        break;
      }
      case "fireflies": {
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 34; i++) {
          const x = (rnd(i + seed) * W + Math.sin(T * 0.5 + i * 3) * 70 + W) % W, y = (rnd(i * 9 + seed) * H * 0.85 + Math.cos(T * 0.4 + i * 2) * 50 + H) % H;
          const a = (0.5 + 0.5 * Math.sin(T * 2 + i * 5)) * alpha, r = 14 + 10 * rnd(i + 1);
          const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,245,170,${a * 0.9})`); g.addColorStop(0.25, `rgba(255,225,120,${a * 0.35})`); g.addColorStop(1, "rgba(255,225,120,0)");
          ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
        break;
      }
      case "sparkles": {
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 22; i++) {
          const x = rnd(i + seed) * W, y = rnd(i * 4 + seed) * H, ph = (T * 0.7 + rnd(i + 2) * 5) % 3, a = Math.max(0, Math.sin(ph * Math.PI / 1.5)) * alpha, s = 6 + 10 * rnd(i + 7);
          if (a <= 0.02) continue;
          ctx.fillStyle = `rgba(255,248,210,${a})`; ctx.beginPath();
          ctx.moveTo(x, y - s); ctx.quadraticCurveTo(x, y, x + s, y); ctx.quadraticCurveTo(x, y, x, y + s); ctx.quadraticCurveTo(x, y, x - s, y); ctx.quadraticCurveTo(x, y, x, y - s); ctx.fill();
        }
        break;
      }
      default: { // dust motes in the light
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 40; i++) {
          const x = (rnd(i + seed) * W + T * (8 + 10 * rnd(i)) + Math.sin(T * 0.5 + i) * 20) % W, y = (rnd(i * 5 + seed) * H - T * (6 + 8 * rnd(i + 2)) + H * 3) % H;
          ctx.fillStyle = `rgba(255,248,225,${(0.15 + 0.25 * rnd(i + 4)) * alpha})`; ctx.beginPath(); ctx.arc(x, y, 1.2 + 2 * rnd(i + 8), 0, TAU); ctx.fill();
        }
      }
    }
  }
  ctx.restore();
}
