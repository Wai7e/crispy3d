/* ============================================================
   Tabletop fountain — a live particle fluid.
   Simulation (CPU): ballistic jets that break up on the way, a sphere collider under the cursor, splashes,
   and a height-field pool that receives every impact.
   Rendering (GPU): screen-space fluid. Particles are splatted as ellipsoids into a depth buffer cropped around
   the bowl, the depth is smoothed edge-aware, normals come from it, and the result is shaded as water.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { FOUNTAIN as F } from './config.js';
import { GLSL } from './lighting.js';
import { clamp, damp, lerp } from './state.js';

const TAU = Math.PI * 2, rnd = Math.random;
const POOL_N = 64, POOL_R = .0846, LEVEL = .049, RIM = .058, RING = .052, JETS = 12;

/* ---- programs: what every jet does at time t. up / rad (outwards) / tan are speeds in m/s, on: 0…1 */
const wave = (x, w = .5) => .5 + .5 * Math.sin(x) * w * 2;
export const PROGRAMS = [
  { name: 'Lily', c: t => ({ up: .93 + .05 * Math.sin(t * .9), rad: .070, on: 1 }), r: (a, t) => ({ up: .60 + .03 * Math.sin(t * 1.3 + a * 2), rad: -.066, tan: 0, on: 1 }) },
  { name: 'Crown', c: t => ({ up: .52, rad: .11, on: 1 }), r: (a, t) => ({ up: .80 + .05 * Math.sin(t * .8), rad: -.098, tan: 0, on: 1 }) },
  { name: 'Vortex', c: t => ({ up: .72 + .14 * Math.sin(t * 1.5), rad: .050, on: 1 }), r: (a, t) => ({ up: .55 + .24 * wave(a * 2 - t * 2.4), rad: -.050, tan: .125, on: 1 }) },
  { name: 'Leap', c: t => ({ up: .40, rad: .09, on: 1 }), r: (a, t) => { const k = (t * .62 - a / TAU * 2 + 9) % 1; return { up: .87, rad: -.150, tan: 0, on: k < .34 ? 1 : 0 }; } },
  { name: 'Waltz', c: t => ({ up: .55 + .35 * Math.max(0, Math.sin(t * 1.15)), rad: .060, on: 1 }), r: (a, t) => ({ up: .46 + .36 * wave(a * 3 + t * 1.7), rad: -.060 - .030 * Math.sin(t * .8), tan: .060 * Math.sin(t * .8), on: 1 }) },
];

export function createFountain(renderer, light, pipe, nodes, q, { reduced }) {
  const root = nodes.Fountain_Root, O = root.getWorldPosition(new T.Vector3()), U = light.U; U.uFnt.value.copy(O);
  const N = q.fountain.count; let res = Math.min(512, q.fountain.res);
  /* ---- particles, structure of arrays */
  const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N), pr = new Float32Array(N), pf = new Float32Array(N), pt = new Float32Array(N); let n = 0;
  const spacing = F.spacing * Math.sqrt(9000 / N), R0 = F.radius * Math.pow(9000 / N, .30);
  const emit = (x, y, z, a, b, c, r, foam) => { if (n >= N) return; px[n] = x; py[n] = y; pz[n] = z; vx[n] = a; vy[n] = b; vz[n] = c; pr[n] = r; pf[n] = foam; pt[n] = 0; n++; };
  const kill = i => { n--; px[i] = px[n]; py[i] = py[n]; pz[i] = pz[n]; vx[i] = vx[n]; vy[i] = vy[n]; vz[i] = vz[n]; pr[i] = pr[n]; pf[i] = pf[n]; pt[i] = pt[n]; };

  /* ---- pool */
  const PN = POOL_N, h = new Float32Array(PN * PN), hv = new Float32Array(PN * PN), fo = new Float32Array(PN * PN), mask = new Uint8Array(PN * PN), halfT = new Uint16Array(PN * PN * 2), cell = 2 * POOL_R / (PN - 1);
  for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) mask[j * PN + i] = Math.hypot(i / (PN - 1) * 2 - 1, j / (PN - 1) * 2 - 1) <= 1.0 ? 1 : 0;
  const poolTex = new T.DataTexture(halfT, PN, PN, T.RGFormat, T.HalfFloatType); poolTex.minFilter = poolTex.magFilter = T.LinearFilter; poolTex.needsUpdate = true;
  const hit = (x, z, amt, foam) => { const i = Math.round((x / POOL_R * .5 + .5) * (PN - 1)), j = Math.round((z / POOL_R * .5 + .5) * (PN - 1)); if (i < 1 || j < 1 || i > PN - 2 || j > PN - 2) return; const k = j * PN + i; h[k] -= amt; h[k - 1] -= amt * .5; h[k + 1] -= amt * .5; h[k - PN] -= amt * .5; h[k + PN] -= amt * .5; fo[k] = Math.min(1, fo[k] + foam); };
  function pool(dt) {
    const c2 = (F.waveSpeed / cell) ** 2, st = Math.max(1, Math.ceil(dt / .0042)), d = dt / st, damping = Math.exp(-F.waveDamping * d);
    for (let s = 0; s < st; s++) {
      for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) { const k = j * PN + i; if (!mask[k]) continue; const c = h[k], l = i && mask[k - 1] ? h[k - 1] : c, r = i < PN - 1 && mask[k + 1] ? h[k + 1] : c, u = j && mask[k - PN] ? h[k - PN] : c, b = j < PN - 1 && mask[k + PN] ? h[k + PN] : c; hv[k] = (hv[k] + c2 * (l + r + u + b - 4 * c) * d) * damping; }
      for (let k = 0; k < h.length; k++) h[k] += hv[k] * d;
    }
    let mean = 0, m = 0; for (let k = 0; k < h.length; k++) if (mask[k]) { mean += h[k]; m++; } mean /= m; const fd = Math.exp(-dt * 2.2);
    for (let k = 0; k < h.length; k++) { if (mask[k]) h[k] = clamp(h[k] - mean, -.0045, .0045); fo[k] *= fd; }
  }
  const poolUp = () => { for (let j = 0; j < PN; j++) for (let i = 0; i < PN; i++) { const k = j * PN + i; let v = h[k]; if (!mask[k]) { const x = i / (PN - 1) * 2 - 1, y = j / (PN - 1) * 2 - 1, l = 1 / Math.hypot(x, y) * .985; v = h[Math.round((y * l * .5 + .5) * (PN - 1)) * PN + Math.round((x * l * .5 + .5) * (PN - 1))]; } halfT[k * 2] = T.DataUtils.toHalfFloat(v); halfT[k * 2 + 1] = T.DataUtils.toHalfFloat(fo[k]); } poolTex.needsUpdate = true; };

  /* ---- jets */
  let prog = 0, prevProg = 0, blend = 1, clock = 0, auto = !reduced, autoT = F.programSeconds, acc = new Float32Array(JETS + 1), pumps = 1; const ball = { x: 0, y: -9, z: 0, r: 0, goal: 0, on: false }, mix2 = (a, b, k) => ({ up: lerp(a.up, b.up, k), rad: lerp(a.rad, b.rad, k), tan: lerp(a.tan || 0, b.tan || 0, k), on: k < .5 ? a.on : b.on });
  function jets(dt) {
    const A = PROGRAMS[prevProg], B = PROGRAMS[prog], k = blend * blend * (3 - 2 * blend);
    const c = mix2(A.c(clock), B.c(clock), k); let up = c.up * pumps;
    if (c.on && up > .1) { const per = 7; acc[JETS] += up * dt / spacing * per; while (acc[JETS] >= 1) { acc[JETS]--; const a = (((rnd() * 30) | 0) + clock * .25) / 30 * TAU + (rnd() - .5) * .05, f = rnd() * dt, s = 1 + (rnd() - .5) * .014, r = c.rad * (1 + (rnd() - .5) * .05); emit(Math.cos(a) * (.0056 + r * f), .0600 + up * f, Math.sin(a) * (.0056 + r * f), Math.cos(a) * r, up * s, Math.sin(a) * r, R0 * (.80 + rnd() * .3), 0); } }
    for (let j = 0; j < JETS; j++) {
      const a = j / JETS * TAU, p = mix2(A.r(a, clock), B.r(a, clock), k), v = p.up * pumps; if (!p.on || v < .1) { acc[j] = 0; continue; }
      const ca = Math.cos(a), sa = Math.sin(a), wob = Math.sin(clock * 7 + j * 2.1) * .004; acc[j] += v * dt / spacing * F.thick;
      while (acc[j] >= 1) { acc[j]--; const f = rnd() * dt, b = rnd() * TAU, o = Math.sqrt(rnd()) * .00065, rx = ca * p.rad - sa * (p.tan + wob), rz = sa * p.rad + ca * (p.tan + wob); emit(ca * RING + Math.cos(b) * o + rx * f, .0535 + v * f, sa * RING + Math.sin(b) * o + rz * f, rx + (rnd() - .5) * .010, v * (1 + (rnd() - .5) * .012), rz + (rnd() - .5) * .010, R0 * (.86 + rnd() * .22), 0); }
    }
  }
  function integrate(dt) {
    const g = F.gravity * dt, drag = 1 - .10 * dt; let splash = 0;
    for (let i = n - 1; i >= 0; i--) {
      pt[i] += dt; const old = pt[i] - .10, foamUp = old > 0 ? dt * .9 : 0; pf[i] = Math.min(1, pf[i] + foamUp * (.3 + pf[i]));
      if (pt[i] > .12) { const j = dt * .55 * Math.min(1, pt[i] * 2.2); vx[i] += (rnd() - .5) * j; vz[i] += (rnd() - .5) * j; }          // the jet starts to break up
      vy[i] = vy[i] * drag - g; vx[i] *= drag; vz[i] *= drag; px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;
      if (ball.r > .002) {
        const dx = px[i] - ball.x, dy = py[i] - ball.y, dz = pz[i] - ball.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < ball.r * ball.r) { const d = Math.sqrt(d2) || 1e-5, nx = dx / d, ny = dy / d, nz = dz / d, vn = vx[i] * nx + vy[i] * ny + vz[i] * nz; px[i] = ball.x + nx * ball.r; py[i] = ball.y + ny * ball.r; pz[i] = ball.z + nz * ball.r; if (vn < 0) { vx[i] -= vn * nx * 1.12; vy[i] -= vn * ny * 1.12; vz[i] -= vn * nz * 1.12; } const j = .10; vx[i] += (rnd() - .5) * j; vz[i] += (rnd() - .5) * j; pf[i] = Math.min(1, pf[i] + .10); if (pr[i] > R0 * .62) pr[i] *= .985; }
      }
      const y = py[i]; if (y > RIM + .004) continue; const r = Math.hypot(px[i], pz[i]);
      if (r < POOL_R) {
        if (y < LEVEL && vy[i] < 0) { const s = -vy[i]; hit(px[i], pz[i], F.impact * s * (pr[i] / R0) ** 2, .10 * s); if (rnd() < F.splash * s && splash < 90) { splash++; const a = rnd() * TAU, u = .10 + rnd() * .34 * s, o = .03 + rnd() * .13; px[i] += 0; py[i] = LEVEL + .001; vx[i] = Math.cos(a) * o; vz[i] = Math.sin(a) * o; vy[i] = u; pr[i] = R0 * (.34 + rnd() * .34); pf[i] = .75; pt[i] = .1; } else kill(i); }
      } else if (y < RIM && r < .100) { if (vy[i] < 0) { if (r < .0875) { px[i] *= .97; pz[i] *= .97; vx[i] *= -.25; vz[i] *= -.25; } else kill(i); } }
      else if (y < .0015) kill(i);
    }
  }

  /* ---- GPU side */
  const geo = new T.InstancedBufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  const aP = new T.InstancedBufferAttribute(new Float32Array(N * 4), 4), aV = new T.InstancedBufferAttribute(new Float32Array(N * 4), 4); aP.setUsage(T.DynamicDrawUsage); aV.setUsage(T.DynamicDrawUsage); geo.setAttribute('iP', aP); geo.setAttribute('iV', aV);
  const rt = o => new T.WebGLRenderTarget(res, res, { type: T.HalfFloatType, format: T.RedFormat, generateMipmaps: false, minFilter: T.NearestFilter, magFilter: T.NearestFilter, depthBuffer: false, ...o });
  const rtZ = rt({ depthBuffer: true }), rtA = rt(), rtB = rt(), rtT = new T.WebGLRenderTarget(res >> 1, res >> 1, { type: T.HalfFloatType, format: T.RGFormat, generateMipmaps: false, depthBuffer: false });
  const cd = { value: 1 }, org = { value: O };
  const SPLAT = `attribute vec4 iP, iV; uniform vec3 org; varying vec2 c; varying float r, z0, f; void main(){
    vec4 v = viewMatrix * vec4(org + iP.xyz, 1.); vec3 u = mat3(viewMatrix) * iV.xyz; float sp = length(u.xy); vec2 d = sp > .02 ? u.xy / sp : vec2(0., 1.); float k = 1. + min(sp * STRETCH, 1.9); r = iP.w * GROW; z0 = v.z; f = iV.w; c = position.xy;
    v.xy += (d * position.y * k + vec2(d.y, -d.x) * position.x) * r; gl_Position = projectionMatrix * v; }`;
  const mZ = new T.ShaderMaterial({ defines: { STRETCH: '1.7', GROW: '1.34' }, uniforms: { org, cd }, vertexShader: SPLAT, fragmentShader: 'varying vec2 c; varying float r, z0, f; uniform float cd; uniform mat4 projectionMatrix; void main(){ float d = dot(c, c); if (d > 1.) discard; float z = z0 + sqrt(1. - d) * r; gl_FragDepth = (projectionMatrix[2][2] * z + projectionMatrix[3][2]) / -z * .5 + .5; gl_FragColor = vec4(-z - cd, 0., 0., 1.); }' });
  const mT = new T.ShaderMaterial({ defines: { STRETCH: '1.7', GROW: '1.42' }, depthTest: false, depthWrite: false, transparent: true, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, uniforms: { org }, vertexShader: SPLAT, fragmentShader: 'varying vec2 c; varying float r, z0, f; void main(){ float d = dot(c, c); if (d > 1.) discard; float t = (1. - d) * (1. - d); gl_FragColor = vec4(t * r * 260., t * f, 0., 1.); }' });
  const mS = new T.ShaderMaterial({ depthTest: false, depthWrite: false, defines: { K: q.fountain.blur }, uniforms: { t: { value: null }, dir: { value: new T.Vector2() }, rp: { value: 4 }, rw: { value: R0 } }, vertexShader: 'varying vec2 v; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 v; uniform sampler2D t; uniform vec2 dir; uniform float rp, rw; void main(){
    float c = texture2D(t, v).r; if (c > .5) { gl_FragColor = vec4(1.); return; } float s = c, w = 1., st = max(1., rp * 1.7 / float(K));
    for (int i = 1; i <= K; i++) { float o = float(i) * st, g = exp(-o * o / (rp * rp * 1.3)); for (int k = -1; k <= 1; k += 2) { float a = texture2D(t, v + dir * o * float(k)).r, d = (a - c) / (rw * 2.6), q = g * exp(-d * d) * step(a, .5); s += a * q; w += q; } } gl_FragColor = vec4(s / w); }` });
  const fit = want => { const r = clamp(Math.round(want / 128) * 128, 384, q.fountain.res); if (Math.abs(r - res) < 128) return; res = r; for (const t of [rtZ, rtA, rtB]) t.setSize(r, r); rtT.setSize(r >> 1, r >> 1); cU.texel.value = 1 / r; };
  const splat = new T.Mesh(geo, mZ), quad = new T.Mesh(new T.PlaneGeometry(2, 2), mS), scP = new T.Scene(), scQ = new T.Scene(), camQ = new T.Camera(); splat.frustumCulled = quad.frustumCulled = false; scP.add(splat); scQ.add(quad);

  const led = { i: 0, cur: new T.Vector3(...F.leds[0].c), level: 1 }, lampOcc = { value: 1 };
  const COMMON = { ...U, uRef: { value: pipe.refr.texture }, uRefM: pipe.refr.matrix, uH: { value: poolTex }, uLv: { value: LEVEL } };
  /* droplets and jets */
  const cU = { ...COMMON, tZ: { value: rtA.texture }, tT: { value: rtT.texture }, crop: { value: new T.Vector4(0, 0, 1, 1) }, cInvP: { value: new T.Matrix4() }, cW: { value: new T.Matrix4() }, cVP: { value: new T.Matrix4() }, cd, texel: { value: 1 / res } };
  const water = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    transparent: true, depthWrite: false, defines: { TAPS: 4, WIDTH: '.300' }, uniforms: cU, vertexShader: 'varying vec2 v; uniform vec4 crop; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(crop.xy + position.xy * crop.zw, 0., 1.); }',
    fragmentShader: /* glsl */`${GLSL}
      varying vec2 v; uniform sampler2D tZ, tT, uRef; uniform samplerCube uEnvCube; uniform mat4 cInvP, cW, projectionMatrix; uniform float cd, texel; uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo;
      vec3 vp(vec2 u, float z){ vec4 p = cInvP * vec4(u * 2. - 1., 0., 1.); vec3 d = p.xyz / p.w; return d / -d.z * (cd + z); }
      float Z(vec2 u){ vec2 g = u / texel - .5, i = floor(g), f = g - i; vec4 a = vec4(texture2D(tZ, (i + .5) * texel).r, texture2D(tZ, (i + vec2(1.5, .5)) * texel).r, texture2D(tZ, (i + vec2(.5, 1.5)) * texel).r, texture2D(tZ, (i + 1.5) * texel).r), w = vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y) * step(a, vec4(.5)); float s = dot(w, vec4(1.)); return s < .5 ? 1. : dot(a * step(a, vec4(.5)), w) / s; }
      void main(){
        float z = Z(v); vec2 th = texture2D(tT, v).rg; if (z > .5) discard;
        vec3 P = vp(v, z); float zl = Z(v - vec2(texel, 0.)), zr = Z(v + vec2(texel, 0.)), zd = Z(v - vec2(0., texel)), zu = Z(v + vec2(0., texel));
        vec3 dx = abs(zr - z) < abs(z - zl) ? vp(v + vec2(texel, 0.), zr) - P : P - vp(v - vec2(texel, 0.), zl), dy = abs(zu - z) < abs(z - zd) ? vp(v + vec2(0., texel), zu) - P : P - vp(v - vec2(0., texel), zd);
        vec3 n = normalize(cross(dx, dy)); if (n.z < 0.) n = -n;
        // the depth has a crack wherever two jets overlap, the thickness does not: most of the relief comes from its gradient
        vec2 e = vec2(texel * 2.6, 0.); vec2 g = vec2(texture2D(tT, v + e.xy).r - texture2D(tT, v - e.xy).r, texture2D(tT, v + e.yx).r - texture2D(tT, v - e.yx).r) / (2. * e.x * WIDTH); n = normalize(mix(n, normalize(vec3(-g * .0021, 1.)), .86)); float hole = step(.5, zl) + step(.5, zr) + step(.5, zd) + step(.5, zu);
        gl_FragDepth = (projectionMatrix[2][2] * P.z + projectionMatrix[3][2]) / -P.z * .5 + .5;
        vec3 W = (cW * vec4(P, 1.)).xyz, wn = normalize(mat3(cW) * n), V = normalize(cameraPosition - W); float nv = max(dot(wn, V), 0.), Fr = min(.03 + .97 * pow(1. - nv, 3.4), .72), foam = clamp(th.y / (th.x * 3.2 + .25), 0., 1.), t = clamp(th.x, 0., 2.); foam *= foam;
        vec3 toL = uLampPos - W; float dL = length(toL); toL /= dL; float eL = lampE(W, toL, dL);
        vec3 R = reflect(-V, wn), Rf = refract(-V, wn, 1. / 1.33);
        vec3 bg = texture2D(uRef, clamp(v + n.xy * (.040 + .022 * t) * vec2(1., 1.), .002, .998)).rgb;
        float core = smoothstep(.25, 1.3, t) * nv;                                      // clear water: dark where it is thick, bright along the edges
        vec3 refl = textureLod(uEnvCube, R, 1.2).rgb * uAmbLevel; if (R.z < -.05) refl += outside(R.xy / -R.z, 2.2, 0.) * 1.1;
        vec3 thru = textureLod(uEnvCube, Rf, 1.6).rgb * uAmbLevel; if (Rf.z < -.05) thru += outside(Rf.xy / -Rf.z, 1.6, 0.);
        float gl = pow(max(dot(R, toL), 0.), 240.) * 2.4 + pow(max(dot(Rf, toL), 0.), 26.) * .55 + pow(max(dot(R, toL), 0.), 14.) * .10;
        vec3 lampC = uLampCol * uLamp * eL; float y = W.y - uFnt.y - .049;
        // the lamps sit under the jets: light travels up inside them and leaks where the surface is broken
        vec3 ledC = uLed * (exp(-y * 20.) * .95 + .035) * (.020 + .38 * foam + .34 * pow(1. - nv, 2.6) + .020 * t);
        vec3 col = mix(bg * vec3(.94, .97, 1.), thru * .75 + bg * .30, .36) * (1. - Fr) * (1. - .30 * core) + refl * Fr * 1.7 + lampC * min(gl, 1.6) + ledC;
        vec3 white = lampC * (.30 + .70 * max(dot(wn, toL) * .6 + .4, 0.)) * .95 + vec3(.030, .032, .036) * uAmbLevel + winE(W, wn) * .9 + screenE(W, wn) * .8 + uLed * .10 * (exp(-y * 11.) + .12);
        col = mix(col, white, foam * .55); col += uWin * (.05 + .25 * Fr);
        float wd = distance(W, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)); vec3 clay = vec3(.46, .45, .435) * (lampC * max(dot(wn, toL), 0.) * 1. + vec3(.075, .076, .08) * (.55 + .45 * wn.y) * uAmbLevel + screenE(W, wn));
        col = mix(col, clay, mode.x); float a = smoothstep(.04, .62, th.x) * (1. - mode.y); if (a < .02) discard; gl_FragColor = vec4(col, a);
      }`,
  })); water.frustumCulled = false; water.renderOrder = 4; water.name = 'Fountain_Jets';

  /* the pool: displaced disc, refraction from the frame copy, caustics from the curvature of the surface */
  const surface = nodes.Fountain_Water; surface.renderOrder = 2; surface.frustumCulled = false;
  surface.material = new T.ShaderMaterial({
    defines: { TAPS: 4 }, uniforms: COMMON,
    vertexShader: `uniform sampler2D uH; varying vec3 W; varying vec2 l; void main(){ l = position.xz; vec3 p = position; p.y += texture2D(uH, l / ${(2 * POOL_R).toFixed(5)} + .5).r; vec4 w = modelMatrix * vec4(p, 1.); W = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`${GLSL}
      varying vec3 W; varying vec2 l; uniform sampler2D uH, uRef; uniform samplerCube uEnvCube; uniform mat4 uRefM; uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo;
      const float E = ${(cell * 1.6).toFixed(6)};
      vec2 hs(vec2 p){ return texture2D(uH, p / ${(2 * POOL_R).toFixed(5)} + .5).rg; }
      float mic(vec2 p){ return (sin(p.x * 420. + uSt * 5. + sin(p.y * 310.)) + sin(p.y * 510. - uSt * 4.3 + sin(p.x * 270. + uSt))) * .000022; }
      void main(){
        vec2 c = hs(l); float a = hs(l - vec2(E, 0.)).r, b = hs(l + vec2(E, 0.)).r, d = hs(l - vec2(0., E)).r, e = hs(l + vec2(0., E)).r; const float SL = .42; float m0 = mic(l);
        vec3 N = normalize(vec3(SL * (a - b) / (2. * E) + (m0 - mic(l + vec2(.001, 0.))) * 120., 1., SL * (d - e) / (2. * E) + (m0 - mic(l + vec2(0., .001))) * 120.)), V = normalize(cameraPosition - W); float curv = (a + b + d + e - 4. * c.r) / (E * E);
        float nv = max(dot(N, V), 0.), Fr = .02 + .98 * pow(1. - nv, 5.), r = length(l); vec3 R = reflect(-V, N), T_ = refract(-V, N, 1. / 1.33);
        vec3 hitp = W + T_ * (.030 / max(-T_.y, .25)); vec4 q = uRefM * vec4(hitp, 1.); vec4 q0 = uRefM * vec4(W, 1.); vec2 u = mix(q0.xy / q0.w, q.xy / q.w, .35) * .5 + .5 + N.xz * vec2(.022, -.022);
        vec3 bed = texture2D(uRef, clamp(u, .002, .998)).rgb; float ca = clamp(1. + curv * .011, .55, 2.6); bed *= mix(1., ca, .75) * vec3(.80, .92, .96);
        // glow of the lamps scattered by water and bubbles
        float g1 = exp(-pow((r - .067) / .013, 2.)), g2 = exp(-pow((r - .030) / .011, 2.)); vec3 glow = uLed * (.020 + .060 * g1 + .045 * g2) * (.75 + .5 * ca * .5) * (1. + 2.2 * c.g);
        vec3 toL = uLampPos - W; float dL = length(toL); toL /= dL; vec3 lampC = uLampCol * uLamp * lampE(W, toL, dL);
        vec3 refl = textureLod(uEnvCube, R, 1.).rgb * uAmbLevel + screenMirror(W, V, N, .04) + windowMirror(W, V, N, .10) * 1.1;
        vec3 col = (bed + glow) * (1. - Fr) + refl * Fr + lampC * (pow(max(dot(R, toL), 0.), 420.) * 3.2 + pow(max(dot(R, toL), 0.), 30.) * .10);
        float foam = smoothstep(.05, .9, c.g); vec3 white = lampC * .75 + vec3(.028) * uAmbLevel + uLed * .10 + winE(W, vec3(0., 1., 0.)); col = mix(col, white, foam * .45); col += uWin * .05;
        float edge = smoothstep(.0846, .0828, r); col = mix(col * .55 + lampC * .06, col, edge);
        float wd = distance(W, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)); col = mix(col, vec3(.40, .39, .38) * (lampC * max(dot(N, toL), 0.) + vec3(.07) * uAmbLevel), mode.x);
        vec2 gr = abs(fract(l / ${(cell * 2).toFixed(6)}) - .5) / fwidth(l / ${(cell * 2).toFixed(6)}); float ln = 1. - min(min(gr.x, gr.y), 1.); col = mix(col, vec3(.02) + vec3(1., .70, .43) * ln * (.22 + abs(c.r) * 260.), mode.y);
        gl_FragColor = vec4(col, 1.);
      }`,
  });

  /* wire mode: the solver's own view, particles coloured by speed, inside their domain */
  const dots = new T.Mesh(geo, new T.ShaderMaterial({
    transparent: true, depthWrite: false, defines: { STRETCH: '.0', GROW: '.62' }, uniforms: { org, uWave: U.uWave, uModeFrom: U.uModeFrom, uModeTo: U.uModeTo },
    vertexShader: SPLAT.replace('varying float r, z0, f;', 'varying float r, z0, f; varying vec3 wp; varying float sp_;').replace('gl_Position', 'wp = org + iP.xyz; sp_ = length(iV.xyz); gl_Position'),
    fragmentShader: `varying vec2 c; varying float r, z0, f; varying vec3 wp; varying float sp_; uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo; void main(){ float d = dot(c, c); if (d > 1.) discard; float k = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, distance(wp, uWave.xyz) - uWave.w)).y; if (k < .01) discard;
      float s = clamp(sp_ / .95, 0., 1.); vec3 a = vec3(.03, .16, .95), b = vec3(.02, .85, .95), e = vec3(.35, 1., .30), g = vec3(1., .80, .10), h = vec3(1., .16, .06); vec3 q = s < .25 ? mix(a, b, s * 4.) : s < .5 ? mix(b, e, s * 4. - 1.) : s < .75 ? mix(e, g, s * 4. - 2.) : mix(g, h, s * 4. - 3.); gl_FragColor = vec4(q * (1.15 - .55 * d), k); }`,
  })); dots.frustumCulled = false; dots.renderOrder = 4; dots.visible = false;

  /* ---- frame */
  const centre = O.clone().add(new T.Vector3(0, .105, 0)), RADIUS = .150, tmp = new T.Matrix4(); let alpha = 0;
  function upload() { const P = aP.array, V = aV.array; for (let i = 0, k = 0; i < n; i++, k += 4) { P[k] = px[i]; P[k + 1] = py[i]; P[k + 2] = pz[i]; P[k + 3] = pr[i]; V[k] = vx[i]; V[k + 1] = vy[i]; V[k + 2] = vz[i]; V[k + 3] = pf[i]; } geo.instanceCount = n; for (const a of [aP, aV]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; } poolUp(); }
  const api = {
    root, surface, water, dots, centre, radius: RADIUS, get count() { return n; }, get program() { return prog; }, get names() { return PROGRAMS.map(p => p.name); }, get auto() { return auto; }, set auto(v) { auto = v; autoT = F.programSeconds; }, rate: 1, ball,
    setProgram(i, byHand = true) { if (byHand) auto = false; prevProg = prog; prog = (i + PROGRAMS.length) % PROGRAMS.length; blend = 0; return PROGRAMS[prog].name; },
    setLed(i) { led.i = (i + F.leds.length) % F.leds.length; return F.leds[led.i]; }, get led() { return led.i; },
    /** cursor in the fountain's own space, or null */
    touch(p, hard) { if (!p) { ball.goal = 0; ball.on = false; return; } ball.goal = hard ? F.ball[1] : F.ball[0]; if (!ball.on) { ball.x = p.x; ball.y = p.y; ball.z = p.z; } ball.on = true; ball.tx = p.x; ball.ty = p.y; ball.tz = p.z; },
    simulate(dt) {
      const s = Math.min(dt, .05) * this.rate; const lc = F.leds[led.i].c, k = 1 - Math.exp(-dt * 3); led.cur.x += (lc[0] - led.cur.x) * k; led.cur.y += (lc[1] - led.cur.y) * k; led.cur.z += (lc[2] - led.cur.z) * k; U.uLed.value.copy(led.cur).multiplyScalar(F.ledLevel);
      ball.r = damp(ball.r, ball.goal, 14, dt); if (ball.on) { const m = 1 - Math.exp(-dt * 20); ball.x += (ball.tx - ball.x) * m; ball.y += (ball.ty - ball.y) * m; ball.z += (ball.tz - ball.z) * m; }
      if (s < 1e-5) return false; clock += s; blend = Math.min(1, blend + s / 1.3); if (auto) { autoT -= s; if (autoT < 0) { autoT = F.programSeconds; this.setProgram(prog + 1, false); } }
      const st = Math.max(1, Math.ceil(s / .0125)); for (let i = 0; i < st; i++) { jets(s / st); integrate(s / st); } pool(s); upload(); return true;
    },
    /** splat, smooth; uses the very camera crop of the refraction copy */
    render(rcam, crop, px_) {
      if (px_) fit(px_);
      const a = renderer.autoClear, cc = renderer.getClearColor(new T.Color()), ca = renderer.getClearAlpha(); renderer.autoClear = false; cd.value = rcam.position.distanceTo(centre); const pxPerM = res / (2 * RADIUS);
      splat.material = mZ; renderer.setRenderTarget(rtZ); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.render(scP, rcam);
      splat.material = mT; renderer.setRenderTarget(rtT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scP, rcam);
      mS.uniforms.rp.value = Math.max(1.2, R0 * pxPerM * 2.0); let src = rtZ; for (let i = 0; i < q.fountain.passes; i++) { mS.uniforms.t.value = src.texture; mS.uniforms.dir.value.set(1 / res, 0); renderer.setRenderTarget(rtB); renderer.render(scQ, camQ); mS.uniforms.t.value = rtB.texture; mS.uniforms.dir.value.set(0, 1 / res); renderer.setRenderTarget(rtA); renderer.render(scQ, camQ); src = rtA; }
      renderer.setRenderTarget(null); renderer.setClearColor(cc, ca); renderer.autoClear = a; cU.crop.value.copy(crop); cU.cInvP.value.copy(rcam.projectionMatrixInverse); cU.cW.value.copy(rcam.matrixWorld);
    },
    warm(sec = 1.4) { for (let t = 0; t < sec; t += .0125) { clock += .0125; jets(.0125); integrate(.0125); if (((t / .0125) | 0) % 3 === 0) pool(.0375); } upload(); },
    dispose() { [rtZ, rtA, rtB, rtT, poolTex, geo].forEach(x => x.dispose()); [mZ, mT, mS, water.material, surface.material, dots.material].forEach(x => x.dispose()); },
  };
  api.warm(); return api;
}
