/* ============================================================
   Glass cube with water: a small height-field wave solver on the CPU (41×41) and
   a ray-traced material — glass, air and water are intersected analytically in the shader,
   the scene behind is taken from a screen-space copy rendered around the cube.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { FLUID } from './config.js';
import { clamp } from './state.js';

const N = FLUID.n + 1, HALF = .0388;

export function createFluid(light, refr, q) {
  let h = new Float32Array(N * N), v = new Float32Array(N * N); const half = new Uint16Array(N * N);
  const tex = new T.DataTexture(half, N, N, T.RedFormat, T.HalfFloatType); tex.minFilter = tex.magFilter = T.LinearFilter; tex.needsUpdate = true;
  const tilt = new T.Vector2(), vel = new T.Vector2(); let energy = 0, acc = 0;

  function step(dt) {
    const c2 = Math.pow(FLUID.speed / (2 * HALF / FLUID.n), 2), dx = 2 / FLUID.n;
    let mean = 0; energy = 0;
    // potential of the accelerated frame: the rest surface becomes a tilted plane
    const f = (i, j) => h[j * N + i] - (tilt.x * (i * dx - 1) + tilt.y * (j * dx - 1));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, c = f(i, j);
      const lap = f(i ? i - 1 : 0, j) + f(i < N - 1 ? i + 1 : N - 1, j) + f(i, j ? j - 1 : 0) + f(i, j < N - 1 ? j + 1 : N - 1) - 4 * c;
      v[k] = (v[k] + c2 * lap * dt) * Math.exp(-FLUID.damping * 2.2 * dt);
    }
    for (let k = 0; k < h.length; k++) { h[k] += v[k] * dt; mean += h[k]; }
    mean /= h.length;
    for (let k = 0; k < h.length; k++) { h[k] = clamp(h[k] - mean, -FLUID.maxHeight, FLUID.maxHeight); energy += Math.abs(v[k]); }
    energy /= h.length;
  }

  const U = {
    ...light.U, uH: { value: tex }, uInv: { value: new T.Matrix4() }, uMat: { value: new T.Matrix4() }, uCamL: { value: new T.Vector3() }, uRef: { value: refr.texture }, uRefM: refr.matrix, uLevel: { value: FLUID.level }, uIdle: { value: FLUID.idle },
    uWallZ: { value: -.62 },
  };
  const material = new T.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 p, n; void main(){ p = position; n = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: /* glsl */`
      varying vec3 p, n; uniform sampler2D uH, uRef, uScrTex; uniform samplerCube uEnvCube; uniform mat4 uInv, uMat, uRefM; uniform vec3 uCamL, uLampPos, uLampCol, uScrPos, uScrN, uScrX, uScrY, uAmb; uniform vec2 uScrSize;
      uniform float uLevel, uIdle, uTime, uLamp, uScr, uAmbLevel, uWallZ;
      const vec3 OC = vec3(0., .0432, 0.), OH = vec3(.043), IC = vec3(0., .04465, 0.), IH = vec3(.0388, .03715, .0388);
      float H(vec2 x){ vec2 u = x / ${(2 * HALF).toFixed(5)} + .5; return texture2D(uH, u * ${(FLUID.n / N).toFixed(5)} + ${(.5 / N).toFixed(5)}).r + uIdle * (sin(x.x * 210. + uTime * 1.7) + sin(x.y * 260. - uTime * 1.3 + x.x * 90.)); }
      vec3 HN(vec2 x){ float e = .0019; return normalize(vec3(H(x - vec2(e, 0.)) - H(x + vec2(e, 0.)), 2. * e, H(x - vec2(0., e)) - H(x + vec2(0., e)))); }
      bool box(vec3 o, vec3 d, vec3 c, vec3 b, out float t0, out float t1, out vec3 n0, out vec3 n1){
        vec3 i = 1. / (d + vec3(1e-7)), a = (c - o) * i, k = abs(i) * b, x = a - k, y = a + k; t0 = max(max(x.x, x.y), x.z); t1 = min(min(y.x, y.y), y.z);
        n0 = -sign(d) * step(vec3(t0), x) ; n1 = -sign(d) * step(y, vec3(t1)); n0 = normalize(n0); n1 = normalize(n1); return t1 > max(t0, 0.);
      }
      vec3 dirW(vec3 d){ return normalize(mat3(uMat) * d); }
      vec3 lampGlint(vec3 pw, vec3 dw, float s){ vec3 l = uLampPos - pw; float r = length(l); return uLampCol * uLamp * pow(max(dot(dw, l / r), 0.), s) / (r * r + .02); }
      vec3 screenR(vec3 pw, vec3 dw){
        float dn = dot(dw, uScrN); if (dn > -.02) return vec3(0.); float t = dot(uScrPos - pw, uScrN) / dn; if (t < 0.) return vec3(0.);
        vec3 h = pw + dw * t - uScrPos; vec2 q = vec2(dot(h, uScrX), dot(h, uScrY)) / uScrSize; vec2 m = smoothstep(.52, .48, abs(q)); return textureLod(uScrTex, q + .5, 3.).rgb * m.x * m.y * uScr; }
      vec3 env(vec3 pw, vec3 dw){ return textureLod(uEnvCube, dw, 1.).rgb * uAmbLevel + screenR(pw, dw); }
      // what a ray leaving the cube sees: desk, plinth or wall, looked up in the copy of the frame
      vec3 behind(vec3 pw, vec3 dw){
        float t = 6.; if (dw.y < -.001) t = min(t, (.7505 - pw.y) / dw.y); if (dw.z < -.001) t = min(t, (uWallZ - pw.z) / dw.z); t = max(t, .0);
        vec4 c = uRefM * vec4(pw + dw * t, 1.); vec2 u = c.xy / max(c.w, .001) * .5 + .5; vec2 m = smoothstep(vec2(0.), vec2(.06), u) * smoothstep(vec2(0.), vec2(.06), 1. - u);
        float k = m.x * m.y * step(.01, c.w) * step(t, 5.9); return mix(env(pw, dw), texture2D(uRef, clamp(u, .002, .998)).rgb, k);
      }
      void main(){
        vec3 N = normalize(n), I = normalize(p - uCamL), pw = (uMat * vec4(p, 1.)).xyz;
        float cs = max(dot(-I, N), 0.), F = .04 + .96 * pow(1. - cs, 5.);
        vec3 R = dirW(reflect(I, N)), col = F * env(pw, R) + lampGlint(pw, R, 900.) * 1.4 + lampGlint(pw, R, 60.) * .02;
        vec3 o = p, d = refract(I, N, 1. / 1.5), thr = vec3(1. - F); int m = 1; bool out_ = false; float t0, t1, u0, u1; vec3 n0, n1, k0, k1;
        for (int i = 0; i < 9; i++){
          if (m == 1){
            box(o, d, OC, OH + .00002, t0, t1, n0, n1); bool hit = box(o, d, IC, IH, u0, u1, k0, k1) && u0 > 1e-5 && u0 < t1;
            if (hit){
              o += d * u0; thr *= exp(-u0 * vec3(5., 2.2, 3.2)); float lv = uLevel + H(o.xz); bool w = o.y < lv;
              vec3 r = refract(d, k0, 1.5 / (w ? 1.333 : 1.)); if (dot(r, r) < .01) { d = reflect(d, k0); } else { d = r; m = w ? 2 : 3; }
              float men = smoothstep(.0011, .0, abs(o.y - lv)); col += thr * men * (uAmb * .018 * uAmbLevel + uLampCol * uLamp * .30); thr *= 1. - men * .35;
            } else {
              o += d * max(t1, 0.); thr *= exp(-max(t1, 0.) * vec3(5., 2.2, 3.2)); vec3 r = refract(d, n1, 1.5);
              if (dot(r, r) < .01) d = reflect(d, n1); else { d = r; out_ = true; break; }
            }
          } else {
            box(o, d, IC, IH, u0, u1, k0, k1); float lv = uLevel + H(o.xz), ts = (lv - o.y) / (abs(d.y) < 1e-5 ? 1e-5 : d.y);
            if (ts > 0. && ts < u1 * 1.2) { lv = uLevel + H((o + d * ts).xz); ts = (lv - o.y) / (abs(d.y) < 1e-5 ? 1e-5 : d.y); }
            bool up = m == 2; bool s = ts > 1e-5 && ts < u1 && (up ? d.y > 0. : d.y < 0.);
            float len = s ? ts : u1; if (up) thr *= exp(-len * vec3(8.5, 2.6, 1.7)); o += d * len;
            if (s){
              vec3 nn = HN(o.xz), sn = up ? -nn : nn; float ci = max(dot(-d, sn), 0.), f = .02 + .98 * pow(1. - ci, 5.); vec3 ow = (uMat * vec4(o, 1.)).xyz, rr = reflect(d, sn);
              vec3 r = refract(d, sn, up ? 1.333 : 1. / 1.333);
              if (dot(r, r) < .01) d = rr; else { vec3 rw = dirW(rr); if (!up) col += thr * (f * env(ow, rw) + lampGlint(ow, rw, 340.) * 1.1 + lampGlint(ow, rw, 24.) * .05); thr *= 1. - f; d = r; m = up ? 3 : 2; }
            } else {
              vec3 r = refract(d, k1, (up ? 1.333 : 1.) / 1.5); if (!up) { float f = .04 + .96 * pow(1. - max(dot(-d, k1), 0.), 5.); thr *= 1. - f; } d = dot(r, r) < .01 ? reflect(d, k1) : r; m = 1;
            }
            o += d * 2e-6;
          }
        }
        vec3 ow = (uMat * vec4(o, 1.)).xyz, dw = dirW(d);
        col += thr * (out_ ? behind(ow, dw) : env(ow, dw) * .5);
        gl_FragColor = vec4(col, 1.);
      }`,
  });

  return {
    material, tex,
    get energy() { return energy; },
    /** local x/z of a touch, −1…1 */
    poke(x, z, amp = FLUID.clickAmp) {
      const r = FLUID.clickRadius / HALF;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const d2 = (Math.pow(i / FLUID.n * 2 - 1 - x, 2) + Math.pow(j / FLUID.n * 2 - 1 - z, 2)) / (r * r); if (d2 < 9) h[j * N + i] -= amp * Math.exp(-d2) * (1 - d2 * .5); }
    },
    /** ax, az: acceleration of the vessel in its own frame, m/s² */
    slosh(ax, az) { tilt.x = clamp(-ax * FLUID.slosh * .05, -.007, .007); tilt.y = clamp(-az * FLUID.slosh * .05, -.007, .007); },
    update(root, camera, dt) {
      acc = Math.min(acc + dt, .05); const st = 1 / 480; let n = 0; while (acc >= st && n < 24) { step(st); acc -= st; n++; }
      for (let k = 0; k < h.length; k++) half[k] = T.DataUtils.toHalfFloat(h[k]); tex.needsUpdate = true;
      U.uMat.value.copy(root.matrixWorld); U.uInv.value.copy(root.matrixWorld).invert(); U.uCamL.value.copy(camera.position).applyMatrix4(U.uInv.value);
    },
    reset() { h.fill(0); v.fill(0); },
    dispose() { tex.dispose(); material.dispose(); },
  };
}

/** Lightweight reflection-only glass for the monitor. */
export function crtGlass(light) {
  return new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, uniforms: light.U,
    vertexShader: 'varying vec3 w, n; void main(){ vec4 q = modelMatrix * vec4(position, 1.); w = q.xyz; n = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * q; }',
    fragmentShader: /* glsl */`
      varying vec3 w, n; uniform samplerCube uEnvCube; uniform vec3 uLampPos, uLampCol; uniform float uLamp, uAmbLevel;
      void main(){
        vec3 N = normalize(n), V = normalize(cameraPosition - w), R = reflect(-V, N); float f = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.);
        vec3 c = textureLod(uEnvCube, R, 1.6).rgb * uAmbLevel; vec3 l = uLampPos - w; float d = length(l); l /= d;
        c += uLampCol * uLamp * (pow(max(dot(R, l), 0.), 500.) * 26. + pow(max(dot(R, l), 0.), 22.) * .35) / (d * d + .05);
        gl_FragColor = vec4(c * f * .62, 1.);
      }`,
  });
}
