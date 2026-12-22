/* ============================================================
   Frame: refraction copy → HDR scene (MSAA) → optional close-up layer over a blurred room → bloom → AgX, vignette, grain
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { LOOK } from './config.js';

const VS = 'varying vec2 v; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';

export function createPipeline(renderer, q) {
  const hdr = (w, h, o = {}) => new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: false, ...o });
  const main = hdr(4, 4, { depthBuffer: true, samples: q.msaa }), refr = hdr(q.refract, q.refract, { depthBuffer: true });
  const LV = q.bloom ? 5 : 0, down = [], up = [];
  for (let i = 0; i < LV; i++) { down.push(hdr(4, 4)); if (i < LV - 1) up.push(hdr(4, 4)); }
  const mk = (fs, u) => new T.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: u, vertexShader: VS, fragmentShader: fs });
  const px = { value: new T.Vector2() };
  const mDown = mk(/* glsl */`varying vec2 v; uniform sampler2D t; uniform vec2 px; uniform float cut;
    vec3 s(vec2 o){ vec3 c = min(texture2D(t, v + o * px).rgb, vec3(24.)); if (cut > 0.) { float l = max(max(c.r, c.g), c.b), k = max(l - cut, 0.); c *= k * k / (k + .5) / max(l, 1e-4); } return c; }
    void main(){ gl_FragColor = vec4((s(vec2(0.)) * 4. + s(vec2(1., 1.)) + s(vec2(-1., 1.)) + s(vec2(1., -1.)) + s(vec2(-1., -1.))) / 8., 1.); }`, { t: { value: null }, px, cut: { value: 0 } });
  const mUp = mk(/* glsl */`varying vec2 v; uniform sampler2D t, b; uniform vec2 px;
    vec3 s(vec2 o){ return texture2D(t, v + o * px).rgb; }
    void main(){ vec3 c = (s(vec2(-2., 0.)) + s(vec2(2., 0.)) + s(vec2(0., 2.)) + s(vec2(0., -2.)) + 2. * (s(vec2(1., 1.)) + s(vec2(-1., 1.)) + s(vec2(1., -1.)) + s(vec2(-1., -1.)))) / 12.; gl_FragColor = vec4(c * .82 + texture2D(b, v).rgb, 1.); }`, { t: { value: null }, b: { value: null }, px });
  const mOut = mk(/* glsl */`varying vec2 v; uniform sampler2D t, b; uniform float exposure, contrast, sat, vig, grain, bloom, time, fade; uniform vec2 res;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    // AgX (Troy Sobotka), polynomial fit as used by three.js, plus a contrast look like Blender's
    vec3 agx(vec3 c){
      c = mat3(.6274, .0691, .0164, .3293, .9195, .0880, .0433, .0113, .8956) * c;
      c = mat3(.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859) * c;
      c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0., 1.);
      vec3 x2 = c * c, x4 = x2 * x2;
      c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
      c = pow(max(c, 0.), vec3(contrast)); float l = dot(c, vec3(.2627, .6780, .0593)); c = l + (c - l) * sat;
      c = mat3(1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405) * c;
      c = pow(max(c, 0.), vec3(2.2));
      return clamp(mat3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187) * c, 0., 1.);
    }
    void main(){
      vec3 c = texture2D(t, v).rgb;
      #ifdef BLOOM
        c += texture2D(b, v).rgb * bloom;
      #endif
      vec2 q = (v - .5) * vec2(1.05, 1.); c *= 1. - vig * smoothstep(.12, .62, dot(q, q) * 1.35);
      c = agx(c * exposure);
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
      c += (h(gl_FragCoord.xy + fract(time * 7.) * 311.) - .5) * grain * (1.1 - dot(c, vec3(.333)));
      gl_FragColor = vec4(c, 1.);
    }`, { t: { value: main.texture }, b: { value: null }, exposure: { value: LOOK.exposure }, contrast: { value: LOOK.contrast }, sat: { value: LOOK.saturation }, vig: { value: LOOK.vignette }, grain: { value: LOOK.grain }, bloom: { value: LOOK.bloom }, time: { value: 0 }, fade: { value: 1 }, res: { value: new T.Vector2() } });
  if (LV) mOut.defines = { BLOOM: 1 };
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), mOut); quad.frustumCulled = false; const sc = new T.Scene(); sc.add(quad); const cam = new T.Camera();
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(sc, cam); };

  /* close-up layer: room → blur chain → composite → card on top, all in one MSAA target */
  let front = null, soft = []; const mSoft = mk(/* glsl */`varying vec2 v; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = vec3(0.); for (int i = 0; i < 12; i++) { float a = float(i) * 2.399963, r = sqrt((float(i) + .5) / 12.) * 2.6; c += min(texture2D(t, v + vec2(cos(a), sin(a)) * r * px).rgb, vec3(10.)); } gl_FragColor = vec4(c / 12., 1.); }`, { t: { value: null }, px });
  const mComp = mk('varying vec2 v; uniform sampler2D t, b; uniform float k; void main(){ vec3 a = texture2D(t, v).rgb, s = texture2D(b, v).rgb; gl_FragColor = vec4(mix(a, s, smoothstep(0., .55, k)) * mix(1., .50, k), 1.); }', { t: { value: main.texture }, b: { value: null }, k: { value: 0 } }); let fw = 4, fh = 4;
  function closeup(scene, camera, k) {
    front ||= hdr(fw, fh, { depthBuffer: true, samples: q.msaa }); if (front.width !== fw || front.height !== fh) front.setSize(fw, fh); if (!soft.length) soft = [hdr(4, 4), hdr(4, 4), hdr(4, 4)];
    let src = main; soft.forEach((s, i) => { const d = [4, 8, 8][i], x = Math.max(2, fw / d | 0), y = Math.max(2, fh / d | 0); if (s.width !== x || s.height !== y) s.setSize(x, y); mSoft.uniforms.t.value = src.texture; px.value.set(1 / x, 1 / y); pass(mSoft, s); src = s; });
    mComp.uniforms.b.value = src.texture; mComp.uniforms.k.value = k; pass(mComp, front);
    const bg = scene.background, ac = renderer.autoClear; scene.background = null; renderer.autoClear = false; renderer.clearDepth(); camera.layers.set(1); renderer.render(scene, camera); camera.layers.set(0); scene.background = bg; renderer.autoClear = ac; return front;
  }

  /* refraction copy: a tight camera crop around the fountain, so it is sharp and almost everything else is culled */
  const rcam = new T.PerspectiveCamera(), rmat = { value: new T.Matrix4() }, a = new T.Vector3(), crop = new T.Vector4();
  function refraction(scene, camera, centre, radius, hide, w, h) {
    a.copy(centre).project(camera); const d = camera.position.distanceTo(centre), r = radius / (d * Math.tan(camera.fov * Math.PI / 360)) * h / 2;      // px
    if (a.z > 1 || a.z < -1 || Math.abs(a.x) - r * 2 / w > 1 || Math.abs(a.y) - r * 2 / h > 1) return null;
    const sx = a.x + camera.projectionMatrix.elements[8], sy = a.y + camera.projectionMatrix.elements[9];      // undo the lens shift, setViewOffset rebuilds the matrix without it
    rcam.copy(camera, false); rcam.setViewOffset(w, h, (sx * .5 + .5) * w - r, (.5 - sy * .5) * h - r, r * 2, r * 2); rcam.updateMatrixWorld();
    const vis = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; });
    renderer.setRenderTarget(refr); renderer.render(scene, rcam); hide.forEach((o, i) => { o.visible = vis[i]; });
    rmat.value.multiplyMatrices(rcam.projectionMatrix, rcam.matrixWorldInverse); crop.set(a.x, a.y, r * 2 / w, r * 2 / h); return rcam;
  }
  return {
    main, refr: { texture: refr.texture, matrix: rmat }, refraction, crop, out: mOut.uniforms,
    size(w, h) { fw = w; fh = h; main.setSize(w, h); let x = w, y = h; for (let i = 0; i < LV; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); down[i].setSize(x, y); if (up[i]) up[i].setSize(x, y); } mOut.uniforms.res.value.set(w, h); },
    /** near: 0…1, how far the object on layer 1 has come forward */
    render(scene, camera, time, near = 0) {
      renderer.setRenderTarget(main); renderer.render(scene, camera); const pic = near > .001 ? closeup(scene, camera, near) : main; mOut.uniforms.t.value = pic.texture;
      if (LV) {
        let src = pic;
        for (let i = 0; i < LV; i++) { mDown.uniforms.t.value = src.texture; mDown.uniforms.cut.value = i ? 0 : LOOK.bloomThreshold; px.value.set(1 / src.width, 1 / src.height); pass(mDown, down[i]); src = down[i]; }
        for (let i = LV - 2; i >= 0; i--) { mUp.uniforms.t.value = src.texture; mUp.uniforms.b.value = down[i].texture; px.value.set(.5 / src.width, .5 / src.height); pass(mUp, up[i]); src = up[i]; }
        mOut.uniforms.b.value = src.texture;
      }
      mOut.uniforms.time.value = time; pass(mOut, null);
    },
    dispose() { [main, refr, ...down, ...up, ...soft, ...(front ? [front] : [])].forEach(r => r.dispose()); [mDown, mUp, mOut, mSoft, mComp].forEach(m => m.dispose()); },
  };
}
