/* ============================================================
   Lighting: baked layers + one analytic lamp + the screen as a real light source
   Light maps carry independent layers (sqrt encoded):
     R ambient (soft boxes) · G desk lamp · B monitor glow, plus a grey map for the storm outside the window
   Static meshes read them; movable meshes are lit analytically with the same units,
   so nothing is ever lit twice.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { LIGHT } from './config.js';

const FAR = new T.Color(50, 50, 50);      // cleared depth: farther than anything on the desk
const v3 = a => new T.Vector3(...a);

export function createLighting(renderer, man, q) {
  const lamp = man.lights.LGT_Lamp, bounce = man.lights.LGT_LampBounce;
  const P = v3(lamp.position), D = v3(lamp.direction).normalize();

  /* ---- shadow cameras: "dyn" sees only movable props (it darkens the baked lamp layer), "all" sees everything (it shades the props) */
  const cam = new T.PerspectiveCamera(128, 1, .03, 3);
  cam.position.copy(P); cam.up.set(0, 0, -1); cam.lookAt(P.clone().add(D)); cam.updateMatrixWorld();
  const mkRT = () => new T.WebGLRenderTarget(q.shadow, q.shadow, { type: T.HalfFloatType, format: T.RedFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false });
  const rt = { dyn: mkRT(), all: mkRT() };
  const depthMat = new T.ShaderMaterial({
    side: T.DoubleSide, uniforms: { p: { value: P } },
    vertexShader: 'varying vec3 w; void main(){ vec4 q = modelMatrix * vec4(position,1.); w = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }',
    fragmentShader: 'varying vec3 w; uniform vec3 p; void main(){ gl_FragColor = vec4(distance(w, p), 0., 0., 1.); }',
  });

  const U = {
    uLampPos: { value: P }, uLampDir: { value: D }, uLampCol: { value: v3(LIGHT.lamp).multiplyScalar(LIGHT.lampIntensity) }, uLamp: { value: 0 }, uLampSpread: { value: LIGHT.lampSpread },
    uBouncePos: { value: v3(bounce.position) }, uBounceDir: { value: v3(bounce.direction) }, uBounceCol: { value: v3(LIGHT.bounce).multiplyScalar(bounce.energy_w / (Math.PI * Math.PI)) },
    uAmb: { value: v3(LIGHT.ambient) }, uAmbLevel: { value: LIGHT.ambientLevel }, uLampTint: { value: v3(LIGHT.lamp) },
    uShAll: { value: rt.all.texture }, uShDyn: { value: rt.dyn.texture }, uShMat: { value: new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse) }, uShTan: { value: Math.tan(64 * Math.PI / 180) },
    uScrTex: { value: null }, uScrPos: { value: new T.Vector3() }, uScrN: { value: new T.Vector3() }, uScrX: { value: new T.Vector3() }, uScrY: { value: new T.Vector3() }, uScrSize: { value: new T.Vector2(.284, .213) }, uScr: { value: 0 },
    uGlowCol: { value: v3([1, .43, .125]).multiplyScalar(6.5) }, uGlow: { value: 1 },
    uTime: { value: 0 },
    // the storm: written by storm.js, read by everything that is lit by the window or mirrors it
    uCity: { value: null }, uSky: { value: null }, uBolt: { value: null }, uBoltR: { value: new T.Vector4(0, 0, 1, 1) }, uFlash: { value: new T.Vector4(.5, .8, 0, 0) }, uSt: { value: 0 }, uWin: { value: new T.Vector3() }, uLMKw: { value: null },
    // the light under the water: written by fountain.js
    uLed: { value: new T.Vector3() }, uFnt: { value: new T.Vector3(0, -9, 0) },
    uWave: { value: new T.Vector4(0, 0, 0, 0) }, uModeFrom: { value: new T.Vector2() }, uModeTo: { value: new T.Vector2() },
  };

  /* ---- reflections: the same soft boxes Cycles used, captured once into a cube */
  const env = new T.Scene(); env.background = new T.Color(.0085, .009, .0105);
  const C = new T.Vector3(.05, .92, .05);
  for (const [n, l] of Object.entries(man.lights)) {
    if (l.type !== 'area' || ['LGT_LampBounce', 'LGT_WallWash', 'LGT_Window', 'LGT_Lightning'].includes(n)) continue;
    const m = new T.Mesh(new T.PlaneGeometry(l.size[0], l.size[1]), new T.MeshBasicMaterial({ color: new T.Color(...l.color_linear).multiplyScalar(l.radiance), side: T.DoubleSide }));
    const z = v3(l.direction).normalize(), x = v3(l.right).normalize(), y = new T.Vector3().crossVectors(z, x);
    m.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x, y, z)); m.position.copy(v3(l.position)).sub(C); env.add(m);
  }
  const slab = new T.Mesh(new T.PlaneGeometry(4, 2.4), new T.MeshBasicMaterial({ color: new T.Color(.034, .021, .014) })); slab.rotation.x = -Math.PI / 2; slab.position.set(0, .75 - C.y, .6); env.add(slab);
  const wall = new T.Mesh(new T.PlaneGeometry(5, 2.6), new T.MeshBasicMaterial({ color: new T.Color(.020, .0195, .020) })); wall.position.set(0, .4, -.67); env.add(wall);
  const cubeRT = new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const cc = new T.CubeCamera(.02, 12, cubeRT); cc.update(renderer, env);
  const pm = new T.PMREMGenerator(renderer); const pmrem = pm.fromCubemap(cubeRT.texture).texture; pm.dispose();
  env.traverse(o => o.geometry && (o.geometry.dispose(), o.material.dispose()));
  U.uEnvCube = { value: cubeRT.texture };

  let dirty = true;
  return {
    U, pmrem, cube: cubeRT.texture, invalidate: () => { dirty = true; }, lampPos: P,
    setScreenFrame(pos, n, x, y) { U.uScrPos.value.copy(pos); U.uScrN.value.copy(n); U.uScrX.value.copy(x); U.uScrY.value.copy(y); },
    renderShadows(scene, dynamic, statics) {
      if (!dirty) return; dirty = false;
      const was = scene.overrideMaterial, bg = scene.background, vis = new Map(), cc_ = renderer.getClearColor(new T.Color()), ca = renderer.getClearAlpha();
      scene.traverse(o => { if (o.isMesh || o.isLine || o.isPoints) { vis.set(o, o.visible); } });
      const pass = (target, set) => {
        vis.forEach((v, o) => { o.visible = v && set.has(o); });
        renderer.setRenderTarget(target); renderer.setClearColor(FAR, 1); renderer.clear(); renderer.render(scene, cam);
      };
      scene.overrideMaterial = depthMat; scene.background = null;
      pass(rt.dyn, dynamic); pass(rt.all, new Set([...dynamic, ...statics]));
      vis.forEach((v, o) => { o.visible = v; }); scene.overrideMaterial = was; scene.background = bg;
      renderer.setClearColor(cc_, ca); renderer.setRenderTarget(null);
    },
    dispose() { rt.dyn.dispose(); rt.all.dispose(); cubeRT.dispose(); pmrem.dispose(); },
  };
}

/* ---- GLSL shared by every lit material */
export const GLSL = /* glsl */`
uniform vec3 uLampPos, uLampDir, uLampCol, uBouncePos, uBounceDir, uBounceCol, uAmb, uLampTint, uScrPos, uScrN, uScrX, uScrY, uGlowCol;
uniform float uLamp, uLampSpread, uAmbLevel, uShTan, uScr, uGlow, uTime;
uniform vec2 uScrSize; uniform mat4 uShMat;
uniform sampler2D uShAll, uShDyn, uScrTex, uCity, uSky, uBolt, uLMKw; uniform vec4 uFlash, uBoltR; uniform vec3 uWin, uLed, uFnt; uniform float uSt;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
float lampShadow(sampler2D m, vec3 wp){
  vec4 c = uShMat * vec4(wp, 1.); if (c.w <= 0.) return 1.;
  vec2 p = c.xy / c.w; if (max(abs(p.x), abs(p.y)) > .985) return 1.;
  vec2 uv = p * .5 + .5; float d = distance(wp, uLampPos), a0 = ign(gl_FragCoord.xy) * 6.2832;
  float k = .5 / (uShTan * c.w), bias = .0035 + .004 * dot(p, p);
  float zs = 0., n = 0.;
  for (int i = 0; i < 6; i++){ float a = a0 + float(i) * 2.399963, r = sqrt((float(i) + .5) / 6.) * .030 * k; float z = textureLod(m, uv + vec2(cos(a), sin(a)) * r, 0.).r; if (z < d - bias) { zs += z; n += 1.; } }
  if (n < .5) return 1.;
  float pen = clamp((d - zs / n) / (zs / n) * .030, .0012, .050) * k, s = 0.;
  for (int i = 0; i < TAPS; i++){ float a = a0 + float(i) * 2.399963, r = sqrt((float(i) + .5) / float(TAPS)) * pen; s += step(d - bias, textureLod(m, uv + vec2(cos(a), sin(a)) * r, 0.).r); }
  return s / float(TAPS);
}
// irradiance / PI, the unit the light maps use
float lampE(vec3 wp, vec3 l, float d){ float c = max(dot(-l, uLampDir), 0.); return pow(c, uLampSpread) * smoothstep(.16, .34, c) / (d * d + .0006); }
vec3 screenE(vec3 wp, vec3 n){
  vec3 v = uScrPos - wp; float d2 = dot(v, v), d = sqrt(d2); v /= d;
  float cl = max(dot(-v, uScrN), 0.), cs = max(dot(n, v) * .85 + .15, 0.);
  return textureLod(uScrTex, vec2(.5), 9.).rgb * uScr * (uScrSize.x * uScrSize.y) * cl * cs / (3.1416 * d2 + .10);
}
vec3 screenMirror(vec3 wp, vec3 v, vec3 n, float rough){
  vec3 r = reflect(-v, n); float dn = dot(r, uScrN); if (dn > -.02) return vec3(0.);
  float t = dot(uScrPos - wp, uScrN) / dn; if (t < 0.) return vec3(0.);
  vec3 h = wp + r * t - uScrPos; vec2 q = vec2(dot(h, uScrX), dot(h, uScrY)) / uScrSize;
  float sp = rough * rough * t * 1.5 + .0015; vec2 e = sp / uScrSize, m = smoothstep(.5 + e, .5 - e, abs(q));
  return textureLod(uScrTex, clamp(q + .5, 0., 1.), log2(max(1., sp / uScrSize.x * 1024.))).rgb * m.x * m.y * uScr;
}
/* the night outside, looked up by view direction: t = (x, y) / -z of the ray. lod blurs it */
float rainFall(vec2 t, float s, float v){ t.x += t.y * .16; vec2 c = vec2(t.x * s, t.y * s * .055 + uSt * v); vec2 i = floor(c), f = fract(c); float h = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453); f.x += (h - .5) * .7; return smoothstep(.34, 0., abs(f.x - .5)) * smoothstep(0., .5, f.y) * smoothstep(1., .6, f.y) * step(.62, h); }
vec3 outside(vec2 t, float lod, float detail){
  vec2 u = (t - vec2(-.35, -.42)) / vec2(1.30, .8667); vec3 c = textureLod(uCity, u, lod).rgb; c *= c * c * 9.;
  float l2 = max(lod - 1., 0.); vec3 s = textureLod(uSky, u, l2).rgb; float cl = textureLod(uSky, u + vec2(uSt * .0016, 0.), l2).r * (1. - s.g);
  vec2 tg = u * vec2(48., 32.), ti = floor(tg), tf = tg - ti; float th = fract(sin(dot(ti, vec2(41.3, 289.1))) * 43758.5453);      // some of the lights flicker in the rain
  c *= 1. - .42 * s.g * step(.45, th) * 16. * tf.x * (1. - tf.x) * tf.y * (1. - tf.y) * (.5 + .5 * sin(uSt * (1.2 + th * 6.) + th * 61.));
  vec2 d = (u - uFlash.xy) * vec2(1.5, 1.); float fall = 1. / (1. + dot(d, d) * 8.);
  c += vec3(.60, .72, 1.) * uFlash.z * ((cl * cl * 1.6 + .05) * fall * (1. - s.g) + s.g * .035);
  if (detail > 0.) {
    vec2 b = (u - uBoltR.xy) / uBoltR.zw; if (uFlash.w > .002 && min(b.x, b.y) > 0. && max(b.x, b.y) < 1.) c += vec3(.80, .88, 1.) * uFlash.w * textureLod(uBolt, b, 0.).r * (1. - s.g);
    float r = rainFall(t, 95., 5.2) * .6 + rainFall(t + 3.7, 58., 6.4); c += r * (vec3(.0105, .0100, .0105) + vec3(.10, .12, .16) * uFlash.z * fall) * detail;
  }
  return c;
}
const vec4 WINR = vec4(-.155, 1.785, .770, 2.085); const vec3 WINL = vec3(.215, .445, -.868);
/* the window as a mirror image in glossy things; the monitor stands in the way of part of it */
vec3 windowMirror(vec3 wp, vec3 v, vec3 n, float rough){
  vec3 r = reflect(-v, n); if (r.z > -.03) return vec3(0.); float t = (-.62 - wp.z) / r.z; if (t < 0.) return vec3(0.);
  vec2 h = wp.xy + r.xy * t; float sp = rough * rough * t * 1.4 + .003; vec2 m = smoothstep(WINR.xz - sp, WINR.xz + sp, h) * smoothstep(WINR.yw + sp, WINR.yw - sp, h);
  if (m.x * m.y < .002) return vec3(0.);
  vec3 o = wp - (uScrPos - uScrN * .155 + uScrY * -.02), i = 1. / (vec3(dot(r, uScrX), dot(r, uScrY), dot(r, uScrN)) + 1e-5), a = -vec3(dot(o, uScrX), dot(o, uScrY), dot(o, uScrN)) * i, k = abs(i) * vec3(.195, .185, .165);
  float t0 = max(max(a.x - k.x, a.y - k.y), max(a.z - k.z, 0.)), t1 = min(min(a.x + k.x, a.y + k.y), a.z + k.z);
  return outside(r.xy / -r.z, clamp(log2(1. + rough * rough * 900.), .5, 8.), 0.) * m.x * m.y * (1. - smoothstep(-sp * .5, sp + .02, t1 - t0));
}
/* window light on things that move: shadowing comes from the light map of the table right below them */
vec3 winE(vec3 wp, vec3 n){ vec2 u = vec2(.004 + (wp.x + 1.35) / 2.7 * .992, .004 + clamp((.433 - wp.z) / .852, 0., 1.) * .5476); float l = textureLod(uLMKw, vec2(u.x, 1. - u.y), 1.5).r; return uWin * l * l * max(dot(n, WINL) * .85 + .15, 0.) / .53; }
`;
