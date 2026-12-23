/* ============================================================
   The window. Two views outside, night storm and day rain, share one sheet of wet glass.
   1. OUTSIDE  night: the far bank, the street lamp and the trees are Cycles renders (night light and lightning light apart), put together every
               frame with driving clouds, waves with the lights of the town in them, trees bending in the gusts and lightning.
               day: a mountainside under low cloud, rendered in Cycles in three layers: hills and sky, cloud and mist, the trees in front.
               The cloud drifts, sheets of rain cross the valley, the branches move.
               Over both falls rain that is really there: thousands of drops in depth.
               Everything that shows the outdoors (pane, drops, mirrors, fountain) looks the result up by direction.
   2. GLASS    stays clear: the view behind it is not bent. On it sit three sizes of water: a fine spray that only glints, still
               droplets, and drops that hit, merge, run and wipe a lane through the spray, leaving a string of beads. Now and then a thin
               broken rivulet comes down from the top edge. Breath on the inside can be wiped with the cursor.
   One gust drives it all: rain slant, trees, waves, how much water hits the glass.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { STORM, LIGHT } from './config.js';
import { GLSL, OUT, DAY } from './lighting.js';
import { clamp, damp, lerp } from './state.js';

const X0 = -.17, Y0 = .800, W = 1.42, H = 1.30, GZ = -.7585;                         // simulated part of the pane, metres
const SHORE = -14 / 330;                                                              // where the far bank meets the water, tan
const MAX_EQ = 104, SRC_COLOR = 202, rnd = Math.random;
const QUAD = 'varying vec2 u; void main(){ u = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';

/** tileable noise: R G slope of a wave field, B its height, A another height */
function noiseTexture(n = 128) {
  const d = new Uint8Array(n * n * 4), f = [[], [], [], []], TAU = Math.PI * 2, waves = [];
  for (let i = 0; i < 30; i++) { const a = rnd() * TAU, k = 1 + 12 * Math.pow(rnd(), 1.4), kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k); if (kx || ky) waves.push([kx, ky, 1 / Math.pow(Math.hypot(kx, ky), 1.05), rnd() * TAU, i % 2]); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let h = 0, g = 0, sx = 0, sy = 0; for (const [kx, ky, a, p, o] of waves) { const q = (kx * i + ky * j) / n * TAU + p, s = Math.sin(q), c = Math.cos(q) * a; if (o) g += s * a; else h += s * a; sx += c * kx; sy += c * ky; } f[0].push(sx); f[1].push(sy); f[2].push(h); f[3].push(g); }
  f.forEach((a, c) => { const s = Math.sqrt(a.reduce((q, v) => q + v * v, 0) / a.length) * 5; a.forEach((v, i) => { d[i * 4 + c] = clamp(v / s + .5, 0, 1) * 255; }); });
  const t = new T.DataTexture(d, n, n); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export function createStorm(renderer, light, q, { reduced }) {
  const U = light.U, Q = q.storm, res = Q.res, N = Q.drops, half = { type: T.HalfFloatType, generateMipmaps: false, depthBuffer: false };
  const noise = noiseTexture();
  const rtOut = new T.WebGLRenderTarget(Q.view, Math.round(Q.view * 2 / 3), { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, wrapS: T.MirroredRepeatWrapping, wrapT: T.ClampToEdgeWrapping, depthBuffer: false });
  const rtFog = new T.WebGLRenderTarget(res >> 1, Math.round(res * H / W / 2), { ...half, format: T.RGFormat });
  const rtTrail = new T.WebGLRenderTarget(res, Math.round(res * H / W), { ...half, format: T.RedFormat });
  const rtBeads = new T.WebGLRenderTarget(Q.tile, Q.tile, { depthBuffer: true, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping }), TILE = .34;
  U.uOut.value = rtOut.texture; const NM = new T.Vector3(1.5, 0, 0), DM = new T.Vector3(1.6, 0, 0), RM = new T.Vector3(1.5, 0, 0), have = { night: false, day: false };      // zoom and shift: which direction of a picture appears at which direction of the view
  const cam = new T.OrthographicCamera(0, 1, 1, 0, -1, 1), scene = new T.Scene();
  const S = { uNight: { value: null }, uFore: { value: null }, uFl: { value: null }, uSky: { value: null }, uBack: { value: null }, uCloud: { value: null }, uMist: { value: null }, uNear: { value: null }, uNz: { value: noise }, uOutR: U.uOutR, uNM: { value: NM }, uDM: { value: DM }, uRM: { value: RM }, uDay: U.uDay, uGain: { value: LIGHT.day.out }, uBolt: U.uBolt, uBoltR: U.uBoltR, uFlash: U.uFlash, uSt: U.uSt, uWind: { value: new T.Vector4(.6, 0, 0, 0) }, uFall: { value: 0 } };

  /* ---------- 1. outside ---------- */
  const compose = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms: S, depthTest: false, depthWrite: false, defines: { REFL: q.lite ? 2 : 5 }, vertexShader: QUAD,
    fragmentShader: /* glsl */`
      varying vec2 u; uniform sampler2D uNight, uFore, uFl, uSky, uNz, uBolt; uniform vec4 uFlash, uBoltR, uWind, uOutR; uniform vec3 uNM; uniform float uSt;
      const vec4 R = vec4(${OUT.x.toFixed(3)}, ${OUT.y.toFixed(3)}, ${OUT.w.toFixed(3)}, ${OUT.h.toFixed(3)}); const float SHORE = ${SHORE.toFixed(5)}; const vec3 FC = vec3(.62, .77, 1.);
      vec3 dec(vec3 c){ return c * c * c * 9.; } vec2 pic(vec2 d, vec3 m){      // view direction (tangents) -> place in the wrapped picture; close to its border the picture is stretched, so it never ends and never repeats
        vec2 h = R.zw * .5, x = (vec2(atan(d.x), d.y / sqrt(1. + d.x * d.x)) * m.x + m.yz - R.xy - h) / h, a = abs(x), k = vec2(.90, .72);
        return R.xy + h + h * mix(x, sign(x) * (k + (1. - k) * (1. - exp((k - a) / (1. - k)))), step(k, a));
      }
      // sky and far bank, without the river
      vec3 far(vec2 p, float lod){
        float ty = R.y + p.y * R.w, a = textureLod(uSky, vec2(p.x * .92 + uWind.y * .65, p.y * .82 + .10), lod).r, b = textureLod(uSky, vec2(p.x * 1.42 + .37 + uWind.y * 1.24, p.y * 1.10), lod).r, c = a * .62 + b * .38, land = textureLod(uSky, p, max(lod - 1., 0.)).g;
        vec2 d = (p - uFlash.xy) * vec2(3.53, 1.); float fall = 1. / (1. + dot(d, d) * 7.), f = textureLod(uFl, p, lod).r, up = max(ty, 0.);
        vec3 s = vec3(.0090, .0135, .0230) * (.22 + 1.9 * c * c) + vec3(.026, .021, .020) * exp(-up / .075) * (.20 + c) + FC * uFlash.z * (c * c * 1.7 + .05) * fall;
        vec2 k = (p - uBoltR.xy) / uBoltR.zw; float bo = 0.; if (uFlash.w > .002 && min(k.x, k.y) > 0. && max(k.x, k.y) < 1.) bo = uFlash.w * textureLod(uBolt, k, max(lod - 1., 0.)).r * smoothstep(1., .62, k.y);
        vec3 n = dec(textureLod(uNight, p, lod).rgb); vec4 w = textureLod(uNz, p * vec2(12., 3.3) + vec2(uSt * .23, uSt * .61), 0.); n *= 1. - .34 * land * smoothstep(.45, .80, w.b);   // sheets of rain pass in front of the lights
        return s * (1. - land) + n + FC * uFlash.z * f * f * mix(fall, 1., .5) * 1.05 + vec3(.80, .88, 1.) * bo;      // it strikes the river, in front of the town
      }
      void main(){
        vec2 t = pic(uOutR.xy + u * uOutR.zw, uNM), pu = (t - R.xy) / R.zw; vec3 col; float gust = uWind.x;
        if (t.y > SHORE) col = far(pu, 0.);
        else {                                                                      // the river: every pixel mirrors a tall stretch of the far bank, broken up by the waves
          float D = 14. / -t.y; vec2 g = vec2(t.x * D, D); float near = smoothstep(330., 70., D);
          vec4 a = texture2D(uNz, g / vec2(23., 34.) + vec2(uSt * .055, uSt * .035)), b = texture2D(uNz, g.yx / vec2(17., 9.) - vec2(uSt * .07, uSt * .11)), c = texture2D(uNz, g / vec2(140., 90.) + vec2(uSt * .012, 0.));
          vec2 sl = (a.rg - .5) + (b.gr - .5) * .7; float rough = .55 + .9 * c.b * (.6 + .5 * gust), m = 2. * SHORE - t.y; vec3 r = vec3(0.); float ws = 0.;
          float j = .5 + (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) - .5) * .7;
          for (int i = 0; i < REFL; i++){ float h = (float(i) + j) / float(REFL), w = exp(-h * 2.3); r += far((vec2(t.x + sl.x * .010 * (1. + h), max(m + (h * h * .26 + sl.y * .045 * near * (1. + 2. * h)) * rough, SHORE + .002)) - R.xy) / R.zw, 2.2 + 1.8 * h) * w; ws += w; }
          float sn = clamp(-t.y * 1.1 + sl.y * .22, .01, 1.), F = .03 + .97 * pow(1. - sn, 5.); col = r / ws * F * (.50 + 1.0 * mix(.5, a.b * .5 + b.b * .5, near));
          float crest = smoothstep(.60, .88, a.b * .6 + b.b * .5 + (gust - .6) * .10) * near; col += (vec3(.0026, .0046, .0072) + FC * uFlash.z * .040) * (.4 + 1.2 * a.b) + crest * (vec3(.0080, .0090, .0110) + FC * uFlash.z * .16);
          col = mix(far(pu + vec2(0., .012), 1.), col, smoothstep(0., -.0035, t.y - SHORE));
        }
        // the street lamp glows through wet air, more when the rain thickens
        vec2 lp = t - vec2(.2585, -.0345); float veil = texture2D(uNz, vec2((t.x + t.y * .22 * gust) * 2.6, t.y * .9 + uSt * 1.35)).a, ll = dot(lp, lp);
        col += vec3(1., .74, .46) * (.0052 / (1. + ll * 900.) + .0011 / (1. + ll * 60.)) * (.55 + .9 * veil); col += (vec3(.0016, .0017, .0020) + FC * uFlash.z * .030) * veil * veil * 2.;
        // trees: trunks lean with the gust, leaves shiver on top of it; the lamp post stays where it is
        float hgt = pow(clamp((t.y + .46) / .60, 0., 1.4), 1.5), lag = texture2D(uNz, vec2(t.x * .55 - uSt * .085, t.y * .3 + uSt * .021)).b; vec4 lf = texture2D(uNz, t * 5.5 - vec2(uSt * .85, uSt * .23)), lf2 = texture2D(uNz, t * 15. - vec2(uSt * 1.7, -uSt * .6));
        vec2 d = vec2((lag * 1.5 - .28) * .042, -.008 * lag) * hgt * gust + ((lf.rg - .5) * .013 + (lf2.rg - .5) * .0050) * (.25 + gust) * hgt;
        vec2 uf = pu - d / R.zw; float sw = min(texture2D(uFl, pu).b, texture2D(uFl, uf).b); uf = mix(pu, uf, step(.5, sw));
        vec4 fo = texture2D(uFore, uf); float ff = texture2D(uFl, uf).g; vec3 fc = min(dec(fo.rgb), vec3(3.2)) * (sw > .5 ? .82 + .36 * lf.b : 1.) + FC * uFlash.z * ff * ff * .95; col = mix(col, fc, fo.a);
        gl_FragColor = vec4(col * ${LIGHT.night.out.toFixed(2)}, 1.);
      }`,
  })); compose.frustumCulled = false;
  const D4 = [DAY.x, DAY.y, DAY.w, DAY.h].map(v => v.toFixed(3)).join(', ');
  const composeDay = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    uniforms: S, depthTest: false, depthWrite: false, transparent: true, vertexShader: QUAD,
    fragmentShader: /* glsl */`
      varying vec2 u; uniform sampler2D uBack, uCloud, uMist, uNear, uNz; uniform vec4 uOutR, uWind; uniform vec3 uDM; uniform float uSt, uDay, uGain;
      const vec4 R = vec4(${D4}); vec3 dec(vec3 c){ return pow(c, vec3(2.2)) * ${DAY.max.toFixed(2)}; } vec2 pic(vec2 d, vec3 m){      // view direction (tangents) -> place in the wrapped picture; close to its border the picture is stretched, so it never ends and never repeats
        vec2 h = R.zw * .5, x = (vec2(atan(d.x), d.y / sqrt(1. + d.x * d.x)) * m.x + m.yz - R.xy - h) / h, a = abs(x), k = vec2(.90, .72);
        return R.xy + h + h * mix(x, sign(x) * (k + (1. - k) * (1. - exp((k - a) / (1. - k)))), step(k, a));
      }
      vec4 mist(vec2 p){ vec4 m = texture2D(uMist, p); return vec4(dec(m.rgb) * m.a, m.a); }
      void main(){
        vec2 t = pic(uOutR.xy + u * uOutR.zw, uDM), p = (t - R.xy) / R.zw, g = (t + vec2(.66, .36)) / vec2(1.32, .82); const vec2 K = vec2(1.32 / 2.40, 1.); float gust = uWind.x; vec4 hill = texture2D(uBack, p); vec3 col = dec(hill.rgb);
        // cloud: the wind carries it along; two copies, half a period apart, take turns so it never jumps back
        vec4 n1 = texture2D(uNz, g * vec2(1.3, .9) + vec2(uSt * .0012, 0.)), n2 = texture2D(uNz, g * vec2(3.3, 2.5) - vec2(uSt * .0021, uSt * .0007));
        vec2 f = (vec2(.034, .003) + (n1.rg - .5) * vec2(.026, .022) + (n2.rg - .5) * .012) * K; float a = fract(uSt / 44.), b = fract(uSt / 44. + .5);
        vec4 m = mix(mist(p - f * (a - .5)), mist(p - f * (b - .5)), abs(1. - 2. * a)); float thin = clamp(.80 + .55 * (n1.b * .6 + n2.a * .4), .7, 1.15); m *= mix(thin, 1., smoothstep(.75, .97, m.a)); m *= min(1., 1. / max(m.a, .001));
        vec3 sky = mix(dec(texture2D(uCloud, p - f * (a - .5) * 1.5).rgb), dec(texture2D(uCloud, p - f * (b - .5) * 1.5).rgb), abs(1. - 2. * a)); col = mix(sky, col * (1. - m.a) + m.rgb, hill.a);      // sky and mist move, the ridge between them does not
        // sheets of rain crossing the valley
        float sh = smoothstep(.50, .84, texture2D(uNz, vec2(g.x * .85 + g.y * .30 - uSt * .013, g.y * .20 + uSt * .022)).b) * .6 + smoothstep(.55, .9, texture2D(uNz, vec2(g.x * 2.1 + g.y * .7 - uSt * .021, g.y * .5 + uSt * .06)).a) * .4; col = mix(col, vec3(.300, .318, .335), sh * (.07 + .16 * gust));
        // the trees in front: the crown leans with the gust, twigs shiver on top of it
        float hgt = .25 + smoothstep(-.36, .40, t.y), lag = texture2D(uNz, vec2(t.x * .55 - uSt * .085, t.y * .3 + uSt * .021)).b; vec4 l1 = texture2D(uNz, t * 5.5 - vec2(uSt * .55, uSt * .17)), l2 = texture2D(uNz, t * 15. - vec2(uSt * 1.1, -uSt * .45));
        vec2 d = vec2((lag * 1.5 - .45) * .016, -.004 * lag) * hgt * gust + ((l1.rg - .5) * .0058 + (l2.rg - .5) * .0020) * (.30 + gust); vec4 n = texture2D(uNear, p - d / R.zw);
        col = mix(col, dec(n.rgb) * (.90 + .20 * l1.b), n.a);
        // a little more depth than the wet air left in it, colour of a grey day
        float l = dot(col, vec3(.3, .6, .1)); col = mix(vec3(l), col, 1.22) * pow(max(l, .012) / .26, .13); gl_FragColor = vec4(col * uGain, uDay);
      }`,
  })); composeDay.frustumCulled = false;

  /* falling rain: every streak is a drop at its own distance, blurred by the shutter. A third of them fall around the lamp */
  const mk = n => { const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), b = new T.InstancedBufferAttribute(new Float32Array(n), 1); a.setUsage(T.DynamicDrawUsage); b.setUsage(T.DynamicDrawUsage); g.setAttribute('iA', a); g.setAttribute('iB', b); g.instanceCount = 0; return g; };
  const rainGeo = mk(Q.rain); for (let i = 0; i < Q.rain; i++) { rainGeo.attributes.iA.array.set([rnd(), rnd(), rnd(), rnd()], i * 4); rainGeo.attributes.iB.array[i] = rnd(); } rainGeo.instanceCount = Q.rain;
  const rain = new T.Mesh(rainGeo, new T.ShaderMaterial({
    uniforms: { ...S, px: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor,
    vertexShader: /* glsl */`
      attribute vec4 iA; attribute float iB; uniform vec4 uFlash, uWind, uOutR; uniform vec3 uRM; uniform float uFall, uDay, px; varying vec2 p; varying vec3 c;
      void main(){
        p = position.xy; vec2 e0 = atan(vec2(uOutR.x, uOutR.x + uOutR.z)); float cm = cos(max(max(e0.x, -e0.y), 0.)); vec2 r0 = vec2(e0.x, min(uOutR.y, uOutR.y * cm)) * uRM.x + uRM.yz, rs = vec2(e0.y - e0.x, uOutR.w * cm) * uRM.x; bool l = iB < .36 && uDay < .5; float z = l ? 17. + 13. * iA.z : 1.7 + 24. * iA.z * iA.z, vf = .84 + .32 * iA.w, wind = 1.4 + 6.2 * uWind.x;
        vec2 span = l ? vec2(.36, .40) : rs * 1.2, o = l ? vec2(.262, -.105) : r0 + rs * .5, f = vec2(fract(iA.x + uWind.z / (z * span.x)), 1. - fract(iA.y + uFall * vf / (z * span.y))), q = o + (f - .5) * span;
        vec2 e = l ? smoothstep(vec2(0.), vec2(.22), f) * smoothstep(vec2(1.), vec2(.78), f) : vec2(1.);
        vec2 L = vec2(wind, -9. * vf) * .030 / z, n = normalize(vec2(-L.y, L.x)); float w0 = .0012 / z, w = sqrt(w0 * w0 + .0010 * .0010 + px * px * .3);
        vec3 P = vec3(q * z, z) - vec3(6.55, -.85, 25.5); float d2 = dot(P, P);
        c = mix(vec3(1., .74, .46) * (26. / (d2 + 1.6) + .045) + vec3(.085, .098, .120) + vec3(.62, .77, 1.) * uFlash.z * 2.2, vec3(.92, .97, 1.03), uDay) * (w0 / w) * 1.25 * e.x * e.y;
        q += L * (p.y * .5) * (1. + w / length(L)) + n * p.x * w * 1.6; vec2 b = (q - uRM.yz) / uRM.x; b.x = clamp(b.x, -1.5, 1.5); vec2 v = vec2(tan(b.x), b.y / cos(b.x)); gl_Position = vec4((v - uOutR.xy) / uOutR.zw * 2. - 1., 0., 1.);
      }`,
    fragmentShader: 'varying vec2 p; varying vec3 c; void main(){ gl_FragColor = vec4(c * exp(-p.x * p.x * 3.2) * smoothstep(1., .55, abs(p.y)), 1.); }',
  })); rain.frustumCulled = false;

  /* ---------- 2. glass ---------- */
  const rect = { value: new T.Vector4(X0, Y0, W, H) };
  const SHAPE = 'float a = atan(p.y, p.x), tear = clamp(st - 1., 0., 1.); vec2 q = p; q.x /= mix(1., mix(1.05, .62, smoothstep(-.4, 1., p.y)), tear); float w = 1. + .06 * sin(a * 2. + s * 40.) + .045 * sin(a * 3. + s * 91.) + .02 * sin(a * 5. + s * 17.), d = dot(q, q) / (w * w);';
  const GLINT = `vec3 glow(vec2 t, vec3 w, vec3 toL, float dL){ vec3 a = outside(vec2(t.x, .16), 6., 0.), b = outside(vec2(t.x, -.03), 5.6, 0.); return (a * 1.7 + min(b, 1.2) * .85 + vec3(.017, .020, .026) * (1. - uDay)) * uGl + uLampCol * uLamp * .0065 / (dL * dL + .10); }`;
  const SOFT = `vec3 soft(vec2 t, float lod){ vec2 k = uOutR.zw; float l = max(lod + uOutL, 0.); vec2 sz = vec2(textureSize(uOut, 0)) / exp2(l), px = k / sz; vec2 c = (t - uOutR.xy) / px - .5, f = fract(c), f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1. - f) * (1. - f) * (1. - f) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3, a = w0 + w1, b = w2 + w3, o0 = (w1 / a - 1. - f) * px, o1 = (w3 / b + 1. - f) * px;
    return (outside(t + vec2(o0.x, o0.y), lod, 0.) * a.x + outside(t + vec2(o1.x, o0.y), lod, 0.) * b.x) * a.y + (outside(t + vec2(o0.x, o1.y), lod, 0.) * a.x + outside(t + vec2(o1.x, o1.y), lod, 0.) * b.x) * b.y; }`;
  const beadMat = new T.ShaderMaterial({
    uniforms: { rect: { value: new T.Vector4(0, 0, TILE, TILE) }, rmax: { value: .0019 } },
    vertexShader: 'attribute vec4 iA; attribute float iB; uniform vec4 rect; varying vec2 p; varying float s, r, st; void main(){ p = position.xy * 1.15; s = iB; r = iA.z; st = iA.w; vec2 q = iA.xy + vec2(p.x, p.y * iA.w) * iA.z; gl_Position = vec4((q - rect.xy) / rect.zw * 2. - 1., 0., 1.); }',
    fragmentShader: `varying vec2 p; varying float s, r, st; uniform float rmax; void main(){ ${SHAPE} if (d > 1.) discard; vec2 n = q / w * (.30 + .70 * d); gl_FragDepth = 1. - clamp(sqrt(1. - d) * r / rmax, 0., 1.) * .98; gl_FragColor = vec4(n * .5 + .5, s, 1.); }`,
  });
  // moving drops are world-space quads: crisp at any distance, each an upside-down picture of the river
  const lens = new T.ShaderMaterial({
    transparent: true, depthWrite: false, defines: { TAPS: 4 }, uniforms: { ...U },
    vertexShader: `attribute vec4 iA; attribute float iB; varying vec2 p; varying float s, st; varying vec3 vW; void main(){ p = position.xy * 1.2; s = iB; st = iA.w; vW = vec3(iA.xy + vec2(p.x, p.y * iA.w) * iA.z, ${GZ.toFixed(4)}); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`,
    fragmentShader: `${GLSL}
      varying vec2 p; varying float s, st; varying vec3 vW; uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo;
      ${GLINT}
      void main(){
        ${SHAPE} float e = fwidth(d), al = smoothstep(1. + e * .5, 1. - e, d); if (al < .01) discard;
        float rr = sqrt(d); vec2 n = q / w * (.30 + .70 * d); vec3 V = normalize(vW - cameraPosition); vec2 t = V.xy / max(-V.z, .05), tt = t - n * vec2(.40, .30); float lod = log2(max(length(vec2(dFdx(p.x), dFdy(p.x))) * 380., 1.5));
        vec3 toL = uLampPos - vW; float dL = length(toL); toL /= dL; vec3 g = glow(t, vW, toL, dL);
        // the world upside down: dark river on top, sky along the lower rim, a dark line where the surface turns away
        vec3 col = min(outside(tt, min(lod, 5.5), 0.), 1.6) * mix(1.02, mix(.50, .92, smoothstep(.10, .55, e)), smoothstep(.62, 1., rr));
        vec2 u = q / max(rr, .001) / w; float arc = smoothstep(.50, .74, rr) * smoothstep(1.02, .84, rr) * smoothstep(.25, .85, -u.y + .16 * sin(s * 40.)); col += g * arc * 2.6;
        vec2 a1 = q - vec2(-.34 + .12 * s, .40), a2 = q - vec2(.30, .46 - .1 * s); col += g * (exp(-dot(a1, a1) * 60.) * 1.9 + exp(-dot(a2, a2) * 90.) * 1.2);
        vec3 N3 = normalize(vec3(n * .9, .55)); col += uLampCol * uLamp * pow(max(dot(N3, normalize(toL - V)), 0.), 220.) * .9 / (dL * dL + .05);
        float wd = distance(vW, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)); col = mix(col, vec3(.10) * (.4 + .6 * N3.z) + uWin * .12, mode.x); col = mix(col, vec3(1., .70, .43) * smoothstep(.55, .95, d) * .5, mode.y);
        gl_FragColor = vec4(col, al * mix(.55, .92, smoothstep(.35, .8, rr)));
      }`,
  });
  const drops = new T.Mesh(mk(N), lens); drops.frustumCulled = false; drops.renderOrder = 1; drops.name = 'Window_Drops';

  /* breath and beads: dst' = s + dst (1 - s) grows back, dst' = dst (1 - s) wipes. R breath on the inside, G fine beads outside.
     tracks: one height map; running water is stamped into it (the higher value wins) and it dries evenly */
  const pass = (frag, dst, src, o = {}) => new T.ShaderMaterial({ side: T.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: T.CustomBlending, blendEquation: o.eq || T.AddEquation, blendSrc: src, blendDst: dst, uniforms: o.u || {}, vertexShader: o.v || QUAD, fragmentShader: frag });
  const full = m => { const o = new T.Mesh(new T.PlaneGeometry(2, 2), m); o.frustumCulled = false; return o; }, kGrow = { value: new T.Vector2(1, 1) }, kDry = { value: 1 };
  const grow = full(pass('uniform vec2 k; void main(){ gl_FragColor = vec4(k, 0., 1.); }', T.OneMinusSrcColorFactor, T.OneFactor, { u: { k: kGrow } })), dry = full(pass('uniform float k; void main(){ gl_FragColor = vec4(k); }', SRC_COLOR, T.ZeroFactor, { u: { k: kDry } }));
  const WN = 96, DISC = 'attribute vec4 iA; attribute float iB; uniform vec4 rect; varying vec2 p; varying float s, k; void main(){ p = position.xy; s = iB; k = iA.w; vec2 q = iA.xy + p * iA.z; gl_Position = vec4((q - rect.xy) / rect.zw * 2. - 1., 0., 1.); }', wipeGeo = mk(WN);
  /* fine spray: too small to show a picture of anything, so the tile holds what is left of it: R the light it catches, G how much it veils, B when it appears */
  const rtSpray = new T.WebGLRenderTarget(Q.tile >> 1, Q.tile >> 1, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping }), SPRAY = .21;
  const sprayMat = pass('varying vec2 p; varying float s, k; void main(){ float d = dot(p, p); if (d > 1.) discard; float r = sqrt(d), a = smoothstep(.35, .7, r) * smoothstep(1., .8, r) * smoothstep(-.1, .8, -p.y / max(r, .01)); vec2 o = p - vec2(-.2, .42); gl_FragColor = vec4((a + .8 * exp(-dot(o, o) * 14.)) * k, smoothstep(1., .7, r), s, 1.); }', T.OneMinusSrcAlphaFactor, T.OneFactor, { u: { rect: { value: new T.Vector4(0, 0, SPRAY, SPRAY) } }, v: DISC });
  const disc = m => { const o = new T.Mesh(wipeGeo, m); o.frustumCulled = false; return o; };
  const wipe = disc(pass('varying vec2 p; varying float s, k; void main(){ float d = dot(p, p); if (d > 1.) discard; float a = smoothstep(1., s > .5 ? .25 : .55, d) * k; gl_FragColor = s > .5 ? vec4(a, a, 0., 1.) : vec4(a * .35, a, 0., 1.); }', T.OneMinusSrcColorFactor, T.ZeroFactor, { u: { rect }, v: DISC }));
  const wipeT = disc(pass('varying vec2 p; varying float s, k; void main(){ float d = dot(p, p); if (d > 1. || s < .5) discard; gl_FragColor = vec4(smoothstep(1., .3, d) * k); }', T.OneMinusSrcColorFactor, T.ZeroFactor, { u: { rect }, v: DISC }));
  const SN = 900, segGeo = mk(SN), segs = new T.Mesh(segGeo, pass('varying vec2 p; varying float h, l; void main(){ vec2 q = vec2(p.x, max(abs(p.y) - l, 0.) / (1. - l)); float d = dot(q, q); if (d > 1.) discard; gl_FragColor = vec4(h * sqrt(1. - d)); }', T.OneFactor, T.OneFactor, { eq: MAX_EQ, u: { rect },
    v: 'attribute vec4 iA; attribute float iB; uniform vec4 rect; varying vec2 p; varying float h, l; void main(){ p = position.xy; float r = floor(iB) * 1e-5; h = fract(iB) * 1.02; vec2 d = iA.zw - iA.xy; float L = length(d); vec2 t = L > 1e-6 ? d / L : vec2(0., -1.); l = L * .5 / (L * .5 + r); vec2 q = (iA.xy + iA.zw) * .5 + t * p.y * (L * .5 + r) + vec2(-t.y, t.x) * p.x * r; gl_Position = vec4((q - rect.xy) / rect.zw * 2. - 1., 0., 1.); }' })); segs.frustumCulled = false;
  const draw = (mesh, target, clear) => { scene.children.length = 0; scene.add(mesh); renderer.setRenderTarget(target); if (clear) { renderer.setClearColor(clear[0], clear[1]); renderer.clear(); } renderer.render(scene, cam); };
  const keep = f => { const c = renderer.getClearColor(new T.Color()), a = renderer.getClearAlpha(), au = renderer.autoClear; renderer.autoClear = false; f(); renderer.autoClear = au; renderer.setClearColor(c, a); renderer.setRenderTarget(null); };
  const NEUTRAL = new T.Color().setRGB(.5, .5, 0, T.NoColorSpace), BLACK = new T.Color(0, 0, 0);

  keep(() => {                                                                        // still droplets, drawn once into a tile
    const M = Q.beads, g = mk(M * 2), A = g.attributes.iA.array, B = g.attributes.iB.array; let n = 0;
    for (let i = 0; i < M; i++) { const r = .00055 + .0013 * Math.pow(rnd(), 3.2), x = rnd() * TILE, y = rnd() * TILE, s = rnd(), put = (a, b) => { if (n < M * 2) { A.set([a, b, r, 1 + rnd() * .16], n * 4); B[n++] = s; } }; put(x, y); if (x < r * 1.3) put(x + TILE, y); if (x > TILE - r * 1.3) put(x - TILE, y); if (y < r * 1.3) put(x, y + TILE); if (y > TILE - r * 1.3) put(x, y - TILE); }
    g.instanceCount = n; draw(new T.Mesh(g, beadMat), rtBeads, [NEUTRAL, 0]); g.dispose();
    const K = Q.spray, gs = mk(K * 2), As = gs.attributes.iA.array, Bs = gs.attributes.iB.array; n = 0;
    for (let i = 0; i < K; i++) { const r = .00014 + .00040 * Math.pow(rnd(), 3.), x = rnd() * SPRAY, y = rnd() * SPRAY, s = rnd(), k = .35 + .65 * rnd(), put = (a, b) => { if (n < K * 2) { As.set([a, b, r, k], n * 4); Bs[n++] = s; } }; put(x, y); if (x < r) put(x + SPRAY, y); if (x > SPRAY - r) put(x - SPRAY, y); if (y < r) put(x, y + SPRAY); if (y > SPRAY - r) put(x, y - SPRAY); }
    gs.instanceCount = n; const ms = new T.Mesh(gs, sprayMat); ms.frustumCulled = false; draw(ms, rtSpray, [BLACK, 0]); gs.dispose(); sprayMat.dispose(); draw(grow, rtFog, [NEUTRAL, 1]); renderer.setRenderTarget(rtTrail); renderer.setClearColor(BLACK, 0); renderer.clear();
  });

  /* ---- water on the pane */
  const D = [], ST = [], stamps = []; let seg = 0, spawn = 0, gust = .6, gustT = .8, gustLeft = 2, clock = 0, growT = 0, dryT = 0, hotA = .34, hotB = .98; const RC = STORM.runFrom, scaleN = N / 900;
  const add = (x, y, r, v = 0) => {
    if (D.length >= N) { let k = -1; for (let i = 0; i < 9; i++) { const j = rnd() * D.length | 0; if (D[j].r <= RC && (k < 0 || D[j].t > D[k].t)) k = j; } if (k < 0) return null; D[k] = D[D.length - 1]; D.pop(); }      // the oldest one has dried by now
    const d = { x, y, r, v, s: rnd(), t: v ? 1 : 0, hold: rnd(), goal: 0, lean: 0, trail: 0, wob: rnd() * 6, px: x, py: y }; D.push(d); return d;
  };
  /** one streak of water in the track map: from, to, radius, height 0..1 */
  const stamp = (x0, y0, x1, y1, r, h) => { if (seg >= SN) return; segGeo.attributes.iA.array.set([x0, y0, x1, y1], seg * 4); segGeo.attributes.iB.array[seg++] = Math.round(r * 1e5) + clamp(h, .02, .97); };
  const someX = () => (rnd() < .68 ? hotA + rnd() * (hotB - hotA) : X0 + rnd() * W);
  function hit() {                                                                    // a raindrop meets the glass
    const x = someX(), y = Y0 + .02 + rnd() * H, r = .0007 + .0025 * Math.pow(rnd(), 2.5);
    for (const e of D) { const dx = e.x - x, dy = e.y - y, m = e.r + r * .8; if (dx * dx + dy * dy < m * m) { e.r = Math.min(.0046, Math.cbrt(e.r ** 3 + r ** 3)); if (e.t > .3) e.t = .06; return; } }
    add(x, y, r); if (r > .0021) for (let i = 2 + (rnd() * 4 | 0); i--;) { const a = rnd() * 6.28, k = r * (1.6 + rnd() * 1.8); add(x + Math.cos(a) * k, y + Math.sin(a) * k, r * (.14 + rnd() * .16)); }
  }
  const meander = (s, y) => s.x + .020 * Math.sin(y * 4.1 + s.p) + .012 * Math.sin(y * 13 + s.p * 3) + .0068 * Math.sin(y * 31 + s.p * 7) * Math.sin(y * 9 + s.p) + .0030 * Math.sin(y * 83 + s.p * 5) * Math.sin(y * 23 + s.p * 2);
  function newStream(s = {}) { return Object.assign(s, { x: someX(), p: rnd() * 60, r: .0008 + rnd() * .0007, top: Y0 + H + .01, y: Y0 + H, tail: .10 + rnd() * .30, v: .30 + rnd() * .5, go: 0, beads: 0, wait: .4 + rnd() * 5 }); }
  for (let i = 0; i < Q.streams; i++) ST.push(newStream());
  function simulate(dt) {
    clock += dt; gustLeft -= dt; if (gustLeft < 0) { gustLeft = 1.6 + rnd() * 4.5; gustT = .25 + rnd() * rnd() * 1.1; } gust = damp(gust, gustT, 1.3, dt);
    const w = S.uWind.value; w.x = gust; w.y += dt * (.0035 + .0040 * gust); w.z += dt * (1.4 + 6.2 * gust); S.uFall.value += dt * 9; if (S.uFall.value > 5000) { S.uFall.value = 0; w.z = 0; }
    spawn += dt * STORM.rain * scaleN * (.45 + 1.1 * gust); while (spawn > 1) { spawn--; hit(); }
    for (const s of ST) {                                                             // a thin rivulet: runs in fits and starts, its tail tears into beads
      if (s.wait > 0) { s.wait -= dt * (.5 + gust); continue; } s.go -= dt; if (s.go < 0) { s.go = .08 + rnd() * .5; s.now = rnd() < .28 ? .06 : s.v * (.6 + rnd() * .9); }
      const y1 = s.y - s.now * dt, x0 = meander(s, s.y), x1 = meander(s, y1); const f = .5 + .5 * Math.sin(y1 * 47 + s.p) * Math.sin(y1 * 19 + s.p * 4); stamp(x0, s.y, x1, y1, s.r * (.45 + .85 * f), .30 + .62 * f); if (stamps.length < WN - 14) stamps.push([x1, y1, s.r * 3.4, .9, 0]);
      s.beads += s.y - y1; if (s.beads > .012) { s.beads = -.03 * rnd() * rnd(); add(x1 + (rnd() - .5) * s.r, y1 + .012, .0005 + .0008 * rnd() * rnd(), 1e-6); } s.y = y1; if (s.y < Y0 - .02) newStream(s);
    }
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i]; if (!d) continue; d.t += dt; if (d.r <= RC) { d.v = 0; continue; }
      d.hold -= dt; if (d.hold < 0) { d.hold = .12 + rnd() * .7; d.lean = (rnd() - .5) * .34 * rnd(); d.goal = rnd() < .20 ? .02 : (d.r - RC) * 150 + .06 + rnd() * .16; }              // heavy enough to run: stick, slip, stick
      d.v = damp(d.v, d.goal || .05, 6, dt); const s = d.v * dt; d.y -= s; d.x += (d.lean + Math.sin(d.y * 41 + d.wob) * .16 + Math.sin(d.y * 103 + d.wob * 3) * .20 * Math.sin(d.y * 17 + d.wob) + (gust - .5) * .14) * s; d.trail += s; d.r -= s * STORM.shed;
      const ny = d.y + d.r * .4; if (d.py - ny > .0025) { stamp(d.px, d.py, d.x, ny, d.r * (.34 + .22 * Math.sin(d.y * 60 + d.wob)), .56); if (stamps.length < WN - 14) stamps.push([d.x, ny, d.r * 1.5, 1, 0]); d.px = d.x; d.py = ny; }
      if (d.trail > d.r * (1.8 + 2.5 * d.s)) { d.trail = -d.r * 6 * rnd() * rnd(); if (rnd() < .8) add(d.x + (rnd() - .5) * d.r * .7, d.y + d.r * 2, d.r * (.16 + .30 * rnd() * rnd()), 1e-6); }
      for (let j = D.length - 1; j >= 0; j--) { const e = D[j]; if (e === d) continue; const dx = e.x - d.x, dy = e.y - d.y, m = d.r + e.r * .75; if (dx * dx + dy * dy * .7 < m * m && e.r <= d.r && dy < d.r) { d.r = Math.min(.0048, Math.cbrt(d.r ** 3 + e.r ** 3)); D.splice(j, 1); if (j < i) i--; } }
      if (d.y < Y0 - .012) { const k = D.indexOf(d); if (k >= 0) D.splice(k, 1); }
    }
  }
  function upload() {
    const A = drops.geometry.attributes.iA, B = drops.geometry.attributes.iB; let n = 0;
    for (const d of D) { const k = Math.exp(-d.t * 9), wob = k * Math.cos(d.t * 46) * .34, sx = (1 + wob) * Math.min(1, .55 + d.t * 14), sy = (1 - wob * .8) * (1.05 + Math.min(1.0, d.v * 3.6)); A.array.set([d.x, d.y, d.r * sx, sy / sx * Math.min(1, .55 + d.t * 14)], n * 4); B.array[n++] = d.s; }
    drops.geometry.instanceCount = n; A.needsUpdate = B.needsUpdate = true;
  }
  /** stamps → textures */
  function paint(dt) {
    growT += dt; dryT += dt;
    if (growT > .12) { kGrow.value.set(1 - Math.exp(-growT / STORM.fogBack), 1 - Math.exp(-growT / STORM.beadsBack)); growT = 0; draw(grow, rtFog); }
    if (dryT > .045) { kDry.value = Math.exp(-dryT / STORM.dry); dryT = 0; draw(dry, rtTrail); }
    if (stamps.length) { const A = wipeGeo.attributes.iA, B = wipeGeo.attributes.iB; let hand = false; stamps.forEach((v, i) => { A.array.set(v.slice(0, 4), i * 4); B.array[i] = v[4]; hand ||= v[4] > .5; }); wipeGeo.instanceCount = stamps.length; stamps.length = 0; A.needsUpdate = B.needsUpdate = true; draw(wipe, rtFog); if (hand) draw(wipeT, rtTrail); }
    if (seg) { segGeo.instanceCount = seg; segGeo.attributes.iA.needsUpdate = segGeo.attributes.iB.needsUpdate = true; draw(segs, rtTrail); seg = 0; }
  }

  /* ---------- lightning ---------- */
  const bc = document.createElement('canvas'); bc.width = 256; bc.height = 512; const g2 = bc.getContext('2d'), boltTex = new T.CanvasTexture(bc); boltTex.generateMipmaps = false; boltTex.minFilter = T.LinearFilter; U.uBolt.value = boltTex;
  let hotT = [.24, .35]; const pickDir = () => { const i = hotT.length > 2 && rnd() < .5 ? 2 : 0; return hotT[i] + rnd() * (hotT[i + 1] - hotT[i]); };
  let wanted = null, strikes = [], next = STORM.firstStrike, sheet = 3, lastStrike = -9, onThunder = () => {};
  function paintBolt() {
    g2.globalCompositeOperation = 'source-over'; g2.fillStyle = '#000'; g2.fillRect(0, 0, 256, 512); g2.globalCompositeOperation = 'lighter'; g2.lineCap = g2.lineJoin = 'round';
    const line = (x, y, x1, y1, w, depth) => {
      let pts = [[x, y], [x1, y1]]; for (let k = 0, a = Math.hypot(x1 - x, y1 - y) * .20; k < 6; k++, a *= .54) { const o = [pts[0]]; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], e = pts[i]; o.push([(p[0] + e[0]) / 2 + (rnd() - .5) * a, (p[1] + e[1]) / 2 + (rnd() - .5) * a * .4], e); } pts = o; }
      for (const [lw, al, bl] of [[w * 4.5, .10, 26], [w * 1.8, .35, 9], [w, 1, 3]]) { g2.strokeStyle = `rgba(255,255,255,${al})`; g2.lineWidth = lw; g2.shadowColor = '#fff'; g2.shadowBlur = bl; g2.beginPath(); pts.forEach((p, i) => (i ? g2.lineTo(p[0], p[1]) : g2.moveTo(p[0], p[1]))); g2.stroke(); }
      if (depth < 2) for (let i = 8; i < pts.length - 10; i += 6 + (rnd() * 14 | 0)) if (rnd() < .42) { const s = rnd() < .5 ? -1 : 1, l = (40 + rnd() * 110) / (depth + 1); line(pts[i][0], pts[i][1], pts[i][0] + s * l * .7, pts[i][1] + l, w * .45, depth + 1); }
    };
    line(128 + (rnd() - .5) * 60, 0, 128 + (rnd() - .5) * 60, 512, 1.9, 0); boltTex.needsUpdate = true;
  }
  /** tan-space x of the strike; at most one strike every 1.3 s and two soft pulses in it, far below any flicker limit */
  function strike(x, power = 1) {
    if (clock - lastStrike < 1.3) return false; lastStrike = clock; const w = .24, tx = clamp(Math.atan(x ?? pickDir()) * NM.x + NM.y, OUT.x + .02, OUT.x + OUT.w - .02), ux = (tx - OUT.x) / OUT.w, v0 = (SHORE - OUT.y) / OUT.h;
    if (!reduced) paintBolt(); U.uBoltR.value.set(ux - w / OUT.w / 2, v0, w / OUT.w, .56); U.uFlash.value.x = ux; U.uFlash.value.y = v0 + .22 + rnd() * .1;
    strikes.push({ t: clock, k: power * (.8 + rnd() * .4), bolt: !reduced }); onThunder(.5 + rnd() * 1.4, power); return true;
  }
  /** lightning somewhere behind the clouds: a slow faint glow, no bolt and no thunder */
  function glimmer() { if (clock - lastStrike < 2.6) return; U.uFlash.value.x = (Math.atan(U.uOutR.value.x + rnd() * U.uOutR.value.z) * NM.x + NM.y - OUT.x) / OUT.w; U.uFlash.value.y = .45 + rnd() * .4; strikes.push({ t: clock, k: .10 + rnd() * .16, far: true }); }
  const level = { sky: 0, bolt: 0 };
  function lightning() {
    let s = 0, b = 0; strikes = strikes.filter(k => clock - k.t < 2.6);
    for (const k of strikes) {
      const t = clock - k.t; if (reduced) { s += k.k * .5 * Math.sin(Math.min(1, t / 1.8) * Math.PI) ** 2; continue; } if (k.far) { s += k.k * Math.sin(Math.min(1, t / .9) * Math.PI) ** 2 * (.8 + .2 * Math.sin(t * 17)); continue; }
      const a = Math.min(1, t / .025) * Math.exp(-t / .10), c = t > .36 ? Math.min(1, (t - .36) / .03) * Math.exp(-(t - .36) / .30) * .62 : 0; s += k.k * (a + c); b += k.k * (Math.min(1, t / .015) * Math.exp(-t / .13) + (t > .36 ? Math.exp(-(t - .36) / .12) * .5 : 0));
    }
    level.sky = s; level.bolt = b; U.uFlash.value.z = s * STORM.flash; U.uFlash.value.w = b * STORM.bolt; const f = s * STORM.flashLight; U.uWin.value.set(STORM.cityLight[0] + f * .62, STORM.cityLight[1] + f * .75, STORM.cityLight[2] + f);
  }

  /* ---------- the pane ---------- */
  const material = new T.ShaderMaterial({
    uniforms: { ...U, uFog: { value: rtFog.texture }, uTrail: { value: rtTrail.texture }, uBeads: { value: rtBeads.texture }, uSpray: { value: rtSpray.texture }, uNz: S.uNz, uWind: S.uWind, uRectG: rect, uTx: { value: new T.Vector2(1 / rtTrail.width, 1 / rtTrail.height) } }, defines: { TAPS: 4 }, side: T.DoubleSide,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`${GLSL}
      varying vec3 vW; uniform sampler2D uFog, uBeads, uSpray, uTrail, uNz; uniform vec4 uRectG, uWave, uWind; uniform vec2 uModeFrom, uModeTo, uTx; ${GLINT} ${SOFT}
      void main(){
        vec2 g = (vW.xy - uRectG.xy) / uRectG.zw; vec3 V = normalize(vW - cameraPosition); vec2 t = V.xy / max(-V.z, .05); float in_ = step(g.x, 1.);
        vec2 fw = mix(vec2(.8, 1.), texture2D(uFog, g).rg, in_);
        // the glass itself is flat and clear: the view through it is only a little soft, never bent
        float pm = length(vec2(dFdx(vW.x), dFdy(vW.x))), lod = log2(max(pm * 290. / .0016, 1.));
        vec3 toL = uLampPos - vW; float dL = length(toL); toL /= dL; vec3 lit_ = glow(t, vW, toL, dL);
        // tracks: a flat film with two bright edges that dries into nothing
        float h = texture2D(uTrail, g).r * in_; vec2 dh = vec2(texture2D(uTrail, g + vec2(uTx.x, 0.)).r - texture2D(uTrail, g - vec2(uTx.x, 0.)).r, texture2D(uTrail, g + vec2(0., uTx.y)).r - texture2D(uTrail, g - vec2(0., uTx.y)).r) * in_; vec4 tz = texture2D(uNz, vW.xy * vec2(5.3, 7.1)), ty = texture2D(uNz, vW.yx * vec2(17., 9.) + .2); float brk = clamp(tz.b * .6 + ty.a * .7 - .15, 0., 1.), mt = smoothstep(.06 + .30 * brk, .22 + .38 * brk, h); vec2 nt = -dh * 1.6; nt /= max(1., length(nt)); float en = length(nt);
        // spray and still droplets: lanes run through them, and they sit in drifts, not evenly
        vec2 sp = vW.xy - uRectG.xy; float dr = texture2D(uNz, vW.xy * vec2(2.3, .62)).b * .65 + texture2D(uNz, vW.xy * vec2(6.1, 1.9) + .4).a * .35, dens = fw.g * smoothstep(.22, .74, dr + .10 * (uWind.x - .6)) * (1. - mt) * mix(1., .84, uDay);
        vec4 b = texture2D(uBeads, sp / ${TILE.toFixed(3)}, -.5); float bm = b.a * smoothstep(b.b - .10, b.b + .10, (.30 + .70 * dens) * fw.g * 1.05 - .04) * (1. - mt); vec2 nb = (b.rg - .5) * 2.; float ln = length(nb);
        vec4 s1 = texture2D(uSpray, sp / ${SPRAY.toFixed(3)}, -.7), s2 = texture2D(uSpray, sp.yx / ${(SPRAY * 1.37).toFixed(4)} + .31, -.7); vec2 sw = smoothstep(vec2(-.12), vec2(.12), vec2(dens) * 1.12 - vec2(s1.b / max(s1.a, .02), s2.b / max(s2.a, .02)));
        float spk = s1.r * sw.x + s2.r * sw.y * .8, veilS = (s1.g * sw.x + s2.g * sw.y) * (1. - bm);
        vec2 tt = t - nt * en * mt * vec2(.055, .040) * (1. - bm) - nb * bm * vec2(.40, .30);
        vec3 clear = bm > .5 ? outside(tt, clamp(lod, .5, 5.5), 0.) : soft(tt, uFoc), col = min(clear, mix(20., 1.6, bm)) * mix(1. - .30 * en * mt, mix(1.02, mix(.62, .90, smoothstep(.0005, .0015, pm)), smoothstep(.6, 1., ln)), bm);
        col = mix(col, outside(t, 4.2, 0.) * .90 + lit_ * .16, min(veilS, 1.) * .55); col = mix(col, outside(t, 4.6, 0.) + lit_ * .10, dens * dens * .20);      // between the specks there is mist too fine to see
        col += lit_ * (spk * (1. - bm) * 1.25 + bm * smoothstep(.45, .75, ln) * smoothstep(1.05, .85, ln) * smoothstep(.2, .85, -nb.y / max(ln, .01)) * 2.4 + smoothstep(.35, .95, en) * mt * (1. - bm) * (.26 + 2.4 * smoothstep(.42, .70, ty.b * .55 + tz.r * .45)) * (nt.x > 0. ? 1. : .55));
        vec2 n = nt * mt * (1. - bm) + nb * bm; float m = max(bm, min(veilS, 1.) * .3);
        vec3 N3 = normalize(vec3(n * .9, .55)), hv = normalize(toL - V); col += (bm + .5 * mt * en) * uLampCol * uLamp * pow(max(dot(N3, hv), 0.), 90.) * .32 / (dL * dL + .05);
        // breath on the inside gathers low and in the corners
        float low = smoothstep(1.36, .80, vW.y), fog = fw.r * mix(.035, .34, low * low) * (.72 + .28 * sin(vW.x * 9. + sin(vW.y * 7.) * 1.6));
        vec3 veil = outside(t, 5.4, 0.) * 1.02 + uWin * .035 + uLampTint * uLamp * .0030 / (dL * dL + .35) + vec3(.0016, .0018, .0022); col = mix(col, veil, fog);
        col += uLampTint * uLamp * .0055 * exp(-(vW.y - .80) * 4.5);                    // the lit desk in the pane
        float wd = distance(vW, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)); float seam = exp(-wd * wd * 5200.) * step(.002, uWave.w) * step(uWave.w, 2.9);
        col = mix(col, mix(vec3(.030, .031, .034), vec3(.150, .156, .166), uDay) * (1. + .6 * m) + uWin * .12, mode.x); col = mix(col, vec3(.0045, .0046, .005) + uWin * .02, mode.y); col += vec3(1., .62, .32) * seam * 1.1;
        col *= 1. + (ign(gl_FragCoord.xy) - .5) * .05; gl_FragColor = vec4(col, 1.);
      }`,
  });

  /* it has been raining for a while before anybody looks */
  keep(() => { for (let i = 0; i < 260; i++) { simulate(1 / 30); paint(1 / 30); } }); strikes = []; clock = 0; lastStrike = -9;

  /** moves (and if need be widens) the rectangle of view directions until everything the camera sees through the pane is in it: circling the fountain it looks far to the side */
  const ray = new T.Vector3();
  function reach(c, R) {
    c.updateMatrixWorld(); const p = c.position, dz = p.z - GZ; if (dz < .02) return; let l = 9, r = -9, b = 9, t = -9;
    for (let i = 0; i < 4; i++) { ray.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, .5).unproject(c).sub(p); const z = Math.max(-ray.z, .12 * ray.length()), x = ray.x / z, y = ray.y / z; l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y); }
    l = Math.max(l, (X0 - p.x) / dz) - .07; r = Math.min(r, (1.80 - p.x) / dz) + .07; b = Math.max(b, (Y0 - p.y) / dz) - .05; t = Math.min(t, (Y0 + H - p.y) / dz) + .05; if (r - l < .15 || t - b < .11) return;      // the pane is not in the picture
    R.z = Math.min(Math.max(R.z, r - l), 2.6); const px = R.z / rtOut.width, x = R.x; R.x = Math.min(Math.max(R.x, r - R.z), l); if (R.x !== x) R.x = Math.round(R.x / px) * px; const top = Math.max(R.y + R.w, t); R.y = Math.max(Math.min(R.y, b), -1); R.w = Math.min(top, 1.2) - R.y;
  }

  let wx = null;
  return {
    material, mesh: drops, drops: D, view: rtOut, uniforms: S, get level() { return level; }, get gust() { return gust; }, set onThunder(f) { onThunder = f; },
    /** pictures of the outdoors; each set is loaded when it is first needed */
    setPictures(kind, t) {
      const names = kind === 'day' ? ['uBack', 'uMist', 'uNear', 'uCloud'] : ['uNight', 'uFore', 'uFl', 'uSky']; t.forEach((x, i) => { if (!x) return; x.wrapS = x.wrapT = T.MirroredRepeatWrapping; x.needsUpdate = true; S[names[i]].value?.dispose(); S[names[i]].value = x; }); have[kind] = true;
    }, have,
    /** where the camera looks through the pane: blend of two entries of STORM.views. rect: view directions the picture has to cover; night, day: zoom and shift of the pictures; wet: metres of pane most of the water goes to; dir: view directions lightning may strike in */
    look(a, b, k, cam) {
      const R = U.uOutR.value, d = U.uDay.value, m = (v, x, y) => v.set(lerp(x[0], y[0], k), lerp(x[1], y[1], k), lerp(x[2], y[2], k)); R.set(...a.rect.map((v, i) => lerp(v, b.rect[i], k))); reach(cam, R); m(NM, a.night, b.night); m(DM, a.day, b.day); RM.lerpVectors(NM, DM, d);
      const c = k > .5 ? b : a; hotA = clamp(c.wet[0], X0, X0 + W - .1); hotB = clamp(c.wet[1], hotA + .1, X0 + W); hotT = c.dir; U.uOutL.value = Math.log2(rtOut.width / R.z / 1181); rain.material.uniforms.px.value = R.z * RM.x / rtOut.width;
    },
    /** resolution of the picture: near is for looking out of the window */
    resolve(v, near) { const px = near ? Q.near : Q.view, w = Math.round(Math.sqrt(px * px * .667 * v.rect[2] / v.rect[3]) / 2) * 2, h = Math.round(w * v.rect[3] / v.rect[2] / 2) * 2; if (w !== rtOut.width || h !== rtOut.height) rtOut.setSize(w, h); },
    calm() { strikes = strikes.filter(k => clock - k.t > .8); wanted = null; next = STORM.every[0] * .4; },      // the storm is over
    gustUp() { gustT = 1.45; gustLeft = 3.2; },
    /** a knock on the glass: everything loose around the finger lets go */
    knock(p) { for (const d of D) { const r = Math.hypot(d.x - p.x, d.y - p.y); if (r < .11 && rnd() < 1.1 - r * 6) { d.r = Math.max(d.r, RC + .0002 + rnd() * .0010); d.hold = r * 1.2; d.t = .06; } } for (let i = 0; i < 5; i++) add(p.x + (rnd() - .5) * .09, p.y + (rnd() - .5) * .06, RC + .0002 + rnd() * .0012); },
    strike, strikeAt(p, camera) { const d = p.clone().sub(camera.position), x = d.x / -d.z; if (!strike(x)) wanted = x; return true; },      // asked for right after another strike: it comes as soon as the pause is over
    /** cursor on the glass, world coordinates */
    wipeAt(p) {
      if (!p) { wx = null; return; } const n = wx ? Math.min(12, Math.ceil(Math.hypot(p.x - wx[0], p.y - wx[1]) / .008)) : 1;
      for (let i = 1; i <= n && stamps.length < WN; i++) { const k = i / n, a = wx || [p.x, p.y], x = a[0] + (p.x - a[0]) * k, y = a[1] + (p.y - a[1]) * k; stamps.push([x, y, .030, .55, 1]); if (wx) for (let j = D.length - 1; j >= 0; j--) { const d = D[j]; if ((d.x - x) ** 2 + (d.y - y) ** 2 < .00048) D.splice(j, 1); } } wx = [p.x, p.y];
    },
    update(dt, rate = 1) {
      const s = dt * rate, d = U.uDay.value; if (!reduced && s > 0) simulate(s); else if (reduced) clock += dt; U.uSt.value += reduced ? 0 : s;
      if (!reduced && rate > .2 && d < .3) { next -= dt; sheet -= dt; if (next < 0) { next = STORM.every[0] + rnd() * (STORM.every[1] - STORM.every[0]); strike(); } else if (sheet < 0) { sheet = STORM.sheet[0] + rnd() * (STORM.sheet[1] - STORM.sheet[0]); glimmer(); } }
      if (wanted !== null && (d > .5 || strike(wanted))) wanted = null;
      lightning(); upload(); keep(() => { paint(reduced ? 0 : s); if (d < 1 || !have.day) draw(compose, rtOut); if (d > 0 && have.day) draw(composeDay, rtOut); draw(rain, rtOut); });
    },
    dispose() { [rtOut, rtFog, rtTrail, rtBeads, rtSpray, noise, boltTex, ...['uBack', 'uCloud', 'uMist', 'uNear', 'uNight', 'uFore', 'uFl', 'uSky'].map(n => S[n].value).filter(Boolean)].forEach(x => x.dispose()); [material, lens, beadMat, grow.material, dry.material, wipe.material, wipeT.material, segs.material, compose.material, composeDay.material, rain.material].forEach(x => x.dispose()); [rainGeo, wipeGeo, segGeo, drops.geometry].forEach(x => x.dispose()); },
  };
}
