/* ============================================================
   Surface detail finer than any baked map can hold: one small tile of moulded grain, made on the GPU at start.
   RG = slope, B = height around .5, in a tile that repeats without a seam. Projected in object space by the lit materials.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';

export function createDetail(renderer, size = 512) {
  const rt = new T.WebGLRenderTarget(size, size, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, depthBuffer: false, anisotropy: 8 });
  const m = new T.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { px: { value: 1 / size } }, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: /* glsl */`
      varying vec2 v; uniform float px;
      vec2 h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
      float cells(vec2 p, float n){ p *= n; vec2 i = floor(p), f = p - i; float s = 0.; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), o = h2(mod(i + g, n) + n); vec2 d = g + .15 + .7 * o - f; s += (.55 + .9 * fract(o.x * 7.3 + o.y * 3.1)) * exp(-dot(d, d) * 5.2); } return s; }
      float val(vec2 p, float n){ p *= n; vec2 i = floor(p), f = p - i; f = f * f * (3. - 2. * f); return mix(mix(h2(mod(i, n) + n).x, h2(mod(i + vec2(1, 0), n) + n).x, f.x), mix(h2(mod(i + vec2(0, 1), n) + n).x, h2(mod(i + 1., n) + n).x, f.x), f.y); }
      float H(vec2 p){ return cells(p, 56.) * .62 + cells(p + .37, 97.) * .26 + val(p, 31.) * .16 + val(p, 180.) * .10; }
      void main(){ float h = H(v), dx = H(v + vec2(px, 0.)) - H(v - vec2(px, 0.)), dy = H(v + vec2(0., px)) - H(v - vec2(0., px)); gl_FragColor = vec4(vec2(dx, dy) * 2.6, (h - .92) * .9 + .5, 1.); }`,
  });
  const scene = new T.Scene(), q = new T.Mesh(new T.PlaneGeometry(2, 2), m); q.frustumCulled = false; scene.add(q);
  const was = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(scene, new T.Camera()); renderer.setRenderTarget(was); q.geometry.dispose(); m.dispose();
  return rt;
}
