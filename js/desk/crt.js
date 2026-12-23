/* ============================================================
   CRT monitor. Two stages:
   1) "signal": project picture + interface, composed into a small texture (only when something changes);
      the room is lit by this same texture, so every project tints the desk differently
   2) "tube": scanlines, phosphor mask, RGB shift, barrel, vignette — in the material of CRT_Screen
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { CRT, FEATURED } from './config.js';

const [RW, RH] = CRT.res;
const QUAD = 'varying vec2 v; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
const F = (px, w = 600) => `${w} ${px}px Manrope, system-ui, sans-serif`;

/** clickable areas in the screen's own pixels, origin top-left */
export const ZONES = {
  project_previous: [0, 210, 150, 348], project_next: [RW - 150, 210, 150, 348], project_open: [RW - 336, RH - 142, 300, 110],
};

export function createCRT(renderer, projects, U, { reduced }) {
  /* featured cases first, then everything else on the site, straight from js/data.js */
  const byId = new Map(projects.map(p => [p.id, p]));
  const list = [...FEATURED.filter(f => byId.has(f.id)).map(f => ({ ...byId.get(f.id), cover: f.img })), ...projects.filter(p => !FEATURED.some(f => f.id === p.id)).map(p => ({ ...p, cover: p.images[0] }))];

  const signal = new T.WebGLRenderTarget(RW, RH, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, depthBuffer: false });
  U.uScrTex.value = signal.texture;

  const canvas = document.createElement('canvas'); canvas.width = RW; canvas.height = RH; const g = canvas.getContext('2d');
  const ui = new T.CanvasTexture(canvas); ui.colorSpace = T.SRGBColorSpace; ui.generateMipmaps = false; ui.minFilter = T.LinearFilter;

  const S = {
    a: { value: null }, b: { value: null }, aA: { value: 1.5 }, aB: { value: 1.5 }, mixv: { value: 1 }, ui: { value: ui }, open: { value: new T.Vector2(0, 0) }, boost: { value: 1 }, gain: { value: CRT.brightness }, contrast: { value: CRT.contrast }, uiA: { value: 1 },
  };
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: S, vertexShader: QUAD, fragmentShader: /* glsl */`
      varying vec2 v; uniform sampler2D a, b, ui; uniform float aA, aB, mixv, boost, gain, contrast, uiA; uniform vec2 open;
      vec3 cover(sampler2D t, float asp, vec2 p){ float s = asp / (4. / 3.); vec2 k = s > 1. ? vec2(1. / s, 1.) : vec2(1., s); return texture2D(t, (p - .5) * k + .5).rgb; }
      void main(){
        vec2 p = (v - .5) / max(open, vec2(.0015)) + .5;
        if (min(p.x, p.y) < 0. || max(p.x, p.y) > 1.) { gl_FragColor = vec4(0., 0., 0., 1.); return; }
        vec3 c = mix(cover(a, aA, p), cover(b, aB, p), mixv);
        c = pow(max(c, 0.), vec3(contrast)) * gain;
        float shade = smoothstep(.36, 0., p.y) * .80 + smoothstep(.84, 1., p.y) * .50; c *= 1. - shade;
        vec4 o = texture2D(ui, p); c = mix(c, o.rgb * 1.25, o.a * uiA);
        float flat_ = smoothstep(.30, .0, open.y); c = mix(c, vec3(1.0, .97, .90) * 2.2, flat_) * boost;
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  const cam = new T.Camera(), sc = new T.Scene(); sc.add(quad); quad.frustumCulled = false;

  const M = {
    t: U.uScrTex, k: { value: CRT.barrel }, lines: { value: CRT.scanlines }, scan: { value: CRT.scanline }, shift: { value: CRT.rgbShift / RW }, mask: { value: CRT.mask }, vig: { value: CRT.vignette },
    flick: { value: reduced ? 0 : CRT.flicker }, lift: { value: CRT.bloomLift }, time: U.uTime, tear: { value: 0 }, on: { value: 0 },
  };
  const material = new T.ShaderMaterial({
    uniforms: M, vertexShader: 'varying vec2 v; void main(){ v = vec2(uv.x, 1. - uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */`
      varying vec2 v; uniform sampler2D t; uniform float k, lines, scan, shift, mask, vig, flick, lift, time, tear, on;
      float h(float n){ return fract(sin(n * 127.1) * 43758.5453); }
      void main(){
        vec2 q = v - .5; float r2 = dot(q, q); vec2 p = .5 + q * (1. - k + k * 4. * r2);
        float line = floor(p.y * lines), T = floor(time * 24.);
        float j = tear * (h(line * .37 + T) - .5) * .10 * step(.45, h(floor(p.y * 14.) + T)); p.x += j; p.y += tear * .02 * sin(time * 60.);
        vec2 e = fwidth(p) * 1.2 + .0012; vec2 in_ = smoothstep(vec2(0.), e, p) * smoothstep(vec2(0.), e, 1. - p);
        float s = shift * (1. + tear * 7.);
        vec3 c = vec3(texture2D(t, p + vec2(s, 0.)).r, texture2D(t, p).g, texture2D(t, p - vec2(s, 0.)).b);
        c += textureLod(t, p, 4.).rgb * lift + textureLod(t, p, 6.).rgb * lift * .6;
        float fl = fwidth(p.y * lines), fm = fwidth(p.x * lines * 1.6);
        float a = 1. - smoothstep(.30, .75, fl), b = 1. - smoothstep(.22, .60, fm);
        c *= 1. - scan * mix(.5, .5 + .5 * cos(6.2832 * p.y * lines), a) * (1. + a);
        vec3 tri = .5 + .5 * cos(6.2832 * (p.x * lines * 1.6 + vec3(0., .333, .667))); c *= mix(vec3(1. - mask * .5), 1. - mask * 1.6 * (1. - tri), b);
        c *= 1. - vig * smoothstep(.10, .52, r2);
        c *= 1. + flick * (h(T) - .5) + flick * .8 * sin((p.y + time * .11) * 6.2832);
        c += tear * .22 * h(line + T * 3.1 + floor(p.x * 90.)) * on;
        vec3 glassy = vec3(.0052, .0056, .0064);                                  // phosphor is a grey powder, never truly black
        gl_FragColor = vec4(max(c, 0.) * in_.x * in_.y + glassy, 1.);
      }`,
  });

  /* ---- pictures */
  const tl = new T.TextureLoader(), cache = new Map(); let dirty = true;
  const black = new T.DataTexture(new Uint8Array([6, 6, 8, 255]), 1, 1); black.needsUpdate = true; S.a.value = S.b.value = black;
  const load = i => {
    const p = list[(i + list.length) % list.length];
    if (!cache.has(p.cover)) cache.set(p.cover, new Promise(res => tl.load(`img/${p.cover}_t.webp`, t => { t.colorSpace = T.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = T.LinearFilter; res(t); }, undefined, () => res(null))));
    return cache.get(p.cover);
  };

  /* ---- interface */
  let idx = 0, hover = null, guest = null;
  function draw() {
    const p = guest || list[idx]; g.clearRect(0, 0, RW, RH); g.textBaseline = 'alphabetic';
    const ink = a => `rgba(243,239,232,${a})`;
    g.fillStyle = ink(.96); g.font = F(30, 600); g.letterSpacing = '2px'; g.textAlign = 'left'; g.fillText(guest ? 'LIVE' : `${String(idx + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`, 52, 74);
    g.textAlign = 'right'; g.fillText(guest ? 'YOUR SKETCH' : 'PROJECTS', RW - 50, 74); g.letterSpacing = '0px';
    for (const [k, x, s] of [['project_previous', 62, 1], ['project_next', RW - 62, -1]]) {
      const on = hover === k; g.lineWidth = on ? 8 : 6; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = on ? '#ffd9a6' : ink(.95);
      const o = on ? -6 * s : 0; g.beginPath(); g.moveTo(x + 13 * s + o, RH / 2 - 30); g.lineTo(x - 13 * s + o, RH / 2); g.lineTo(x + 13 * s + o, RH / 2 + 30); g.stroke();
    }
    g.textAlign = 'left'; let px = 50; do { g.font = F(px, 700); px -= 2; } while (g.measureText(p.title).width > RW - 420 && px > 30);
    g.fillStyle = ink(1); g.fillText(p.title, 50, RH - 92);
    g.font = F(25, 500); g.fillStyle = ink(.72); g.fillText((p.tags || []).join('  ·  '), 52, RH - 52);
    if (guest) { ui.needsUpdate = true; dirty = true; return; }
    const on = hover === 'project_open', [x, y, w, h] = [RW - 268, RH - 118, 218, 66];
    g.beginPath(); g.roundRect(x, y, w, h, 33); g.fillStyle = on ? '#ffd9a6' : ink(.14); g.fill(); g.lineWidth = 2.5; g.strokeStyle = on ? '#ffd9a6' : ink(.7); g.stroke();
    g.fillStyle = on ? '#17120c' : ink(1); g.font = F(27, 700); g.textAlign = 'center'; g.fillText('Open  →', x + w / 2, y + 43);
    const n = list.length, bw = (RW - 100) / n; for (let i = 0; i < n; i++) { g.fillStyle = i === idx ? '#ffd9a6' : ink(.24); g.fillRect(50 + i * bw, RH - 26, bw - 6, 5); }
    ui.needsUpdate = true; dirty = true;
  }
  document.fonts?.load(F(40, 700)).then(draw).catch(() => {});

  let token = 0;
  async function show(i, tw, instant) {
    guest = null; idx = (i + list.length) % list.length; draw(); const my = ++token, t = (await load(idx)) || black; if (my !== token) return;
    S.a.value = S.mixv.value > .5 ? S.b.value : S.a.value; S.aA.value = S.mixv.value > .5 ? S.aB.value : S.aA.value;
    S.b.value = t; S.aB.value = t.image ? t.image.width / t.image.height : 1.5; S.mixv.value = 0; dirty = true;
    tw.run(instant || reduced ? 0 : CRT.switchMs, (e, k) => { S.mixv.value = Math.min(1, Math.max(0, (k - .25) / .4)); M.tear.value = reduced ? 0 : Math.sin(Math.PI * k) * .8; dirty = true; });
    load(idx + 1); load(idx - 1);
    if (cache.size > 9) for (const [c, pr] of cache) { if (cache.size <= 7) break; if (![0, 1, -1].some(d => list[(idx + d + list.length) % list.length].cover === c)) { cache.delete(c); pr.then(x => x && x !== S.a.value && x !== S.b.value && x.dispose()); } }
  }
  /** a canvas from the tablet, shown until the next project */
  let gt = null;
  function showGuest(cv, title, tags, tw) {
    gt?.dispose(); gt = new T.CanvasTexture(cv); gt.colorSpace = T.SRGBColorSpace; gt.generateMipmaps = false; gt.minFilter = T.LinearFilter; guest = { title, tags }; token++; draw();
    if (S.mixv.value > .5) { S.a.value = S.b.value; S.aA.value = S.aB.value; } S.b.value = gt; S.aB.value = cv.width / cv.height; S.mixv.value = 0; dirty = true;
    tw.run(reduced ? 0 : CRT.switchMs, (e, k) => { S.mixv.value = Math.min(1, Math.max(0, (k - .25) / .4)); M.tear.value = reduced ? 0 : Math.sin(Math.PI * k) * .8; dirty = true; });
  }
  function power(on, tw, instant) {
    const ms = instant ? 0 : on ? CRT.powerOnMs : CRT.powerOffMs;
    tw.run(ms, (e, k) => {
      if (on) { const a = Math.min(1, k / .28), b = Math.max(0, (k - .22) / .78), o = 1 - Math.pow(1 - b, 3); S.open.value.set(a * a * (3 - 2 * a), Math.max(.006, o)); S.boost.value = 1 + (1 - o) * .8; M.tear.value = reduced ? 0 : (1 - o) * .5; }
      else { const a = Math.min(1, k / .45), b = Math.max(0, (k - .45) / .55); S.open.value.set(1 - b * b, Math.max(.005, 1 - Math.pow(a, .6))); S.boost.value = k >= 1 ? 0 : (1 + a * 1.2) * (1 - Math.pow(b, 5)); }
      M.on.value = on ? 1 : 0; dirty = true;
    }, { easing: t => t });
  }
  return {
    list, material, signal, show, showGuest, power, draw, get guest() { return !!guest; }, refresh() { if (guest && gt) { gt.needsUpdate = true; dirty = true; } },
    get index() { return idx; },
    setHover(z) { if (z !== hover) { hover = z; draw(); } },
    /** mesh UV (glTF, origin top-left) → interface pixel, through the same barrel the shader applies */
    toPixel(uv) { const x = uv.x - .5, y = .5 - uv.y, r2 = x * x + y * y, s = 1 - CRT.barrel + CRT.barrel * 4 * r2; return [(.5 + x * s) * RW, (.5 - y * s) * RH]; },
    zone(uv) { const [x, y] = this.toPixel(uv); for (const k in ZONES) { if (guest && k === 'project_open') continue; const [a, b, w, h] = ZONES[k]; if (x >= a && x <= a + w && y >= b && y <= b + h) return k; } return null; },
    compose() { if (!dirty) return false; dirty = false; renderer.setRenderTarget(signal); renderer.render(sc, cam); renderer.setRenderTarget(null); return true; },
    dispose() { signal.dispose(); ui.dispose(); cache.forEach(p => p.then(t => t && t.dispose())); material.dispose(); quad.material.dispose(); },
  };
}

/** Lightweight reflection-only glass for the monitor. */
export function crtGlass(light) {
  return new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, uniforms: light.U,
    vertexShader: 'varying vec3 w, n; void main(){ vec4 q = modelMatrix * vec4(position, 1.); w = q.xyz; n = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * q; }',
    fragmentShader: /* glsl */`
      varying vec3 w, n; uniform samplerCube uEnvCube; uniform vec3 uLampPos, uLampCol; uniform vec3 uAmb; uniform float uLamp;
      void main(){
        vec3 N = normalize(n), V = normalize(cameraPosition - w), R = reflect(-V, N); float f = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 c = textureLod(uEnvCube, R, 3.4).rgb * uAmb; vec3 l = uLampPos - w; float d = length(l); l /= d;
        c += uLampCol * uLamp * (pow(max(dot(R, l), 0.), 500.) * 26. + pow(max(dot(R, l), 0.), 22.) * .35) / (d * d + .05);
        gl_FragColor = vec4(c * f * .62, 1.);
      }`,
  });
}
