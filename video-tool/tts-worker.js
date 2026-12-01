// Runs the Kokoro voice model off the main thread so the page never freezes
// while a phone is busy generating speech.
import { KokoroTTS } from "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm";

let tts = null;

self.onmessage = async (e) => {
  const { type, id } = e.data;
  try {
    if (type === "load") {
      if (!tts) {
        tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
          dtype: "q8",
          device: "wasm",
          progress_callback: (p) =>
            self.postMessage({
              type: "progress",
              p: { status: p.status, loaded: p.loaded, total: p.total },
            }),
        });
      }
      self.postMessage({ type: "loaded", id });
    } else if (type === "generate") {
      const a = await tts.generate(e.data.text, { voice: e.data.voice });
      const audio = new Float32Array(a.audio); // copy, then transfer (no clone cost)
      self.postMessage({ type: "audio", id, audio, sr: a.sampling_rate }, [audio.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: "error", id, message: (err && err.message) || String(err) });
  }
};
