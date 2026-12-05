// 2.5D camera: moves a virtual camera "through" a picture using its depth map (WebGL), so near things shift against far things.
export function createParallax() {
  const c = document.createElement("canvas");
  c.width = 1280; c.height = 720;
  const gl = c.getContext("webgl", { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, "attribute vec2 p; varying vec2 uv; void main(){ uv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.0,1.0); }"));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float;
varying vec2 uv; uniform sampler2D img, dep; uniform vec2 cover, pan, off; uniform float zoom;
void main(){
  vec2 q = (uv - 0.5) * cover / zoom + 0.5 + pan;
  float d = texture2D(dep, q).r;
  vec2 q2 = q + off * (d - 0.5);
  float d2 = texture2D(dep, q2).r;
  vec2 q3 = q + off * (d2 - 0.5);
  gl_FragColor = vec4(texture2D(img, q3).rgb, 1.0);
}`));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  } catch (e) { console.warn("3D camera unavailable:", e); return null; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(prog, n);
  const u = { img: U("img"), dep: U("dep"), cover: U("cover"), pan: U("pan"), off: U("off"), zoom: U("zoom") };
  const cache = new WeakMap();

  function tex(unit, upload) {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    upload(); return t;
  }
  function texturesFor(shot) {
    let e = cache.get(shot);
    if (e && e.img === shot.img && e.depth === shot.depth) return e;
    if (e) { gl.deleteTexture(e.ti); gl.deleteTexture(e.td); }
    const ti = tex(0, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, shot.img));
    const td = tex(1, () => { gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, shot.depth.w, shot.depth.h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, shot.depth.data); });
    e = { img: shot.img, depth: shot.depth, ti, td, iw: shot.img.width || shot.img.naturalWidth, ih: shot.img.height || shot.img.naturalHeight };
    cache.set(shot, e); return e;
  }

  // draws one shot at progress p (0..1 of its own time) and time T, then returns the canvas to copy from
  return {
    canvas: c,
    render(shot, cam, p, T, W, H) {
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      gl.viewport(0, 0, W, H);
      const e = texturesFor(shot);
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2, k = Math.max(0, Math.min(1, ease));
      let z0 = 1.10, z1 = 1.26, px0 = 0, px1 = 0, py0 = 0, py1 = 0;
      switch (cam) {
        case "pull-out": z0 = 1.26; z1 = 1.10; break;
        case "pan-left": z0 = z1 = 1.2; px0 = 0.8; px1 = -0.8; break;
        case "pan-right": z0 = z1 = 1.2; px0 = -0.8; px1 = 0.8; break;
        case "tilt-up": z0 = z1 = 1.2; py0 = 0.8; py1 = -0.8; break;
        case "tilt-down": z0 = z1 = 1.2; py0 = -0.8; py1 = 0.8; break;
        case "still": z0 = 1.12; z1 = 1.16; break;
      }
      const zoom = z0 + (z1 - z0) * k;
      const ia = e.iw / e.ih, va = W / H;
      const cover = ia > va ? [va / ia, 1] : [1, ia / va];
      const mx = Math.max(0, (1 - cover[0] / zoom) / 2) * 0.85, my = Math.max(0, (1 - cover[1] / zoom) / 2) * 0.85;
      const lateral = (k - 0.5) * 0.06 + Math.sin(T * 0.6) * 0.008, vertical = Math.sin(T * 0.45) * 0.006;
      gl.uniform1i(u.img, 0); gl.uniform1i(u.dep, 1);
      gl.uniform2f(u.cover, cover[0], cover[1]); gl.uniform1f(u.zoom, zoom);
      gl.uniform2f(u.pan, (px0 + (px1 - px0) * k) * mx, (py0 + (py1 - py0) * k) * my);
      gl.uniform2f(u.off, lateral, vertical);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.ti);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, e.td);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return c;
    },
  };
}
