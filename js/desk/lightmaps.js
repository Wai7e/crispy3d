/* ============================================================
   Baked light arrives as ordinary 8-bit pictures. In the dark one step of such a picture is visible, and because red, green and
   blue step in different places it shows as coloured patches. So the maps are stored on a logarithmic scale (even steps for the
   eye), and once on arrival the GPU irons the steps out: differences of a step or two are averaged away over a wide area,
   anything larger is a real edge and stays. The result is kept with 10 bits per colour, the same memory as before.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';

/** texel -> light, 0..1 of the map's scale. The same curve as enc() in scripts/pack.py */
export const LM_DECODE = 'vec3 lmDec(vec3 t){ return (exp2(t * 9.9672263) - 1.) * .001; } float lmDec(float t){ return (exp2(t * 9.9672263) - 1.) * .001; }';

const FS = /* glsl */`
  uniform sampler2D t; uniform int r; uniform float lim, dith; uniform ivec2 top;
  float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  void main(){
    ivec2 p = ivec2(gl_FragCoord.xy); vec3 c = texelFetch(t, p, 0).rgb, s = c * 4.; float ws = 4.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      if (x == 0 && y == 0) continue; vec3 a = texelFetch(t, clamp(p + ivec2(x, y) * r, ivec2(0), top), 0).rgb, d = abs(a - c); float w = (x == 0 || y == 0 ? 2. : 1.) * (1. - smoothstep(lim * .5, lim, max(d.r, max(d.g, d.b))));
      s += a * w; ws += w;
    }
    gl_FragColor = vec4(s / ws + (vec3(hash(gl_FragCoord.xy), hash(gl_FragCoord.xy + 71.7), hash(gl_FragCoord.xy + 151.3)) - .5) * dith, 1.);
  }`;

export function createSmoother(renderer) {
  const m = new T.ShaderMaterial({ depthTest: false, depthWrite: false, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: FS, uniforms: { t: { value: null }, r: { value: 1 }, lim: { value: 0 }, dith: { value: 0 }, top: { value: new T.Vector2() } } });
  const scene = new T.Scene(), quad = new T.Mesh(new T.PlaneGeometry(2, 2), m), cam = new T.Camera(); quad.frustumCulled = false; scene.add(quad);
  const target = (w, h, last) => { const rt = new T.WebGLRenderTarget(w, h, { type: 'UNSIGNED_INT_2_10_10_10_REV', format: T.RGBAFormat, depthBuffer: false, generateMipmaps: last, minFilter: last ? T.LinearMipmapLinearFilter : T.NearestFilter, magFilter: last ? T.LinearFilter : T.NearestFilter, anisotropy: last ? 8 : 1 }); rt.texture.internalFormat = 'RGB10_A2'; return rt; };
  /** takes a light map as it came from the server, gives back the ironed one and frees the original */
  return src => {
    const w = src.image.width, h = src.image.height, a = target(w, h), b = target(w, h), out = target(w, h, true), was = renderer.getRenderTarget(); let from = src;
    const steps = [1, 2, 4, 8, 4, 2, 1]; m.uniforms.top.value.set(w - 1, h - 1); m.uniforms.lim.value = 3.6 / 255;
    steps.forEach((r, i) => { const to = i === steps.length - 1 ? out : i % 2 ? b : a; m.uniforms.t.value = from; m.uniforms.r.value = r; m.uniforms.dith.value = 1 / 1023; renderer.setRenderTarget(to); renderer.render(scene, cam); from = to.texture; });
    renderer.setRenderTarget(was); a.dispose(); b.dispose(); src.dispose(); out.texture.free = () => out.dispose(); return out.texture;
  };
}
