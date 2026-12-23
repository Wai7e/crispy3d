/* ============================================================
   Business card, a fidget: a thick glass plate with a dark satin panel for the type, light that splits into colours in the glass
   between the panel and the dial, a scalloped dial, a slide switch for the light, a capsule with liquid and a key that leads to the contacts.
   Back: contacts, a turned disc, a knurled roller, the same capsule and key; those parts fold away while the card lies on the table.
   Geometry: scripts/card.py. Type is painted at run time, one channel; panels, ridges and light are drawn here from the same numbers (LAYOUT).
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { CARD } from './config.js';
import { GLSL } from './lighting.js';
import { clamp, damp, lerp } from './state.js';

const TAU = Math.PI * 2, W = 98, H = 60, WAVES = 5;
/* millimetres from the middle of the side that faces you, y up; in step with scripts/card.py */
const LAYOUT = { dial: [31, -12.3, 15], disc: [31, -12, 14], sw: [31, 18.2], cap: [-25.2, -20], key: [5.2, -20], roller: [30.5, 18] };

export function paintCard(w = 1680) {
  const c = document.createElement('canvas'), mm = w / W; c.width = w; c.height = Math.round(H * 2 * mm); const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  const ink = a => { const v = 255 * a | 0; return `rgb(${v},${v},${v})`; };
  const text = (s, x, y, px, wt, a = 1, sp = 0, al = 'left') => { g.font = `${wt} ${px * mm}px Manrope, system-ui, sans-serif`; g.letterSpacing = sp * mm + 'px'; g.textAlign = al; g.fillStyle = ink(a); g.fillText(s, x * mm, y * mm); };
  const key = oy => { const x = W / 2 + LAYOUT.key[0], y = oy + H / 2 - LAYOUT.key[1]; text('START', x - 8.2, y - .75, 1.95, 700, .95, .26); text('A PROJECT', x - 8.2, y + 2.25, 1.95, 700, .95, .26); g.strokeStyle = ink(.95); g.lineWidth = .24 * mm; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo((x + 5.7) * mm, y * mm); g.lineTo((x + 8.6) * mm, y * mm); g.moveTo((x + 7.4) * mm, (y - 1.2) * mm); g.lineTo((x + 8.6) * mm, y * mm); g.lineTo((x + 7.4) * mm, (y + 1.2) * mm); g.stroke(); };
  /* front: 0…60 mm */
  text('CRISPY°', 7.3, 20.6, 10.7, 800, 1, -.24); text('ARCHVIZ  ·  FLUIDS  ·  REAL-TIME', 7.9, 27.4, 1.98, 700, .86, .27);
  text('FLUID', W / 2 + LAYOUT.cap[0], 41.7, 1.4, 700, .52, .42, 'center'); text('EDGE', W / 2 + LAYOUT.sw[0], 19.3, 1.4, 700, .62, .42, 'center'); key(0);
  /* back: 60…120 mm */
  text(CARD.name, 7.5, H + 14.6, 8.4, 800, 1, -.16); text(CARD.role.toUpperCase(), 7.9, H + 20.0, 1.95, 700, .8, .36);
  [['MAIL', CARD.mail], ['TELEGRAM', CARD.telegram], ['CHANNEL', CARD.channel]].forEach(([k, v], i) => { const y = H + 28.6 + i * 5.9; text(k, 7.9, y - 2.75, 1.22, 700, .5, .30); text(v, 7.8, y, 2.45, 600, 1, 0); }); key(H);
  return c;
}

const v2 = a => `vec2(${a[0].toFixed(2)}, ${a[1].toFixed(2)})`;
/* everything the parts of the card share: a small studio that only the raised card sees, the spectrum, the layout, the waves of light */
const COMMON = /* glsl */`
  varying vec3 vCp, vCn, vLp, vWp; uniform mat4 uInv; uniform sampler2D art; uniform samplerCube uEnvCube;
  uniform float uLift, uHue, uFlow, uBeam, uT, uHover, uHot, uTexel, uDialA; uniform vec4 uW[${WAVES}]; uniform vec3 uCur; uniform float uCurK; uniform vec4 uWave; uniform vec2 uModeFrom, uModeTo;
  float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noi(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hsh(i), hsh(i + vec2(1., 0.)), f.x), mix(hsh(i + vec2(0., 1.)), hsh(i + 1.), f.x), f.y); }
  vec3 pal(float h){ vec3 c = .5 + .5 * cos(6.28318 * (h - vec3(.0, .34, .64))); c = c * c * (1.6 - .6 * c); float g = dot(c, vec3(.30, .52, .18)); return max(mix(vec3(g), c, 1.12), 0.) * vec3(1.15, .82, 1.32) + vec3(.012, .0, .03); }
  vec3 spec(float t){ vec3 d = (t - vec3(.20, .48, .78)) / vec3(.26, .24, .24); vec3 c = max(1. - d * d, 0.); c.r += .45 * max(1. - pow((t - 1.) / .16, 2.), 0.); return c; }
  // softboxes in front of the viewer, in stereographic coordinates: 0 is the eye, 1 the horizon
  float sb(vec2 p, vec2 c, vec2 s, float a, float e){ p -= c; p = vec2(p.x * cos(a) + p.y * sin(a), p.y * cos(a) - p.x * sin(a)); vec2 d = smoothstep(s + e, s - e, abs(p)); return d.x * d.y; }
  vec3 studio(vec3 d, float r){
    vec3 c = mat3(viewMatrix) * d; vec2 p = c.xy / (1. + max(c.z, -.92)); float e = .025 + r * .55, k = 1. / (1. + r * 2.2);
    vec3 o = vec3(.020, .021, .026) + vec3(.050, .052, .062) * smoothstep(-.4, 1.1, p.y) + vec3(.030, .018, .012) * smoothstep(.2, 1.2, p.x);
    o += vec3(1., .95, .88) * 3.6 * k * sb(p, vec2(.50, .62), vec2(.30, .10), -.55, e);
    o += vec3(.70, .82, 1.) * 2.6 * k * sb(p, vec2(-.66, .22), vec2(.05, .46), .12, e);
    o += vec3(1., .98, .95) * 3.2 * k * sb(p, vec2(-.10, .90), vec2(.55, .030), .05, e);
    o += vec3(1., .66, .40) * 2.4 * k * sb(p, vec2(.84, -.26), vec2(.045, .30), .10, e);
    o += vec3(.80, .62, 1.) * 1.1 * k * sb(p, vec2(-.05, -.84), vec2(.50, .045), -.06, e);
    return o;
  }
  vec3 room(vec3 d, float r){ return textureLod(uEnvCube, d, r * 6.).rgb * uAmb; }
  vec3 env(vec3 d, float r){ return studio(d, r) * uLift + room(d, r) * mix(1., .6, uLift); }
  // glass splits the light: every colour leaves under a slightly different angle
  vec3 split(vec3 v, vec3 n, vec3 tilt, float spread, float r){ vec3 c = vec3(0.), w = vec3(0.); for (int i = 0; i < SPLIT; i++) { float t = (float(i) + .5) / float(SPLIT); vec3 s = spec(t); c += s * studio(reflect(-v, normalize(n + tilt * (1. + spread * (t - .5)))), r); w += s; } return c / w; }
  float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
  float pill(vec2 p, vec2 c, vec2 s){ p = abs(p - c) - vec2(s.x - s.y, 0.); return length(vec2(max(p.x, 0.), p.y)) - s.y; }
  // a caustic: sharp front with a hot core, the spectrum trails behind it
  vec3 caus(float x, float w, float h){ float t = max(x, 0.) / w; vec3 c = pal(h + .10 + t * .42) * exp(-t * 1.05) * smoothstep(-1.1, .5, x); return c + vec3(1., .95, .90) * exp(-(x - .5) * (x - .5) / .55) * .55 * (.4 + .6 * c); }
  float side(){ return vCp.y > 0. ? 1. : -1.; }
  float border(vec2 p){ vec2 q = abs(p) - vec2(41., 22.); return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 8.; }
  float panel(vec2 p){
    vec2 c = vec2(-30., 8.), q = p - c; float l = length(q) + 1e-3; q /= vec2(38.5, q.y > 0. ? 27. : 24.); float k = pow(pow(abs(q.x), 2.5) + pow(abs(q.y), 2.5), .4) + 1e-4;
    return -smin(-smin((k - 1.) * l / k, pill(p, vec2(-32., -20.), vec2(26.2, 8.1)), 7.), -(border(p) + 2.7), 3.);
  }
  float ringD(vec2 p, float s){ return s > 0. ? length(p - ${v2(LAYOUT.dial)}) - ${(LAYOUT.dial[2] + 1.5).toFixed(1)} : length(p - ${v2(LAYOUT.disc)}) - ${(LAYOUT.disc[2] + 1.5).toFixed(1)}; }
  // rings of light that run through the card: x, y, age, strength
  float waves(vec2 p, out vec3 dir){ float a = 0.; dir = vec3(0.); for (int i = 0; i < ${WAVES}; i++) { vec4 w = uW[i]; if (w.z < 0.) continue; vec2 d = p - w.xy; float r = length(d) + .01, x = (r - w.z * 78.) / (2.2 + w.z * 6.), f = (x > 0. ? exp(-x * x * 9.) : exp(-x * x * 1.1)) * exp(-w.z * 1.25) * w.w; a += f; dir += vec3(-d / r * (x + .4) * f, x * f); } dir.z /= max(a, .02); return a; }
  // a slow band of light that keeps crossing the plate
  float sweep(vec2 p){ float x = dot(p, vec2(.86, .51)) - (fract(uT * .105) * 230. - 95.); return exp(-x * x / 190.); }
  vec3 finish(vec3 c){ float wd = distance(vWp, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)) * (1. - uLift); vec3 n = normalize(vCn); c = mix(c, vec3(.46, .45, .435) * (.14 + .5 * max(n.y, 0.) * uAmb + .1 * n.x), mode.x); return mix(c, vec3(.004), mode.y); }
`;
const VERT = 'varying vec3 vCp, vCn, vLp, vWp; uniform mat4 uInv; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vWp = w.xyz; vCp = (uInv * w).xyz * 1000.; vCn = mat3(uInv) * (mat3(modelMatrix) * normal); vLp = position * 1000.; gl_Position = projectionMatrix * viewMatrix * w; }';
/* frame of the side being looked at: p in millimetres, x right, y up, z towards the eye */
const FRAME = /* glsl */`
    float s = side(); vec2 p = vec2(vCp.x, -vCp.z * s); mat3 B = transpose(mat3(uInv)); vec3 e1 = normalize(B[0]), e2 = normalize(-B[2] * s), e3 = normalize(B[1] * s); vec3 V = normalize(cameraPosition - vWp), n0 = normalize(vCn), n = vec3(n0.x, -n0.z * s, n0.y * s);
    vec3 v = vec3(dot(V, e1), dot(V, e2), dot(V, e3)); mat3 F = mat3(e1, e2, e3); vec3 w3; float wv = waves(p, w3) * uBeam, wh = uHue + .30 + w3.z * .42; vec2 wd = w3.xy; float sw = sweep(p) * uBeam * uLift;
    vec3 toL = uLampPos - vWp; float dL = length(toL); toL /= dL; float dim = 1. - .55 * uLift, turn = min(length(fwidth(n0)), 1.); float shd = uLift > .02 ? 1. : lampShadow(uShAll, vWp + F * n * .002); vec3 lamp = uLampCol * uLamp * lampE(vWp, toL, dL) * shd * dim;`;

const PLATE = /* glsl */`${GLSL}${COMMON}
  void main(){${FRAME}
    float hz = abs(vCp.y), flat_ = smoothstep(.90, .995, n.z), rough = .10, kf = hz > 2.35 ? clamp((n.z - .972) / max(fwidth(n.z), .006) + .5, 0., 1.) : 0.; vec3 col = vec3(0.), face = vec3(0.);      // kf: face or rounded edge, blended over a pixel
    float f = panel(p), g = ringD(p, s), e = .35; vec2 df = vec2(panel(p + vec2(e, 0.)) - f, panel(p + vec2(0., e)) - f) / e, dg = normalize(p - (s > 0. ? ${v2(LAYOUT.dial)} : ${v2(LAYOUT.disc)}) + 1e-4), dfn = df / max(length(df), .2);
    float ang = atan(p.y * 1.4, p.x) / 6.28318, aa = max(fwidth(f), .02), bd = border(p), well = step(hz, 2.8 - .45) * step(.6, n.z) * step(bd, -2.1);      // the rounded edge is never a pocket
    // the comet that runs round the outlines
    float run = fract(ang - uT * .10 - uFlow * .1), r2 = fract(run + .5), comet = (exp(-run * 9.) * smoothstep(0., .035, run) + .6 * exp(-r2 * 11.) * smoothstep(0., .035, r2)) * uBeam;
    vec3 tint = pal(ang * 1.0 + uHue + uT * .03);

    if (kf > 0.) {
      /* ---- the face */
      vec2 off = -v.xy / max(v.z, .25); vec2 a = p + off * 1.1, b = p + off * 2.6;                                   // two depths inside the glass
      float glass = smoothstep(0., aa, f - .14), pan = 1. - smoothstep(-aa, 0., f - .0);
      // satin black panel, its rim rolls off
      float roll = smoothstep(-1.5, -.05, f) * pan; vec3 np = normalize(vec3(dfn * roll * .8 + wd * .10 + (vec2(noi(p * 22.), noi(p * 22. + 7.)) - .5) * .020, 1.));
      vec2 uvA = vec2(p.x / ${W}. + .5, ((30. - p.y) + (s > 0. ? 0. : 60.)) / 120.); float ink = texture2D(art, uvA).r; vec2 ge = vec2(uTexel, uTexel * ${(W / (H * 2)).toFixed(4)}) * 1.2;
      vec2 gi = vec2(texture2D(art, uvA + vec2(ge.x, 0.)).r - texture2D(art, uvA - vec2(ge.x, 0.)).r, texture2D(art, uvA - vec2(0., ge.y)).r - texture2D(art, uvA + vec2(0., ge.y)).r) * clamp(1.4 - fwidth(uvA.x) / uTexel * .5, 0., 1.);
      vec3 Rp = F * reflect(-v, np); float fr = pow(1. - max(dot(np, v), 0.), 5.); vec3 cp = vec3(.0062, .0060, .0068) * (1. + lamp * 6. * max(dot(F * np, toL), 0.) + uAmb * 2. * (1. - uLift)) + env(Rp, .34) * (.045 + .5 * fr) + vec3(.9, .85, 1.) * roll * .012 * uLift;
      // glass: ridges and folds follow the outlines, the light on them breaks into colours
      float fa = panel(a), ga = ringD(a, s), fb = panel(b), gb = ringD(b, s), neck = fa / (fa + max(ga, 0.) + 6.), flow = uFlow + uT * .10, wob = noi(b * .055 + vec2(flow * .35, 1.7)) * 2. - 1., wo2 = noi(b * .12 - vec2(2.3, flow * .5)) * 2. - 1.;
      float fine = 1. - smoothstep(.10, .45, fwidth(fa)), rd = sin(fa * ${(TAU / .92).toFixed(3)} + wob * 1.5) * (s > 0. ? .16 : 1.) * fine;
      vec2 sl = dfn * (.62 * exp(-max(fa, 0.) / 5.) + .20 * sin(fa * .42 + wob * 2.6 + flow)) - dg * (.55 * exp(-max(ga, 0.) / 4.)) + vec2(wob, wo2) * .16 + wd * .35;
      vec3 tl = vec3(sl + dfn * rd * .10, 0.); vec3 refl = split(V, F * vec3(0., 0., 1.), F * tl, .95, .10);
      // caustics: a sharp edge with the spectrum trailing behind it
      float ch = uHue + dot(v.xy, vec2(.95, .70)) + flow * .10; vec3 ca = vec3(0.);
      ca += caus(length(b - vec2(20., 46.) - off * 3.) - 37. - wob * 5., 6.5, ch + b.x * .004) * 1.15;
      ca += caus(21.5 + wo2 * 3.5 - length(b - ${v2(LAYOUT.dial)} + off * 2.), 4.6, ch + .35 + b.y * .006) * .85;
      ca += caus(dot(b, vec2(-.42, .91)) + 15.5 + sin(b.x * .09 + wob * 1.8 + flow) * 5., 5.2, ch + .15) * .95;
      ca += caus(length(b - vec2(56., 31.)) - 17. + wob * 4. + off.y * 2., 4.2, ch + .55) * .8;
      ca *= .30 + .90 * smoothstep(-.5, .8, wob) + .5 * exp(-abs(gb) / 5.); ca *= 1. + rd * (s > 0. ? .28 : .62); float near = exp(-max(fb, 0.) / 9.) + exp(-max(gb, 0.) / 9.); ca *= .30 + .85 * min(near, 1.2); ca *= .55 + .75 * dot(ca, vec3(.33)); float mem = smin(f, g, 15.), web = smoothstep(3.6, 1.2, mem); ca *= mix(.55, 1.25, web);
      float lit = mix(.30 + .9 * dot(lamp, vec3(.33)) + .20 * dot(uAmb, vec3(.33)), 1., uLift), on = .42 + .58 * uBeam; float under = exp(-dot(p - uCur.xy, p - uCur.xy) / 130.) * uCurK;
      float silk = .5 + .5 * sin(fa * .30 - gb * .11 + wob * 2.2 + dot(v.xy, vec2(5., 3.5)) + flow * .6); vec3 cg = (vec3(.012, .011, .018) + vec3(.064, .060, .086) * silk * silk * mix(.55, 1.15, web) * (1. + rd * .35)) * lit + ca * lit * on * (.62 + .55 * under + .9 * uHover) + refl * refl * (.05 + .07 * on) * uLift; cg *= .72 + .28 * smoothstep(-.4, -3.2, border(p)); cg *= 1. + sw * .75; cg += tint * under * .06 * uBeam + (pal(wh) * 1.3 + ca * 2.2 + .10) * wv;
      vec3 Rg = F * reflect(-v, normalize(vec3(sl * .10 + wd * .12, 1.))); float fg = .04 + .96 * pow(1. - max(v.z, 0.), 5.); cg += env(Rg, .03) * fg * 1.4 + lamp * pow(max(dot(Rg, toL), 0.), 120.) * .5;
      col = mix(cg, cp, pan); col += tint * exp(min(f, 0.) / 2.6) * pan * (.020 + .10 * wv + .05 * sw) * on * lit;
      // outlines: the lip of the panel, and a fainter line where the glass stretches between panel and dial
      float l1 = smoothstep(.15 + aa, .15, abs(f - .02)), ma = max(fwidth(mem), .012), l2 = smoothstep(1.5, .3, abs(mem - 2.5) / ma) * smoothstep(.6, 1.6, f);
      vec3 metal = env(F * reflect(-v, normalize(vec3(dfn * .75, 1.))), .16) * vec3(.95, .88, .80) + .05 * lit;
      col = mix(col, metal * .9 + (tint * (.05 + comet * 1.7) + pal(wh) * wv * 2.6) * on, l1); col += (metal * .22 + tint * (comet * .7 + wv * .8 + .03)) * l2 * on * lit;
      // type: warm metal
      float shine = uLift * exp(-pow((dot(p, vec2(.90, .44)) - (fract(uT * .055 + .35) * 260. - 130.)) / 9., 2.)); vec3 ni = normalize(vec3(-gi * .9 + wd * .05, 1.)), ic = vec3(.94, .80, .64) * (env(F * reflect(-v, ni), .30) * .55 + .52 * uLift + (1. - uLift) * (lamp * max(dot(F * ni, toL), 0.) * .35 + uAmb * .16 + .04));
      col = mix(col, ic + pal(wh) * wv * .9 + tint * shine * .30 + shine * .30, ink);
      face = col; col = vec3(0.);
    }
    if (kf >= 1.) {} else if (well > .5 && kf <= 0.) {
      /* ---- floors of the pockets */
      vec3 fl = vec3(.0075, .0072, .0080) * (1. + 5. * lamp + 2. * uAmb) + env(F * reflect(-v, n), .4) * .030; col = fl; float dr = length(p - (s > 0. ? ${v2(LAYOUT.dial)} : ${v2(LAYOUT.disc)}));
      if (g < 0.) {
        float ao = smoothstep(s > 0. ? 9.2 : 11.9, s > 0. ? 12.6 : 14.0, dr); col *= .25 + .75 * ao;
        if (s > 0.) { vec2 q = p - ${v2(LAYOUT.dial)}; float th = atan(q.x, q.y), N = 40., id = floor(th / 6.28318 * N + .5), c = id / N * 6.28318, dx = abs(sin(th - c)) * dr, big = step(mod(id + 200., 5.), .5), ar = max(fwidth(dr), .02), wt = mix(.10, .16, big);
          float d = mod(c - uDialA + 9.42478, 6.28318) - 3.14159, lk = exp(-d * d * 26.) + .55 * exp(-max(-d, 0.) * 1.6) * step(d, .02); float t = smoothstep(wt + ar, wt - ar * .5, dx) * smoothstep(mix(11.6, 11.1, big) - ar, mix(11.6, 11.1, big), dr) * smoothstep(13.3 + ar, 13.3, dr);
          col = mix(col, vec3(.40, .36, .32) * mix(dot(lamp, vec3(.3)) + .10, .62, uLift) * mix(.55, 1., big), t); vec3 tk = pal(uHue + .52 + d * .06); col += tk * t * lk * (.35 + 3.4 * uBeam) * mix(.5, 1., uLift); col += tk * lk * uBeam * exp(-pow((dr - 12.4) / 1.6, 2.)) * .16; }
        col += pal(uHue + dr * .03) * (wv * .9 + .035 * uBeam * smoothstep(12.5, 15., dr)) ;
      } else if (s > 0. && pill(p, ${v2(LAYOUT.sw)}, vec2(11., 4.8)) < 0.) { float x = p.x - ${LAYOUT.sw[0].toFixed(1)}; col *= .5; col += pal(uHue + x * .045 + uT * .05) * (.40 * uBeam * pow(smoothstep(-5., 9.5, x), 2.2) * (1. - .75 * smoothstep(1.2, 4.2, abs(p.y - ${LAYOUT.sw[1].toFixed(1)} + .8))) + .012) * mix(.35, 1., uLift) + pal(wh) * wv * .35; }
      else { vec3 q = pal(uHue + p.x * .02 + uT * .04); col += mix(vec3(1., .72, .42), q, .55) * uBeam * (pill(p, ${v2(LAYOUT.key)}, vec2(11.6, 5.6)) < 0. ? 1.1 + 2. * uHot : .035) * mix(.35, 1., uLift) + q * wv; }
    } else if (hz < 2.8 - .02 && bd < -2.1) {
      /* ---- walls of the pockets */
      col = env(F * reflect(-v, n), .25) * .16 + pal(uHue + ang) * (wv * .8 + .03 * uBeam);
    } else {
      /* ---- the thick rounded edge: clear glass, colours inside, a line of light in the middle */
      float rg_ = .05 + turn * .45, nv = max(dot(n, v), 0.), fg = .06 + .94 * pow(1. - nv, 4.), lit = mix(.35 + dot(lamp, vec3(.4)), 1., uLift), z = vCp.y * s;      // z: +2.8 this face, -2.8 the other one
      vec3 R = F * reflect(-v, n), c1 = split(V, F * n, F * vec3(-n.xy * .42, .2), 1.6, rg_);
      vec2 along = vec2(cos(ang * 6.28318), sin(ang * 6.28318)) * 2.6 + uFlow * .12 + v.xy * vec2(1.2, .8); float patch_ = smoothstep(.42, .80, noi(along + uT * .05)) + .7 * smoothstep(.50, .85, noi(along * 2.3 + 9.)); vec3 ir = pal(ang * 2. + z * .07 + dot(v.xy, vec2(1.3, .9)) + uHue + uT * .02);
      col = vec3(.010, .009, .014) + c1 * .42 * uLift + ir * patch_ * (.08 + .34 * on_()) * lit + env(R, rg_) * fg * 1.2 + studio(R, .05 + turn * .4) * .22 * uLift;
      float pz = fwidth(z) * .8, a1 = max(.16, pz), a2 = max(.22, pz), a3 = max(.36, pz); float inner = .16 / a1 * exp(-pow((z - 1.55) / a1, 2.)) + .6 * .22 / a2 * exp(-pow((z + 1.4) / a2, 2.));      // never thinner than a pixel
       col += (vec3(.9, .86, .82) * .22 + ir * .35) * inner * lit * (.35 + .65 * smoothstep(.3, .7, noi(along * 1.4 + 3.)));
      float ln = .36 / a3 * exp(-pow(vCp.y / a3, 2.)), halo = exp(-pow(vCp.y / 1.4, 2.)); vec3 lc = mix(vec3(1., .60, .30), tint * 1.2, .35 + .45 * uLift); col += lc * (ln * (.75 + comet * 5. + wv * 5. + uHover * 1.4) + halo * (.06 + comet * .8 + wv * 1.2)) * uBeam * mix(.8, 1., uLift);
      col += lamp * pow(max(dot(R, toL), 0.), 60.) * .35; col = min(col, 1.5 + col * .12) * mix(.40, 1., smoothstep(0., .32, nv));      // a silhouette this bright would turn into steps
    }
    col = mix(col, face, kf);
    gl_FragColor = vec4(finish(max(col, 0.)), 1.);
  }`.replace('on_()', 'uBeam');

/* metal parts; KIND: 0 lips, 1 dial, 2 disc, 3 switch, 4 roller */
const METAL = /* glsl */`${GLSL}${COMMON} uniform float uKind;
  void main(){${FRAME}
    vec3 lp = vLp; float r = length(lp.xz), cap = 0., rough = .20; vec3 f0 = vec3(.56, .52, .49), em = vec3(0.); vec3 N = F * n; float nv = max(dot(n, v), .02), lit = mix(1., .9, uLift);
    vec3 col = vec3(0.); float top = smoothstep(.93, .985, n.z);
    if (uKind > .5 && uKind < 2.5) {
      float R0 = uKind < 1.5 ? 8.75 : 11.05; cap = top * smoothstep(R0, R0 - .25, r);
      if (cap > .0) {      // turned face: grooves run round the axis, so highlights open into fans
        vec2 rdv = normalize(p - (uKind < 1.5 ? ${v2(LAYOUT.dial)} : ${v2(LAYOUT.disc)}) + 1e-4); vec3 rad = vec3(rdv, 0.); float br = hsh(vec2(floor(r * 34.), 3.)), b2 = hsh(vec2(floor(r * 9.), 8.)), k = clamp(1.2 - fwidth(r) * 12., 0., 1.); vec3 a = vec3(0.); float w = 0.;
        for (int i = 0; i < FAN; i++) { float x = (float(i) + .5) / float(FAN) * 2. - 1.; vec3 nn = normalize(vec3(0., 0., 1.) + rad * (x * .74 + (br - .5) * .10 * k) + wd.xyx * vec3(.1, .1, 0.)); float q = exp(-x * x * 4.); vec3 rr_ = F * reflect(-v, nn); a += q * (studio(rr_, .10) * uLift + room(rr_, .30) * mix(1., .5, uLift)); w += q; }
        a /= w; float an = atan(rdv.y, rdv.x) / 6.28318; vec3 ir = pal(an * 2. + dot(v.xy, vec2(1.1, -.8)) + uHue + r * .012); col = a * (vec3(.50, .475, .47) * (.86 + .22 * (br - .5) * k + .20 * (b2 - .5)) * mix(vec3(1.), ir * 1.7 + .25, .18 + .16 * uBeam)); col = col * (.55 + 2.6 * smoothstep(.04, .50, dot(a, vec3(.33)))) + vec3(.008, .0078, .009);
        col += lamp * vec3(.60, .52, .45) * (.10 + .5 * pow(max(dot(N, normalize(toL + V)), 0.), 24.)); em += pal(wh) * wv * .55;
        if (uKind < 1.5) { vec2 q = lp.xz - vec2(0., -6.9); float d = length(q); em += pal(uHue + .52) * smoothstep(.52, .38, d) * (.4 + 3.2 * uBeam); col *= mix(1., .35, smoothstep(.75, .55, d)); }
      }
    }
    if (uKind > 3.5) { rough = .16; f0 = abs(lp.x) > 6.62 ? vec3(.05, .048, .052) : vec3(.62, .58, .56); }
    if (uKind > 2.5 && uKind < 3.5) { rough = .28; f0 = vec3(.20, .19, .20); float gr = 0.; for (int i = -1; i < 2; i++) gr = max(gr, smoothstep(.27, .17, abs(lp.x - float(i) * 1.35)) * smoothstep(1.55, 1.40, abs(lp.z))); gr *= top; f0 *= 1. - .85 * gr; em += pal(uHue + .5 + lp.x * .03) * gr * (.12 + 1.8 * uBeam); }
    if (uKind < .5) f0 = vec3(.70, .64, .60);
    vec3 R = reflect(-V, N); vec3 ir = pal(dot(n, vec3(.55, .40, 0.)) + dot(v.xy, vec2(.8, .6)) + uHue + p.x * .008); f0 *= mix(vec3(1.), ir * 1.6 + .3, abs(lp.x) > 6.62 && uKind > 3.5 ? .0 : uKind > 3.5 ? .45 : .20); vec3 fr = f0 + (1. - f0) * pow(1. - nv, 5.);
    rough = min(rough + turn * .30, .6); vec3 E = env(R, rough) * 1.15 + (1. - uLift) * (screenMirror(vWp, V, N, .24) + windowMirror(vWp, V, N, .24) + room(R, .3)); vec3 body = E * fr + lamp * f0 * (.10 * max(dot(N, toL), 0.) + 1.1 * pow(max(dot(N, normalize(toL + V)), 0.), 40.)) + f0 * .012;
    // light that climbs out of the pocket
    float low = uKind < .5 ? .5 : exp(-max(vCp.y * s - 2.8, 0.) / 1.6) * (1. - top); if (uKind > 3.5) low *= .35 * step(abs(lp.x), 6.62); em += pal(uHue + p.x * .02 + p.y * .015 + uT * .03) * low * (uBeam * .10 + wv * 1.3); em += f0 * (uHot * .16 + uHover * .2) + pal(uHue + p.y * .03) * uHot * .16 * (1. - cap);
    float occ = uKind < .5 ? 1. : mix(1., smoothstep(-1.4, .9, vCp.y * s - 2.8), .75); col = mix(body * occ, col, cap) + em * mix(.5, 1., uLift);
    gl_FragColor = vec4(finish(max(col, 0.)), 1.);
  }`;

const KEY = /* glsl */`${GLSL}${COMMON}
  void main(){${FRAME}
    vec2 uvA = vec2(p.x / ${W}. + .5, ((30. - p.y) + (s > 0. ? 0. : 60.)) / 120.); float top = smoothstep(.96, .99, n.z), ink = texture2D(art, uvA).r * top; vec3 N = F * n, R = reflect(-V, N); float nv = max(dot(n, v), .02), fr = .05 + .95 * pow(1. - nv, 5.), d = pill(p, ${v2(LAYOUT.key)}, vec2(10.9, 4.9)); vec3 q = pal(uHue + p.x * .03 + uT * .05);
    vec3 col = vec3(.0085, .0082, .0092) * (1. + 5. * lamp * max(dot(N, toL), 0.) + 2. * uAmb * (1. - uLift)) + env(R, .30) * fr * mix(2.2, .9, top); float ch = (1. - top) * smoothstep(.2, .8, n.z); col += env(R, .12) * vec3(.80, .74, .70) * ch * .75;
    col += q * exp(d / .8) * top * (.05 + .55 * uHot + .7 * wv) * uBeam + mix(vec3(1., .72, .42), q, .5) * (1. - smoothstep(0., .5, n.z)) * exp(-max(vCp.y * s - 2.4, 0.) / .7) * uBeam * (.7 + 2.2 * uHot) * mix(.35, 1., uLift) + vec3(.030, .026, .024) * uHot * top;
    vec3 ic = vec3(.88, .82, .74) * mix(dot(lamp, vec3(.12)) + .10 * dot(uAmb, vec3(.33)) + .03, .66 + .5 * uHot, uLift) + env(R, .3) * .3; col = mix(col, ic + q * wv, ink); gl_FragColor = vec4(finish(max(col, 0.)), 1.);
  }`;

/* the capsule: a lens over a slowly turning wave of dark liquid with a soap-film skin */
const CAPSULE = /* glsl */`${GLSL}${COMMON} uniform vec2 uG; uniform float uSl, uBub;
  void main(){${FRAME}
    vec2 c0 = ${v2(LAYOUT.cap)}, o = -v.xy / max(v.z, .3); vec2 q = p - c0; float rr0 = length(vec2(max(abs(q.x) - 11.5, 0.), q.y)) / 5.4; vec2 x = q + o * .9 - n.xy * 1.7 * (1. - .4 * rr0); vec2 gq = vec2(uG.x, uG.y);
    float m = clamp(length(gq), 0., 1.); vec2 d = m > .02 ? gq / m : vec2(0., -1.), a = vec2(-d.y, d.x); float sx = dot(x, a), wl = sin(sx * .26 + uT * .85 + uFlow) * 1.45 + sin(sx * .11 - uT * .5 + 1.3) * .9 + sin(sx * .9 + uT * 7.) * abs(uSl) * .7;
    float lvl = -dot(x, d) + uSl * sx * .16 + wl * (1. - .5 * abs(x.x) / 17.), blob_ = 2.8 - length((x - vec2(sin(uT * .4) * 2., .3)) * vec2(.34, 1.)) + wl * .5, air = mix(blob_, lvl, smoothstep(.08, .40, m)), aw = max(fwidth(air), .05), liq = smoothstep(aw, -aw, air), dep = max(-air, 0.), wall = max(1. - rr0, 0.) * 5.4;
    float h = uHue + sx * .030 + uT * .04 + dot(v.xy, vec2(.8, .5)); float on = .30 + .70 * uBeam, lit = mix(.45 + dot(lamp, vec3(.3)), 1., uLift);
    vec3 body = vec3(.010, .010, .016) + pal(h + dep * .12) * (.42 * exp(-dep * 1.1) + .035) * on + pal(h + .35 - wall * .12) * exp(-wall * 1.5) * .42 * on;
    vec3 gas = vec3(.008, .008, .011) + pal(h + .62) * exp(-wall * 1.5) * .16 * on; vec3 col = mix(gas, body, liq);
    col += mix(vec3(1.), pal(h + .1), .45) * exp(-air * air / .020) * (.70 + .6 * uBeam) + pal(h + .3) * exp(-pow((air + .75) / .22, 2.)) * .38 * on;
    for (int i = 0; i < 7; i++) { float k = float(i), ph = fract(uT * (.045 + .013 * k) * (1. + uBub * 5.) + k * .37); vec2 bc = a * (sin(k * 7.3) * 12.5 + sin(uT * .6 + k) * .6) - d * (ph * 9. - 4.6); float rb = .30 + .42 * fract(k * .618) + uBub * .15, l = length(x - bc), inl = smoothstep(.1, -.5, dot(-bc, d) * -1. * 0. - 0. + (-dot(bc, d) + sin(dot(bc, a) * .26 + uT * .85 + uFlow) * 1.45)); float rg = smoothstep(.13, .02, abs(l - rb)), hl = smoothstep(.16, .04, length(x - bc - vec2(-.32, .34) * rb)); col += (pal(h + l * .5) * rg * .75 + hl * 1.1 + smoothstep(rb, 0., l) * .03) * mix(.35, 1., inl) * on * smoothstep(0., .12, ph) * smoothstep(1., .85, ph); }
    col *= lit; col += pal(uHue + p.x * .03) * wv * .9; col *= mix(1., .30, smoothstep(.74, 1.02, rr0));
    vec3 N = F * n, R = reflect(-V, N); float nv = max(dot(n, v), 0.), fr = .045 + .955 * pow(1. - nv, 4.); col += env(R, .02) * fr * 1.35 + studio(R, .015) * .10 * uLift + lamp * pow(max(dot(R, toL), 0.), 140.) * 1.4 + (1. - uLift) * windowMirror(vWp, V, N, .1) * .5; col += split(V, N, F * vec3(n.xy * .35, 0.), 1.4, .05) * smoothstep(.70, 1., rr0) * .45 * uLift; col += pal(h) * uHot * .10;
    gl_FragColor = vec4(finish(max(col, 0.)), 1.);
  }`;

/* light that leaves the edge into the air */
const AURA = /* glsl */`varying vec2 vP; uniform float uLift, uHue, uBeam, uT, uFlow; uniform vec4 uW[${WAVES}]; vec3 pal(float h){ vec3 c = .5 + .5 * cos(6.28318 * (h - vec3(.0, .36, .66))); return c * c; }
  void main(){ vec2 q = abs(vP) - vec2(${W / 2 - 8}., ${H / 2 - 8}.); float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - 8.; if (d < -1.5) discard; float a = atan(vP.y * 1.4, vP.x) / 6.28318, run = fract(a - uT * .10 - uFlow * .1), r2 = fract(run + .5), k = .40 + exp(-run * 7.) * smoothstep(0., .07, run) * 1.6 + .9 * exp(-r2 * 9.) * smoothstep(0., .07, r2);
    for (int i = 0; i < ${WAVES}; i++) { vec4 w = uW[i]; if (w.z < 0.) continue; float x = (length(vP - w.xy) - w.z * 74.) / (6. + w.z * 12.); k += exp(-x * x) * exp(-w.z * 1.1) * w.w * 4.; }
    float x = max(d, 0.), g = (.050 * exp(-x / 2.2) + .007 * exp(-x / 8.)) * smoothstep(36., 10., x); gl_FragColor = vec4(mix(vec3(1., .74, .55), pal(a + uHue + uT * .03) * 1.4, .55) * g * k * uBeam * uLift, 1.); }`;

export function createCard(renderer, light, nodes, tw, sound, { reduced, touch, lite }) {
  const U = light.U, root = nodes.Contact_Root, piv = nodes.Card_Pivot, back = nodes.Card_Back; if (!root || !piv || !back) return null;
  const small = new T.CanvasTexture(paintCard(560)); let big = null; const setup = t => { t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 8; return t; }; setup(small);
  document.fonts?.load('700 40px Manrope').then(() => { small.image = paintCard(560); small.needsUpdate = true; big?.dispose(); big = null; }).catch(() => {});
  const S = { uInv: { value: new T.Matrix4() }, art: { value: small }, uTexel: { value: 1 / 560 }, uLift: { value: 0 }, uHue: { value: 0 }, uFlow: { value: 0 }, uBeam: { value: 1 }, uT: { value: 0 }, uHover: { value: 0 }, uDialA: { value: 0 }, uCur: { value: new T.Vector3() }, uCurK: { value: 0 }, uW: { value: Array.from({ length: WAVES }, () => new T.Vector4(0, 0, -1, 0)) }, uG: { value: new T.Vector2() }, uSl: { value: 0 }, uBub: { value: 0 } };
  const mats = [], make = (frag, own = {}) => { const m = new T.ShaderMaterial({ defines: { TAPS: lite ? 3 : 6, SPLIT: lite ? 5 : 9, FAN: lite ? 7 : 13 }, uniforms: { ...U, ...S, uHot: { value: 0 }, ...own }, vertexShader: VERT, fragmentShader: frag }); mats.push(m); return m; };
  const metal = k => make(METAL, { uKind: { value: k } }), look = { Contact_Card: make(PLATE), Card_Rims: metal(0), Card_Dial: metal(1), Card_Disc: metal(2), Card_Switch: metal(3), Card_Roller: metal(4), Card_GoFront: make(KEY), Card_Go: make(KEY), Card_Capsule: make(CAPSULE), Card_CapsuleBack: make(CAPSULE) }; look.Card_RimsBack = look.Card_Rims;
  const meshes = []; piv.traverse(o => o.isMesh && meshes.push(o));
  const aura = new T.Mesh(new T.PlaneGeometry(.098 + .076, .060 + .076), new T.ShaderMaterial({ uniforms: S, vertexShader: 'varying vec2 vP; void main(){ vP = position.xy * 1000.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: AURA, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor }));
  aura.rotation.x = -Math.PI / 2; aura.raycast = () => {}; aura.renderOrder = 4; piv.add(aura); mats.push(aura.material);
  const N = nodes, rest = { p: piv.position.clone(), q: piv.quaternion.clone() }, hover = N.Anchor_CardHover.getWorldPosition(new T.Vector3()), home = {}; for (const n of ['Card_Dial', 'Card_Disc', 'Card_Switch', 'Card_Go', 'Card_GoFront', 'Card_Roller']) home[n] = { p: N[n].position.clone(), q: N[n].quaternion.clone() };
  let lift = 0, liftGoal = 0, held = false, yaw = 0, pitch = 0, vy = 0, vp = 0, turnTo = null, dialA = 0, dialV = 0, tick = 0, rollA = 0, rollV = 0, rtick = 0, glow = 1, glowV = 1, slV = 0, slAng = 0, bub = 0, pop = 0, popV = 0, wi = 0, tx = 0, ty = 0, gx_ = 0, gy_ = 0, late = -1, hot = null;
  const sv = new T.Vector2(), ss = new T.Vector2(), q1 = new T.Quaternion(), q2 = new T.Quaternion(), qy = new T.Quaternion(), qx = new T.Quaternion(), bx = new T.Vector3(), by = new T.Vector3(), bz = new T.Vector3(), m4 = new T.Matrix4(), wp = new T.Vector3(), w2 = new T.Vector3(), inv = new T.Matrix4(), sc = new T.Vector3(), sph = new T.Vector3(), AX = new T.Vector3(1, 0, 0), AY = new T.Vector3(0, 1, 0), AZ = new T.Vector3(0, 0, 1), loc = new T.Vector3();
  const layer = n => { meshes.forEach(o => o.layers.set(n)); aura.layers.set(n); };
  /** world point → millimetres on the side it lies on */
  const onSide = p => { loc.copy(p).applyMatrix4(S.uInv.value).multiplyScalar(1000); return [loc.x, -loc.z * (loc.y > 0 ? 1 : -1)]; };
  const wave = (x, y, k = 1, age = 0) => { S.uW.value[wi].set(x, y, age, k); wi = (wi + 1) % WAVES; };
  const sideUp = () => Math.abs(Math.round(pitch / Math.PI) + Math.round(yaw / Math.PI)) % 2;
  const push = (n, d, done) => { const o = N[n], r = home[n].p; tw.run(75, e => { o.position.copy(r); o.position.y -= d * e; }, { done: () => tw.run(240, e => { o.position.y = r.y - d * (1 - e); }, { done }) }); };
  const turned = () => { const t = Math.round(dialA / (TAU / 40)); if (t !== tick) { tick = t; sound.tick(); } };
  return {
    root, piv, meshes, small, uniforms: S, look, wave, get lift() { return lift; }, get up() { return liftGoal > 0; }, get side() { return sideUp(); }, get glow() { return glow; }, get dial() { return dialA; }, get roll() { return rollA; },
    material: o => look[o.name] || look.Card_Rims,
    /** the sharp artwork takes a moment to paint: done while nobody is waiting for it */
    prepare() { if (big) return; big = setup(new T.CanvasTexture(paintCard(touch ? 1400 : 2048))); renderer.initTexture(big); },
    raise(v) { liftGoal = v ? 1 : 0; late = v && !reduced ? .55 : -1; if (v) { yaw = reduced ? 0 : -.55; pitch = reduced ? 0 : .35; vy = reduced ? 0 : 5.5; vp = 0; this.prepare(); S.art.value = big; S.uTexel.value = 1 / big.image.width; } else { this.point(null); turnTo = null; pitch = ((pitch + Math.PI) % TAU + TAU) % TAU - Math.PI; yaw = ((yaw + Math.PI) % TAU + TAU) % TAU - Math.PI; } },
    /** spin by a drag, pixels */
    grab(v) { held = v; if (v) turnTo = null; }, drag(dx, dy) { yaw += dx * CARD.spin; pitch += dy * CARD.spin; vy = lerp(vy, dx * CARD.spin * 60, .4); vp = lerp(vp, dy * CARD.spin * 60, .4); slV += (dx - dy) * .004; },
    flip() { turnTo = ((turnTo ?? Math.round(pitch / Math.PI) * Math.PI) / Math.PI + 1) * Math.PI; if (reduced) { pitch = turnTo; vp = 0; } else late = .42; sound.whoosh?.(); },
    turnDial(d) { dialA += d; dialV = d * 60; turned(); }, turnRoller(d) { rollA += d; rollV = d * 60; },
    /** the dial is a button too: a ring of light starts under it */
    press(n) { const o = n && n.name === 'Card_Disc' ? 'Card_Disc' : n ? 'Card_Dial' : sideUp() ? 'Card_Disc' : 'Card_Dial', c = o === 'Card_Disc' ? LAYOUT.disc : LAYOUT.dial; push(o, .0011); wave(c[0], c[1], 1.25, .10); wave(c[0], c[1], .7, -.0); dialV += 5; sound.key(); }, nudgeRoller() { rollV += 9; wave(LAYOUT.roller[0], LAYOUT.roller[1], .5, .04); sound.tick(); },
    pressGo(done, n) { const o = n && n.name === 'Card_GoFront' ? 'Card_GoFront' : n ? 'Card_Go' : sideUp() ? 'Card_Go' : 'Card_GoFront'; wave(LAYOUT.key[0], LAYOUT.key[1], 1); sound.key(); push(o, .0007, done); },
    toggle() { glow = glow ? 0 : 1; sound.click(); const o = N.Card_Switch, a = o.position.x, b = home.Card_Switch.p.x + (glow ? 0 : .0098); tw.run(150, e => { o.position.x = a + (b - a) * e; }); if (glow) wave(LAYOUT.sw[0], LAYOUT.sw[1], 1.1); return glow; },
    shake() { slV += 9 * (Math.random() < .5 ? -1 : 1); bub = 1; wave(LAYOUT.cap[0], LAYOUT.cap[1], .55); sound.drop(); },
    /** a finger on the glass: a ring of light runs out from it */
    tap(p) { const [x, y] = onSide(p); wave(x, y, 1); vp -= y * .012; vy += x * .010; sound.drop(); },
    /** what the pointer is over: that part lights up, nothing ever gets darker */
    point(n) { const o = n ? n.name : null; hot = o && look[o] ? o : null; },
    cursor(p) { if (p) { S.uCur.value.set(...onSide(p), 0); w2.copy(p).sub(hover); gx_ = clamp(w2.dot(bx) / .055, -1, 1); gy_ = clamp(w2.dot(by) / .036, -1, 1); } else gx_ = gy_ = 0; this.near = !!p; },
    pose: () => ({ yaw, pitch }),
    update(dt, cam) {
      const was = lift; lift = Math.abs(lift - liftGoal) < 1e-4 ? liftGoal : damp(lift, liftGoal, reduced ? 60 : 5.2, dt); S.uLift.value = clamp(lift * 1.6 - .1, 0, 1); root.userData.lifted = clamp(lift * 6, 0, 1); root.userData.glow = glowV * .8; glowV = damp(glowV, glow, 7, dt); S.uBeam.value = glowV; S.uT.value = U.uTime.value; bub = damp(bub, 0, 1.2, dt); S.uBub.value = bub;
      if (late > 0 && (late -= dt) <= 0) { late = -1; sideUp() ? wave(LAYOUT.disc[0], LAYOUT.disc[1], 1.1) : wave(LAYOUT.dial[0], LAYOUT.dial[1], 1.1); wave(-49, 30, .8, -.0); }
      let run = false; for (const w of S.uW.value) if (w.z >= 0) { w.z += dt; run = true; if (w.z > 3) w.z = -1; }
      for (const k in look) { const u = look[k].uniforms.uHot, g = k === hot ? 1 : 0; if (Math.abs(u.value - g) > .002) { u.value = damp(u.value, g, 11, dt); run = true; } }
      // parts on the back come out once the card has left the table
      const pg = lift > .30 ? 1 : 0; if (reduced) pop = pg; else { popV += ((pg - pop) * 190 - popV * 17) * dt; pop = Math.max(0, pop + popV * dt); } back.visible = pop > .02 && lift > .01; back.scale.set(1, clamp(pop, .001, 1.4), 1); aura.visible = lift > .01;
      if (Math.abs(dialV) > .01) { dialA += dialV * dt; dialV *= Math.exp(-3.0 * dt); turned(); run = true; } if (Math.abs(rollV) > .01) { rollA += rollV * dt; rollV *= Math.exp(-2.2 * dt); run = true; } { const t = Math.round(rollA / (TAU / 14)); if (t !== rtick) { rtick = t; sound.tick(); } }
      N.Card_Dial.quaternion.copy(home.Card_Dial.q).multiply(q1.setFromAxisAngle(AY, -dialA)); N.Card_Disc.quaternion.copy(home.Card_Disc.q).multiply(q1.setFromAxisAngle(AY, -dialA)); N.Card_Roller.quaternion.copy(home.Card_Roller.q).multiply(q1.setFromAxisAngle(AX, rollA)); S.uDialA.value = ((dialA % TAU) + TAU) % TAU; S.uHue.value = dialA * .16; S.uFlow.value = rollA * .9;
      S.uCurK.value = damp(S.uCurK.value, this.near && lift > .5 ? 1 : 0, 6, dt); if (S.uCurK.value < .002) S.uCurK.value = 0;
      if (lift > .0005 || was !== lift) {
        if (!held && turnTo !== null) { vp += ((turnTo - pitch) * 34 - vp * 8.6) * dt; pitch += vp * dt; vy *= Math.exp(-6 * dt); yaw += vy * dt; yaw = damp(yaw, Math.round(yaw / Math.PI) * Math.PI, 5, dt); if (Math.abs(turnTo - pitch) < .004 && Math.abs(vp) < .02) turnTo = null; }      // the button always lands on the other side
        else if (!held) { yaw += vy * dt; pitch += vp * dt; const f = Math.exp(-CARD.friction * dt); vy *= f; vp *= f; const y0 = Math.round(yaw / Math.PI) * Math.PI, p0 = Math.round(pitch / Math.PI) * Math.PI, calm = 1 - clamp((Math.abs(vy) + Math.abs(vp)) / 7, 0, 1); vy += (y0 - yaw) * CARD.spring * calm * dt; vp += (p0 - pitch) * CARD.spring * calm * dt; vy *= 1 - calm * dt * 4.5; vp *= 1 - calm * dt * 4.5; }
        // resting attitude in front of the camera: turned a little so the thickness shows, leaning after the pointer
        const sway = reduced || held ? 0 : 1, t = U.uTime.value; tx = damp(tx, sway * gx_, 4, dt); ty = damp(ty, sway * gy_, 4, dt);
        bz.copy(cam.position).sub(hover).normalize(); bx.set(0, 1, 0).cross(bz).normalize(); by.crossVectors(bz, bx); m4.makeBasis(bx, bz, by.clone().negate()); q1.setFromRotationMatrix(m4);
        q2.setFromAxisAngle(AZ, CARD.pose[0] - tx * .15 + Math.sin(t * .7) * .05 * sway); q1.multiply(q2); q2.setFromAxisAngle(AX, CARD.pose[1] - ty * .12 + Math.sin(t * .9) * .035 * sway); q1.multiply(q2); q2.setFromAxisAngle(AY, CARD.pose[2]); q1.multiply(q2);
        qx.setFromAxisAngle(AX, pitch); qy.setFromAxisAngle(AZ, -yaw); q1.multiply(q2.copy(qy).multiply(qx).normalize()); if (Math.round(yaw / Math.PI) & 1) q1.multiply(q2.set(0, 1, 0, 0));      // turned sideways the back would stand on its head: roll it half a turn while the card is edge-on
        root.updateMatrixWorld(); inv.copy(root.matrixWorld); wp.copy(rest.p).applyMatrix4(inv); inv.decompose(sph, q2, sc); q2.multiply(rest.q); const e = lift * lift * (3 - 2 * lift); w2.lerpVectors(wp, hover, e); w2.y += Math.sin(e * Math.PI) * .03; q2.slerp(q1, e);
        inv.copy(root.matrixWorld).invert(); piv.position.copy(w2).applyMatrix4(inv); root.getWorldQuaternion(qx).invert(); piv.quaternion.copy(qx.multiply(q2)); if (lift === 0) { piv.position.copy(rest.p); piv.quaternion.copy(rest.q); S.art.value = small; S.uTexel.value = 1 / 560; } layer(lift > .001 ? 1 : 0);
      }
      // gravity as the liquid in the capsule feels it, with inertia; on the back "down" is mirrored
      root.updateMatrixWorld(); piv.updateMatrixWorld(); S.uInv.value.copy(piv.matrixWorld).invert(); piv.matrixWorld.extractBasis(bx, by, bz); const s = by.dot(w2.copy(cam.position).sub(hover)) > 0 ? 1 : -1, ax = -bx.y, ay = bz.y * s, K = 46, C = 3.2; sv.x += ((ax - ss.x) * K - sv.x * C) * dt; sv.y += ((ay - ss.y) * K - sv.y * C) * dt; ss.x += sv.x * dt; ss.y += sv.y * dt; S.uG.value.copy(ss).clampLength(0, 1); slV += -slAng * 60 * dt; slV *= Math.exp(-1.7 * dt); slAng += slV * dt; S.uSl.value = clamp(slAng + sv.x * .25, -1.2, 1.2);
      bz.copy(cam.position).sub(hover).normalize(); bx.set(0, 1, 0).cross(bz).normalize(); by.crossVectors(bz, bx);      // left for cursor()
      return run || Math.abs(slAng) + Math.abs(slV) * .1 + sv.length() * .1 > .02 || Math.abs(glowV - glow) > .01 || lift > .0005;
    },
    dispose() { small.dispose(); big?.dispose(); aura.geometry.dispose(); mats.forEach(m => m.dispose()); },
  };
}
