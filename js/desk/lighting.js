/* ============================================================
   Lighting: nothing shines from behind the camera. The room is lit by the window, the lamp, the screen and the LED strips.
   Light maps: a colour map of the window light and what the room hands back (full strength = a rainy day; dimmed and tinted blue it is the night),
   and one with independent layers (logarithmic, see lightmaps.js): R how open a spot is, G desk lamp, B monitor glow; plus a grey map for lightning.
   Static meshes read them; movable meshes are lit analytically with the same units, so nothing is ever lit twice.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { LIGHT } from './config.js';
import { LM_DECODE } from './lightmaps.js';

const FAR = new T.Color(50, 50, 50);      // cleared depth: farther than anything on the desk
const v3 = a => new T.Vector3(...a);
export const OUT = { x: -1.25, y: -.24, w: 2.40, h: .68 }, DAY = { x: -1.20, y: -.36, w: 2.40, h: .82, max: 1.6 };      // the night and the day picture are wrapped around the eye: x azimuth in radians, y height over distance. Must match scripts/outside.py and outside_day.py

export function createLighting(renderer, man, q, room) {
  const lamp = man.lights.LGT_Lamp;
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
    uAmb: { value: new T.Vector3(1, 1, 1) }, uLampTint: { value: v3(LIGHT.lamp) },             // uAmb: strength and tint of the window light, see LIGHT.day / LIGHT.night
    uShAll: { value: rt.all.texture }, uShDyn: { value: rt.dyn.texture }, uShMat: { value: new T.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse) }, uShTan: { value: Math.tan(64 * Math.PI / 180) },
    uScrTex: { value: null }, uScrPos: { value: new T.Vector3() }, uScrN: { value: new T.Vector3() }, uScrX: { value: new T.Vector3() }, uScrY: { value: new T.Vector3() }, uScrSize: { value: new T.Vector2(.284, .213) }, uScr: { value: 0 },
    uGlowCol: { value: v3([1, .43, .125]).multiplyScalar(6.5) }, uGlow: { value: 1 },
    uTime: { value: 0 },
    // the storm: written by storm.js, read by everything that is lit by the window or mirrors it
    uOut: { value: null }, uOutL: { value: 0 }, uOutR: { value: new T.Vector4(-.2, -.2, .7, .45) }, uMir: { value: 1 }, uGl: { value: 1 }, uFoc: { value: 1.15 }, uDay: { value: 1 }, uBolt: { value: null }, uBoltR: { value: new T.Vector4(0, 0, 1, 1) }, uFlash: { value: new T.Vector4(.5, .8, 0, 0) }, uSt: { value: 0 }, uWin: { value: new T.Vector3() }, uLMKw: { value: null }, uLMKd: { value: null }, uLMKdS: { value: 1 },
    // the light under the water: written by fountain.js
    uLed: { value: new T.Vector3() }, uFnt: { value: new T.Vector3(0, -9, 0) },
    uWave: { value: new T.Vector4(0, 0, 0, 0) }, uModeFrom: { value: new T.Vector2() }, uModeTo: { value: new T.Vector2() },
  };

  /* ---- reflections: the room around the desk on a rainy day, a small Cycles panorama (scripts/room_pano.py). The window is left out, windowMirror adds it */
  const env = new T.Scene(), dome = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    side: T.DoubleSide, depthWrite: false, depthTest: false, uniforms: { t: { value: room }, k: { value: man.lightmaps.scales.room } },
    vertexShader: 'varying vec3 d; void main(){ d = transpose(mat3(viewMatrix)) * (inverse(projectionMatrix) * vec4(position.xy, 1., 1.)).xyz; gl_Position = vec4(position.xy, .5, 1.); }',
    fragmentShader: 'varying vec3 d; uniform sampler2D t; uniform float k; void main(){ vec3 n = normalize(d); vec3 c = textureLod(t, vec2(.5 + atan(n.x, -n.z) / 6.2831853, .5 + asin(clamp(n.y, -1., 1.)) / 3.14159265), 0.).rgb; gl_FragColor = vec4(c * c * k, 1.); }',
  })); dome.frustumCulled = false; env.add(dome);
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
uniform vec3 uLampPos, uLampDir, uLampCol, uAmb, uLampTint, uScrPos, uScrN, uScrX, uScrY, uGlowCol;
uniform float uLamp, uLampSpread, uShTan, uScr, uGlow, uTime;
uniform vec2 uScrSize; uniform mat4 uShMat;
uniform sampler2D uShAll, uShDyn, uScrTex, uOut, uLMKw, uLMKd; uniform vec4 uFlash, uOutR; uniform float uOutL, uMir, uGl, uFoc, uDay, uLMKdS; uniform vec3 uWin, uLed, uFnt; uniform float uSt;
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
/* the view outside, looked up by view direction: t = (x, y) / -z of the ray. lod blurs it; storm.js draws the texture every frame, uOutR is the part of the view it covers */
vec3 outside(vec2 t, float lod, float detail){ return textureLod(uOut, (t - uOutR.xy) / uOutR.zw, max(lod + uOutL, 0.)).rgb; }
const vec4 WINR = vec4(-.115, 1.750, .875, 2.045); const vec3 WINL = vec3(.215, .445, -.868);
/* the window as a mirror image in glossy things; the monitor stands in the way of part of it */
vec3 windowMirror(vec3 wp, vec3 v, vec3 n, float rough){
  vec3 r = reflect(-v, n); if (r.z > -.03) return vec3(0.); float t = (-.757 - wp.z) / r.z; if (t < 0.) return vec3(0.);
  vec2 h = wp.xy + r.xy * t; float sp = rough * rough * t * 1.4 + .003; vec2 m = smoothstep(WINR.xz - sp, WINR.xz + sp, h) * smoothstep(WINR.yw + sp, WINR.yw - sp, h);
  if (m.x * m.y < .002) return vec3(0.);
  vec3 bar = smoothstep(vec3(.040 + sp), vec3(max(.040 - sp, 0.)), abs(vec3(h.x - .487, h.x - 1.143, h.y - 1.080))) * min(1., .040 / sp); m.x *= (1. - bar.x) * (1. - bar.y) * (1. - bar.z);      // the bars of the window
  vec3 o = wp - (uScrPos - uScrN * .155 + uScrY * -.02), i = 1. / (vec3(dot(r, uScrX), dot(r, uScrY), dot(r, uScrN)) + 1e-5), a = -vec3(dot(o, uScrX), dot(o, uScrY), dot(o, uScrN)) * i, k = abs(i) * vec3(.195, .185, .165);
  float t0 = max(max(a.x - k.x, a.y - k.y), max(a.z - k.z, 0.)), t1 = min(min(a.x + k.x, a.y + k.y), a.z + k.z);
  return outside(r.xy / -r.z, clamp(log2(1. + rough * rough * 900.), .5, 8.), 0.) * uMir * m.x * m.y * (1. - smoothstep(-sp * .5, sp + .02, t1 - t0));
}
${LM_DECODE}
/* window light on things that move: how much arrives, and what stands in its way, comes from the light map of the table right below them */
vec3 winE(vec3 wp, vec3 n){
  vec2 u = vec2(.004 + (wp.x + 1.35) / 2.7 * .992, .004 + clamp((.433 - wp.z) / .852, 0., 1.) * .5476); u.y = 1. - u.y; float l = textureLod(uLMKw, u, 1.5).r; vec3 d = textureLod(uLMKd, u, 2.).rgb, w = normalize(vec3(clamp(wp.x, .1, 1.5) * .5 + .40, 1.50, -.78) - wp);
  return uWin * lmDec(l) * max(dot(n, WINL) * .85 + .15, 0.) / .53 + uAmb * lmDec(d) * uLMKdS * min(max(dot(n, w) * .82 + .18, 0.) / (w.y * .82 + .18), 1.5);
}
`;
