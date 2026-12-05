// Estimates a depth map for a picture, fully in the browser (free, nothing is uploaded).
// Model: Depth Anything V2 (small) via transformers.js. First use downloads ~100 MB, then it is cached by the browser.
let estimator = null, RawImageRef = null, device = "";

async function load() {
  const mod = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3/+esm");
  RawImageRef = mod.RawImage;
  const tries = [];
  if (self.navigator && self.navigator.gpu) tries.push(["webgpu", "fp32"]);
  tries.push(["wasm", "int8"], ["wasm", "fp32"]);
  let last;
  for (const [dev, dtype] of tries) {
    try {
      estimator = await mod.pipeline("depth-estimation", "onnx-community/depth-anything-v2-small", {
        device: dev, dtype,
        progress_callback: (p) => postMessage({ type: "progress", p }),
      });
      device = dev;
      return;
    } catch (e) { last = e; }
  }
  throw last;
}

onmessage = async (e) => {
  const m = e.data;
  if (m.type !== "depth") return;
  try {
    if (!estimator) await load();
    const url = URL.createObjectURL(m.blob);
    const out = await estimator(url);
    URL.revokeObjectURL(url);
    const d = out.depth; // grayscale RawImage, 0..255, brighter = closer
    const data = new Uint8Array(d.data);
    postMessage({ type: "depth", id: m.id, w: d.width, h: d.height, data, device }, [data.buffer]);
  } catch (err) {
    postMessage({ type: "error", id: m.id, message: String((err && err.message) || err) });
  }
};
