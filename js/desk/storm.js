/* ============================================================
   The window: a night city in the rain.
   - the view is a defocused HDR plate looked up by direction, so it keeps its distance when the camera moves
   - drops are simulated on the CPU (they grow, slide, merge, leave trails) and drawn as lenses right on the pane
   - condensation is a persistent texture: running drops and the cursor clear it, it slowly grows back
   - lightning lights the clouds, the wet glass and, through its own light map, the whole desk
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { STORM } from './config.js';
import { GLSL } from './lighting.js';
import { clamp, damp } from './state.js';

const X0 = -.17, Y0 = .735, W = 1.42, H = 1.365;                                     // simulated part of the pane, metres
const PLATE = { x: -.35, y: -.42, w: 1.30, h: .8667, horizon: -.055 };

export function createStorm(renderer, light, { city, sky }, q, { reduced }) {
  const U = light.U; for (const t of [city, sky]) { t.wrapS = t.wrapT = T.MirroredRepeatWrapping; t.needsUpdate = true; }
  U.uCity.value = city; U.uSky.value = sky;
  const res = q.storm.res, N = q.storm.drops, half = { type: T.HalfFloatType, generateMipmaps: false };
  const rtFog = new T.WebGLRenderTarget(res >> 1, Math.round(res * H / W / 2), { ...half, format: T.RGFormat, depthBuffer: false });
  const rtBeads = new T.WebGLRenderTarget(q.storm.tile, q.storm.tile, { depthBuffer: true, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping }), TILE = .30, GZ = -.6685;
  const cam = new T.OrthographicCamera(0, 1, 1, 0, -1, 1), scene = new T.Scene();

  /* ---- instanced drops: x, y, radius, stretch | seed, foot, -, - */
  const mkGeo = n => { const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), b = new T.InstancedBufferAttribute(new Float32Array(n), 1); a.setUsage(T.DynamicDrawUsage); b.setUsage(T.DynamicDrawUsage); g.setAttribute('iA', a); g.setAttribute('iB', b); g.instanceCount = 0; return g; };
  const dropMat = new T.ShaderMaterial({
    uniforms: { rect: { value: new T.Vector4(X0, Y0, W, H) }, rmax: { value: .008 } },
    vertexShader: `attribute vec4 iA; attribute float iB; uniform vec4 rect; varying vec2 p; varying float s, r, st; void main(){ p = position.xy * 1.15; s = iB; r = iA.z; st = iA.w; vec2 q = iA.xy + vec2(p.x, p.y * iA.w) * iA.z; gl_Position = vec4((q - rect.xy) / rect.zw * 2. - 1., 0., 1.); }`,
    fragmentShader: `varying vec2 p; varying float s, r, st; uniform float rmax; void main(){
      float a = atan(p.y, p.x), tear = clamp(st - 1., 0., 1.); vec2 q = p; q.x /= mix(1., mix(1.05, .62, smoothstep(-.4, 1., p.y)), tear);
      float w = 1. + .10 * sin(a * 2. + s * 40.) + .07 * sin(a * 3. + s * 91.) + .04 * sin(a * 5. + s * 17.); float d = dot(q, q) / (w * w); if (d > 1.) discard;
      vec2 n = q / w * (.42 + .58 * d); gl_FragDepth = 1. - clamp(sqrt(1. - d) * r / rmax, 0., 1.) * .98; gl_FragColor = vec4(n * .5 + .5, s, 1.); }`,
  });
  // the moving drops are world-space quads: crisp at any distance, every one an upside-down picture of the city
  const lens = new T.ShaderMaterial({
    transparent: true, depthWrite: false, defines: { TAPS: 4 }, uniforms: { ...U },
    vertexShader: 'attribute vec4 iA; attribute float iB; varying vec2 p; varying float s, st; varying vec3 vW; void main(){ p = position.xy * 1.2; s = iB; st = iA.w; vW = vec3(iA.xy + vec2(p.x, p.y * iA.w) * iA.z, ' + GZ.toFixed(4) + '); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }',
    fragmentShader: `${GLSL}
      varying vec2 p; varying float s, st; varying vec3 vW; uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo;
      void main(){
        float a = atan(p.y, p.x), tear = clamp(st - 1., 0., 1.); vec2 q = p; q.x /= mix(1., mix(1.05, .62, smoothstep(-.4, 1., p.y)), tear);
        float w = 1. + .07 * sin(a * 2. + s * 40.) + .05 * sin(a * 3. + s * 91.) + .03 * sin(a * 5. + s * 17.); float d = dot(q, q) / (w * w), e = fwidth(d); float al = smoothstep(1. + e, 1. - e * .6, d); if (al < .01) discard;
        vec2 n = q / w * (.45 + .55 * d); vec3 V = normalize(vW - cameraPosition); vec2 t = V.xy / max(-V.z, .05); float ln = min(dot(n, n), 1.);
        vec3 col = outside(t - n * .36, 1.7, 0.) * mix(1.20, .30, smoothstep(.38, .98, ln)) + outside(t - n * .1 + vec2(0., .10), 5., 0.) * .10;
        vec3 toL = uLampPos - vW; float dL = length(toL); toL /= dL; vec3 N3 = normalize(vec3(n * .9, .55)); float k = 1. / (dL * dL + .05);
        col += uLampCol * uLamp * (pow(max(dot(N3, normalize(toL - V)), 0.), 160.) * 1.5 + .012) * k; col += uWin * .10 * smoothstep(.2, 1., n.y);
        float wd = distance(vW, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)); col = mix(col, vec3(.10) * (.4 + .6 * N3.z) + uWin * .12, mode.x); col = mix(col, vec3(1., .70, .43) * smoothstep(.55, .95, d) * .5, mode.y);
        gl_FragColor = vec4(col, al * .96);
      }`,
  });
  const drops = new T.Mesh(mkGeo(N), lens); drops.frustumCulled = false; drops.renderOrder = 1; drops.name = 'Window_Drops';

  /* ---- condensation: dst' = s + dst (1 - s) grows back, dst' = dst (1 - s) wipes. R breath on the inside, G fine beads outside */
  const fogMat = (dst, src, frag, extra = {}) => new T.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: src, blendDst: dst, ...extra, fragmentShader: frag });
  const grow = new T.Mesh(new T.PlaneGeometry(2, 2), fogMat(T.OneMinusSrcColorFactor, T.OneFactor, 'uniform vec2 k; void main(){ gl_FragColor = vec4(k, 0., 1.); }', { uniforms: { k: { value: new T.Vector2(1, 1) } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }' })); grow.frustumCulled = false;
  const WN = 96, wipeGeo = mkGeo(WN), wipe = new T.Mesh(wipeGeo, fogMat(T.OneMinusSrcColorFactor, T.ZeroFactor, 'varying vec2 p; varying float s, k; void main(){ float d = dot(p, p); if (d > 1.) discard; float a = smoothstep(1., s > .5 ? .25 : .55, d) * k; gl_FragColor = s > .5 ? vec4(a, a * .15, 0., 1.) : vec4(a * .55, a, 0., 1.); }', { uniforms: { rect: { value: new T.Vector4(X0, Y0, W, H) } }, vertexShader: 'attribute vec4 iA; attribute float iB; uniform vec4 rect; varying vec2 p; varying float s, k; void main(){ p = position.xy; s = iB; k = iA.w; vec2 q = iA.xy + p * iA.z; gl_Position = vec4((q - rect.xy) / rect.zw * 2. - 1., 0., 1.); }' })); wipe.frustumCulled = false;
  const draw = (mesh, target, clear) => { scene.children.length = 0; scene.add(mesh); renderer.setRenderTarget(target); if (clear) { renderer.setClearColor(clear[0], clear[1]); renderer.clear(); } renderer.render(scene, cam); };
  const keep = f => { const c = renderer.getClearColor(new T.Color()), a = renderer.getClearAlpha(), au = renderer.autoClear; renderer.autoClear = false; f(); renderer.autoClear = au; renderer.setClearColor(c, a); renderer.setRenderTarget(null); };
  const NEUTRAL = new T.Color().setRGB(.5, .5, 0, T.NoColorSpace), rnd = Math.random;

  /* fine beads: thousands of still droplets, drawn once into a tile */
  keep(() => {
    const M = q.storm.beads, g = mkGeo(M * 2), A = g.attributes.iA.array, B = g.attributes.iB.array; let n = 0;
    for (let i = 0; i < M; i++) { const r = .00042 + .0017 * Math.pow(rnd(), 5), x = rnd() * TILE, y = rnd() * TILE, s = rnd(), put = (a, b) => { if (n < M * 2) { A.set([a, b, r, 1 + rnd() * .22], n * 4); B[n++] = s; } }; put(x, y); if (x < r * 1.3) put(x + TILE, y); if (x > TILE - r * 1.3) put(x - TILE, y); if (y < r * 1.3) put(x, y + TILE); if (y > TILE - r * 1.3) put(x, y - TILE); }
    g.instanceCount = n; dropMat.uniforms.rect.value.set(0, 0, TILE, TILE); dropMat.uniforms.rmax.value = .003; draw(new T.Mesh(g, dropMat), rtBeads, [NEUTRAL, 0]); g.dispose();
    draw(grow, rtFog, [NEUTRAL, 1]);
  });

  /* ---- drop simulation */
  const D = []; let spawn = 0, gust = .5, gustT = .5, clock = 0, growT = 0, xMax = 1.2; const stamps = [];
  const add = (x, y, r, v = 0) => { if (D.length < N) D.push({ x, y, r, v, s: rnd(), g: v > 0 ? 1 : .2, hold: rnd() * 1.5, trail: 0, wob: rnd() * 6 }); };
  for (let i = 0; i < N * .55; i++) add(X0 + rnd() * W, Y0 + rnd() * H, .0011 + .0022 * Math.pow(rnd(), 2));
  function simulate(dt) {
    clock += dt; gustT -= dt; if (gustT < 0) { gustT = 2 + rnd() * 5; gust = .35 + rnd() * .9; }
    spawn += dt * STORM.rain * (N / 300) * (.5 + gust); while (spawn > 1) { spawn--; add(X0 + rnd() * (xMax - X0), Y0 + .04 + rnd() * H, .0010 + .0030 * Math.pow(rnd(), 2.4)); }
    const RC = .0029;
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i]; d.g = Math.min(1, d.g + dt * 9);
      if (d.r > RC) {                                                                // heavy enough to run: stick, slip, stick
        d.hold -= dt; if (d.hold < 0) { d.hold = .15 + rnd() * .9; d.goal = rnd() < .25 ? .012 : (d.r - RC) * 95 + .05 + rnd() * .10; }
        d.v = damp(d.v, d.goal || .03, 5, dt); const s = d.v * dt; d.y -= s; d.x += (Math.sin(clock * 3 + d.wob + d.y * 40) * .10 + (gust - .6) * .10) * s; d.trail += s; d.r -= s * .0042;
        if (stamps.length < WN - 8) stamps.push([d.x, d.y + d.r * .5, d.r * 1.05, 1, 0]);
        if (d.trail > d.r * (1.6 + 3 * d.s)) { d.trail = 0; if (rnd() < .72) { const r = d.r * (.16 + rnd() * .26); add(d.x + (rnd() - .5) * d.r * .5, d.y + d.r * 1.7, r); d.r -= r * .10; } }
        for (let j = D.length - 1; j >= 0; j--) { if (j === i) continue; const e = D[j], dx = e.x - d.x, dy = e.y - d.y, m = d.r + e.r * .7; if (dx * dx + dy * dy * .7 < m * m && (e.r < d.r || (e.r === d.r && j > i)) && dy < d.r) { d.r = Math.min(.0074, Math.cbrt(d.r ** 3 + e.r ** 3 * .8)); D.splice(j, 1); if (j < i) i--; } }
      } else { d.v = 0; d.r -= dt * .000022; }
      if (d.y < Y0 - .01 || d.r < .0006) { const k = D.indexOf(d); if (k >= 0) D.splice(k, 1); }
    }
  }
  function upload() {
    const A = drops.geometry.attributes.iA, B = drops.geometry.attributes.iB; let n = 0; for (const d of D) { A.array.set([d.x, d.y, d.r * Math.sqrt(d.g), 1.08 + Math.min(1.1, d.v * 5.5)], n * 4); B.array[n++] = d.s; } drops.geometry.instanceCount = n; A.needsUpdate = B.needsUpdate = true;
  }

  /* ---- lightning */
  const bc = document.createElement('canvas'); bc.width = 256; bc.height = 512; const g2 = bc.getContext('2d'), boltTex = new T.CanvasTexture(bc); boltTex.generateMipmaps = false; boltTex.minFilter = T.LinearFilter; U.uBolt.value = boltTex;
  let strikes = [], next = STORM.firstStrike, lastStrike = -9, onThunder = () => {};
  function paintBolt() {
    g2.globalCompositeOperation = 'source-over'; g2.fillStyle = '#000'; g2.fillRect(0, 0, 256, 512); g2.globalCompositeOperation = 'lighter'; g2.lineCap = g2.lineJoin = 'round';
    const line = (x, y, x1, y1, w, depth) => {
      let pts = [[x, y], [x1, y1]]; for (let k = 0, a = Math.hypot(x1 - x, y1 - y) * .20; k < 6; k++, a *= .54) { const o = [pts[0]]; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], e = pts[i]; o.push([(p[0] + e[0]) / 2 + (rnd() - .5) * a, (p[1] + e[1]) / 2 + (rnd() - .5) * a * .4], e); } pts = o; }
      for (const [lw, al, bl] of [[w * 4.5, .10, 26], [w * 1.8, .35, 9], [w, 1, 3]]) { g2.strokeStyle = `rgba(255,255,255,${al})`; g2.lineWidth = lw; g2.shadowColor = '#fff'; g2.shadowBlur = bl; g2.beginPath(); pts.forEach((p, i) => (i ? g2.lineTo(p[0], p[1]) : g2.moveTo(p[0], p[1]))); g2.stroke(); }
      if (depth < 2) for (let i = 8; i < pts.length - 10; i += 6 + (rnd() * 14 | 0)) if (rnd() < .42) { const s = rnd() < .5 ? -1 : 1, l = (40 + rnd() * 110) / (depth + 1); line(pts[i][0], pts[i][1], pts[i][0] + s * l * .7, pts[i][1] + l, w * .45, depth + 1); }
    };
    line(128 + (rnd() - .5) * 60, 0, 128 + (rnd() - .5) * 60, 512, 2.6, 0); boltTex.needsUpdate = true;
  }
  /** tan-space x of the strike; at most one strike every 1.3 s and two soft pulses in it, far below any flicker limit */
  function strike(x, power = 1) {
    if (clock - lastStrike < 1.3) return false; lastStrike = clock; const w = .30, tx = clamp(x ?? (rnd() < .8 ? .245 + rnd() * .10 : .37 + rnd() * .06), -.25, .85), u = (tx - PLATE.x) / PLATE.w, v0 = (PLATE.horizon - PLATE.y) / PLATE.h, h = .44;
    if (!reduced) paintBolt(); U.uBoltR.value.set(u - w / PLATE.w / 2, v0 - .01, w / PLATE.w, h); U.uFlash.value.x = u; U.uFlash.value.y = v0 + .24 + rnd() * .1;
    strikes.push({ t: clock, k: power * (.8 + rnd() * .4), bolt: !reduced }); onThunder(.5 + rnd() * 1.4, power); return true;
  }
  const level = { sky: 0, bolt: 0 };
  function lightning() {
    let s = 0, b = 0; strikes = strikes.filter(k => clock - k.t < 2.6);
    for (const k of strikes) {
      const t = clock - k.t; if (reduced) { s += k.k * .5 * Math.sin(Math.min(1, t / 1.8) * Math.PI) ** 2; continue; }
      const a = Math.min(1, t / .025) * Math.exp(-t / .10), c = t > .36 ? Math.min(1, (t - .36) / .03) * Math.exp(-(t - .36) / .30) * .62 : 0; s += k.k * (a + c); b += k.k * (Math.min(1, t / .015) * Math.exp(-t / .13) + (t > .36 ? Math.exp(-(t - .36) / .12) * .5 : 0));
    }
    level.sky = s; level.bolt = b; U.uFlash.value.z = s * STORM.flash; U.uFlash.value.w = b * STORM.bolt; const f = s * STORM.flashLight; U.uWin.value.set(STORM.cityLight[0] + f * .62, STORM.cityLight[1] + f * .75, STORM.cityLight[2] + f);
  }

  const M = { ...U, uFog: { value: rtFog.texture }, uBeads: { value: rtBeads.texture }, uRectG: { value: new T.Vector4(X0, Y0, W, H) } };
  const material = new T.ShaderMaterial({
    uniforms: M, defines: { TAPS: 4 }, side: T.DoubleSide, vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`${GLSL}
      varying vec3 vW; uniform sampler2D uFog, uBeads; uniform vec4 uRectG, uWave; uniform vec2 uModeFrom, uModeTo;
      void main(){
        vec2 g = (vW.xy - uRectG.xy) / uRectG.zw; vec3 V = normalize(vW - cameraPosition); vec2 t = V.xy / max(-V.z, .05);
        vec2 fw = texture2D(uFog, g).rg; float in_ = step(g.x, 1.); fw = mix(vec2(.8, 1.), fw, in_);
        float low = smoothstep(1.35, .74, vW.y), fog = fw.r * mix(.08, .46, low * low) * (.72 + .28 * sin(vW.x * 9. + sin(vW.y * 7.) * 1.6));
        vec4 b = texture2D(uBeads, (vW.xy - uRectG.xy) / ${TILE.toFixed(3)});
        float bm = b.a * smoothstep(b.b - .12, b.b + .12, fw.g * 1.06); vec2 n = (b.rg - .5) * 2. * bm; float m = bm;
        float ln = dot(n, n);
        // clear pane, or the city upside down in a drop
        vec3 sharp = outside(t - n * .34, mix(1.0, 2.6, m * .6), 1. - m); vec3 wet = sharp * mix(1.12, .34, smoothstep(.45, 1., ln));
        vec3 col = mix(sharp, wet, m);
        vec3 toL = uLampPos - vW; float dL = length(toL); toL /= dL; vec3 N3 = normalize(vec3(n * .9, .55)), hv = normalize(toL - V); col += m * uLampCol * uLamp * pow(max(dot(N3, hv), 0.), 70.) * .55 / (dL * dL + .05);
        vec3 veil = outside(t, 5.2, 0.) * 1.05 + uWin * .05 + uLampTint * uLamp * .0045 / (dL * dL + .35) + vec3(.0030, .0034, .0040); col = mix(col, veil, fog * mix(.80, .50, m));
        // faint reflection of the lit desk in the pane
        col += uLampTint * uLamp * .0075 * exp(-(vW.y - .74) * 4.5);
        float wd = distance(vW, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)); float seam = exp(-wd * wd * 5200.) * step(.002, uWave.w) * step(uWave.w, 2.9);
        col = mix(col, vec3(.030, .031, .034) * (1. + .6 * m) + uWin * .12, mode.x); col = mix(col, vec3(.0045, .0046, .005) + uWin * .02, mode.y); col += vec3(1., .62, .32) * seam * 1.1;
        col *= 1. + (ign(gl_FragCoord.xy) - .5) * .05; gl_FragColor = vec4(col, 1.);
      }`,
  });

  let wx = null;
  return {
    material, mesh: drops, drops: D, get level() { return level; }, set onThunder(f) { onThunder = f; }, setReach(x) { xMax = clamp(x, .5, X0 + W); },
    strike, strikeAt(p, camera) { const d = p.clone().sub(camera.position); return strike(d.x / -d.z); },
    /** cursor on the glass, world coordinates */
    wipeAt(p) { if (!p) { wx = null; return; } const n = wx ? Math.min(12, Math.ceil(Math.hypot(p.x - wx[0], p.y - wx[1]) / .008)) : 1; for (let i = 1; i <= n && stamps.length < WN; i++) { const k = i / n, a = wx || [p.x, p.y]; stamps.push([a[0] + (p.x - a[0]) * k, a[1] + (p.y - a[1]) * k, .030, .55, 1]); } wx = [p.x, p.y]; },
    update(dt, rate = 1) {
      const s = dt * rate; if (!reduced && s > 0) simulate(s); else if (reduced) clock += dt; U.uSt.value += reduced ? 0 : s; if (!reduced && rate > .2) { next -= dt; if (next < 0) { next = STORM.every[0] + rnd() * (STORM.every[1] - STORM.every[0]); strike(); } } lightning(); upload();
      growT += s; keep(() => {
        if (growT > .12) { grow.material.uniforms.k.value.set(1 - Math.exp(-growT / STORM.fogBack), 1 - Math.exp(-growT / STORM.beadsBack)); growT = 0; draw(grow, rtFog); }
        if (stamps.length) { const A = wipeGeo.attributes.iA, B = wipeGeo.attributes.iB; stamps.forEach((v, i) => { A.array.set(v.slice(0, 4), i * 4); B.array[i] = v[4]; }); wipeGeo.instanceCount = stamps.length; stamps.length = 0; A.needsUpdate = B.needsUpdate = true; draw(wipe, rtFog); }
      });
    },
    dispose() { [rtFog, rtBeads, city, sky, boltTex].forEach(x => x.dispose()); [material, lens, dropMat, grow.material, wipe.material].forEach(x => x.dispose()); },
  };
}
