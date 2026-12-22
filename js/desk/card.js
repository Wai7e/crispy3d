/* ============================================================
   Business card, a fidget: black anodised plate, foil that shifts colour with the angle, a dial with a push button,
   a slide switch for the light in the edge, a capsule with water, and one real key on the back that leads to the contacts.
   The artwork is painted at run time (no image to download), one channel per finish: R engraved gold, G iridescent foil.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { CARD, LIGHT } from './config.js';
import { GLSL } from './lighting.js';
import { clamp, damp, lerp } from './state.js';

const CW = .098, CH = .060, DIAL = [.0310, -.0130], TAU = Math.PI * 2;

export function paintCard(w = 1680) {
  const c = document.createElement('canvas'), mm = w / 98; c.width = w; c.height = Math.round(120 * mm); const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'lighter';
  const F = (px, wt = 600) => `${wt} ${px * mm}px Manrope, system-ui, sans-serif`, gold = a => `rgb(${255 * a | 0},0,0)`, foil = a => `rgb(0,${255 * a | 0},0)`;
  const text = (s, x, y, px, wt, a = 1, sp = 0, al = 'left', col = gold) => { g.font = F(px, wt); g.letterSpacing = sp * mm + 'px'; g.textAlign = al; g.fillStyle = col(a); g.fillText(s, x * mm, y * mm); };
  // two sets of ripples that meet: one starts at the dial, the other outside the plate
  const ripples = (oy, cx, cy, step, n, wd, a0) => { g.save(); g.beginPath(); g.rect(0, oy * mm, w, 60 * mm); g.clip(); for (let i = 0; i < n; i++) { const r = (14.2 + i * step) * mm, a = a0 * Math.exp(-i * step / 46); if (a < .03) break; g.beginPath(); for (let k = 0; k <= 180; k++) { const t = k / 180 * TAU, q = r * (1 + .012 * Math.sin(t * 5 + i * .22) + .006 * Math.sin(t * 9 - i * .4)), x = cx * mm + Math.cos(t) * q, y = (cy + oy) * mm + Math.sin(t) * q; k ? g.lineTo(x, y) : g.moveTo(x, y); } g.strokeStyle = foil(a); g.lineWidth = wd * mm; g.stroke(); } g.restore(); };
  /* front: 0…60 mm */
  ripples(0, 49 + 31, 30 + 13, 1.05, 90, .20, .95); ripples(0, -9, 66, 1.45, 70, .14, .50);
  g.globalCompositeOperation = 'source-over'; const clearBox = (x, y, a, b, r) => { g.save(); g.fillStyle = 'rgba(0,0,0,.30)'; for (let i = 0; i < 14; i++) { const o = r * (1 - i / 13) * mm; g.beginPath(); g.roundRect(x * mm - o, y * mm - o, a * mm + o * 2, b * mm + o * 2, Math.min(a, b) * mm * .4 + o); g.fill(); } g.restore(); };
  clearBox(9, 13, 44, 14, 7); clearBox(9, 43.5, 31, 10, 5); clearBox(73, 11, 14, 10.5, 5); clearBox(19, 40.4, 11, 2.2, 1.6); g.globalCompositeOperation = 'lighter';
  text('CRISPY°', 7.6, 20.4, 12.4, 800, 1, -.28); text('ARCHVIZ  ·  FLUIDS  ·  REAL-TIME', 8.1, 27.6, 2.15, 700, .95, .30);
  text('FLUID', 24.5, 42.2, 1.45, 700, .55, .42, 'center'); text('EDGE', 80, 21.0, 1.45, 700, .55, .42, 'center');
  g.strokeStyle = gold(.75); g.lineWidth = .16 * mm; for (let i = 0; i < 60; i++) { const a = i / 60 * TAU, r0 = 13.0, r1 = i % 5 ? 13.6 : 14.4; g.beginPath(); g.moveTo((80 + Math.cos(a) * r0) * mm, (43 + Math.sin(a) * r0) * mm); g.lineTo((80 + Math.cos(a) * r1) * mm, (43 + Math.sin(a) * r1) * mm); g.stroke(); }
  /* back: 60…120 mm, read after flipping the card over its long axis */
  ripples(60, 104, -4, 1.25, 110, .16, .75); g.globalCompositeOperation = 'source-over'; clearBox(10, 73, 38, 36, 8); clearBox(52, 102, 36, 9, 5); g.globalCompositeOperation = 'lighter';
  text(CARD.name, 8, 77.6, 8.4, 800, 1, -.16); text(CARD.role.toUpperCase(), 8.3, 83.0, 1.95, 700, .8, .36);
  [['MAIL', CARD.mail], ['TELEGRAM', CARD.telegram], ['CHANNEL', CARD.channel]].forEach(([k, v], i) => { const y = 95.4 + i * 6.6; text(k, 8.3, y - 2.9, 1.30, 700, .5, .30); text(v, 8.2, y, 2.55, 600, 1, 0); });
  return c;
}

export function createCard(renderer, light, nodes, tw, sound, { reduced, touch }) {
  const U = light.U, root = nodes.Contact_Root, piv = nodes.Card_Pivot, plate = nodes.Contact_Card; if (!root || !piv) return null;
  const small = new T.CanvasTexture(paintCard(560)); let big = null; const setup = t => { t.flipY = false; t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 8; return t; }; setup(small);
  document.fonts?.load('700 40px Manrope').then(() => { small.image = paintCard(560); small.needsUpdate = true; big?.dispose(); big = null; }).catch(() => {});
  const S = { hue: { value: 0 }, pulse: { value: new T.Vector4(0, 0, -1, 0) }, cur: { value: new T.Vector3(0, 2, 0) }, curK: { value: 0 }, art: { value: small }, texel: { value: 1 / 560 }, lift: { value: 0 }, uInvN: { value: new T.Matrix3() }, uHover: { value: 0 } };
  const mat = new T.ShaderMaterial({
    defines: { TAPS: 6 }, uniforms: { ...U, ...S }, vertexShader: 'varying vec3 W, N, X, Y; varying vec2 u; varying vec3 o; void main(){ u = uv; o = position; vec4 w = modelMatrix * vec4(position, 1.); W = w.xyz; mat3 m = mat3(modelMatrix); N = m * normal; X = m * vec3(1., 0., 0.); Y = m * vec3(0., 0., -1.); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`${GLSL}
      varying vec3 W, N, X, Y, o; varying vec2 u; uniform sampler2D art; uniform samplerCube uEnvCube; uniform float hue, texel, lift, curK, uHover; uniform vec4 pulse, uWave; uniform vec3 cur; uniform vec2 uModeFrom, uModeTo;
      float hsh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      vec3 spect(float h){ return clamp(.52 + .56 * cos(6.2832 * (h + vec3(.0, .36, .67))), 0., 1.5); }
      float ggx(vec3 n, vec3 v, vec3 l, float a){ vec3 h = normalize(v + l); float d = max(dot(n, h), 0.); d = d * d * (a * a - 1.) + 1.; return a * a / (3.1416 * d * d) * max(dot(n, l), 0.) / max(4. * max(dot(n, v), .08) * max(dot(n, l), .08), .02); }
      void main(){
        vec3 n = normalize(N), x = normalize(X), y = normalize(Y), V = normalize(cameraPosition - W); vec2 t = texture2D(art, u).rg; float e = texel * 1.2;
        vec2 gx = texture2D(art, u + vec2(e, 0.)).rg - texture2D(art, u - vec2(e, 0.)).rg, gy = texture2D(art, u + vec2(0., e)).rg - texture2D(art, u - vec2(0., e)).rg; float fw = clamp(1.4 - fwidth(u.x) / texel * .5, 0., 1.);
        vec2 mm = o.xz * 1000.; float front = step(0., o.y); vec2 q = mm - vec2(${(DIAL[0] * 1000).toFixed(1)}, ${(-DIAL[1] * 1000).toFixed(1)}); float rp = length(q), pw = pulse.z < 0. ? 0. : exp(-pow((rp - pulse.z * 95.) / 5., 2.)) * exp(-pulse.z * 1.6) * front;
        float br = (hsh(vec2(floor(mm.y * 26.), 1.)) - .5) * .05 * (1. - clamp(fwidth(mm.y) * 9., 0., 1.));
        n = normalize(n + x * (-gx.r * .55 - gx.g * .20) * fw + y * (gy.r * .55 + gy.g * .20 + br) * fw + (x * q.x - y * q.y) / max(rp, 1.) * pw * .22);
        vec3 toL = uLampPos - W; float dL = length(toL); toL /= dL; float sh = lift > .5 ? 1. : lampShadow(uShAll, W + n * .002); vec3 lamp = uLampCol * uLamp * lampE(W, toL, dL) * sh; float nl = max(dot(n, toL), 0.), nv = max(dot(n, V), 0.);
        vec3 toC = cur - W; float dC = length(toC); toC /= dC; vec3 cl = vec3(1., .93, .86) * curK * .0045 / (dC * dC + .004);
        vec3 R = reflect(-V, n); float fr = pow(1. - nv, 5.);
        vec3 mir = screenMirror(W, V, n, .22) + windowMirror(W, V, n, .24); vec3 envS = textureLod(uEnvCube, R, 2.6).rgb * uAmbLevel, envD = textureLod(uEnvCube, n, 6.).rgb * uAmbLevel;
        // plate: black anodised aluminium
        float band0 = lift * smoothstep(-.2, .5, R.y);
        vec3 f0 = vec3(.055), alb = vec3(.0105, .0102, .0108); vec3 Fz = f0 + (1. - f0) * fr; vec3 col = band0 * vec3(.012) + alb * (envD + lamp * nl + cl * max(dot(n, toC), 0.) + screenE(W, n) + winE(W, n)) + (envS + mir) * Fz + lamp * ggx(n, V, toL, .16) * Fz * 3.1416 + cl * ggx(n, V, toC, .12) * Fz * 3.1416;
        // engraved gold
        vec3 gd = vec3(.92, .66, .34); float band = lift * (smoothstep(.02, .30, R.y + R.x * .25 + (mm.x + mm.y * .6) * .0032) * smoothstep(.75, .34, R.y + R.x * .25 + (mm.x + mm.y * .6) * .0032)); vec3 gc = gd * (envS * 1.6 + mir + envD * .5 + band * vec3(.34, .30, .26) + lift * .040 + lamp * (ggx(n, V, toL, .20) * 3.1416 + nl * .22) + cl * (ggx(n, V, toC, .20) * 3.1416 + .30) + vec3(.012)); col = mix(col, gc, t.r);
        // iridescent foil: a grating, colour follows the angle between light and eye
        vec3 hv = normalize(V + normalize(mix(toL, toC, curK * .6))); float ph = dot(hv, x) * 2.6 + dot(hv, y) * 1.9 + rp * .012 + hue / 6.2832 + pw * .8 + u.y * .35; vec3 ir = spect(fract(ph)); float lum = dot(envS, vec3(.33)) * 2.2 + .020 + lift * .010 + band * .055 + dot(lamp, vec3(.4)) * (nl * .9 + ggx(n, V, toL, .34) * 1.4) + dot(cl, vec3(.4)) * (.5 + ggx(n, V, toC, .3) * 1.6) + dot(mir, vec3(.3)); float glint = .75 + .6 * smoothstep(.82, 1., hsh(floor(mm * 9.) + floor(ph * 3.))) * lift;
        col = mix(col, ir * lum * 1.25 * glint, t.g * (1. - t.r)); col += ir * pw * (t.g * 1.2 + .05) * .9;
        float wd = distance(W, uWave.xyz) - uWave.w; vec2 mode = mix(uModeTo, uModeFrom, smoothstep(-.012, .012, wd)) * (1. - lift); col = mix(col, vec3(.46, .45, .435) * (lamp * nl + vec3(.075) * uAmbLevel), mode.x); col = mix(col, vec3(.004), mode.y);
        col += uHover * (vec3(.030, .021, .013) + t.r * vec3(.10, .07, .04)); gl_FragColor = vec4(col, 1.);
      }`,
  });
  /* water in the capsule */
  const Q = { g: { value: new T.Vector2(0, 0) }, sl: { value: 0 }, tm: U.uTime, glow: { value: 1 }, col: { value: new T.Color(.16, .55, .95) }, bub: { value: 0 } };
  const capM = new T.ShaderMaterial({ defines: { TAPS: 4 }, uniforms: { ...U, ...Q, lift: S.lift }, vertexShader: 'varying vec2 u; varying vec3 W, N; void main(){ u = uv; vec4 w = modelMatrix * vec4(position, 1.); W = w.xyz; N = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: /* glsl */`${GLSL}
    varying vec2 u; varying vec3 W, N; uniform vec2 g; uniform float sl, tm, glow, bub, lift; uniform vec3 col; uniform samplerCube uEnvCube;
    void main(){ vec2 p = vec2((u.x - .5) * 35., (.5 - u.y) * 9.); float m = clamp(length(g), 0., 1.); vec2 d = m > .02 ? g / m : vec2(0., -1.); vec2 a = vec2(-d.y, d.x);
      vec3 n = normalize(N), V = normalize(cameraPosition - W); float ex = (abs(p.y) / 4.5), rim = smoothstep(.45, 1., max(ex, (abs(p.x) - 13.) / 4.5));
      float s = dot(p, a); float half_ = -dot(p, d) + sl * s * .16 + sin(s * .9 + tm * 7.) * abs(sl) * .8 + sin(s * 2.1 - tm * 5.) * abs(sl) * .3; float flat_ = 2.6 - length((p - vec2(sin(tm * .4) * 1.5, .6)) * vec2(.42, 1.)); float air = mix(flat_, half_ + .4, smoothstep(.10, .45, m)); float w = smoothstep(.12, -.12, air);
      vec3 toL = uLampPos - W; float dL = length(toL); toL /= dL; vec3 lamp = uLampCol * uLamp * lampE(W, toL, dL); vec3 E = textureLod(uEnvCube, n, 5.).rgb * uAmbLevel + lamp * max(dot(n, toL), 0.) * .8 + winE(W, n);
      float depth = clamp(-air * .16, 0., 1.); vec3 liq = col * (.022 + .16 * glow * (.45 + .55 * (1. - ex * ex)) * mix(1.25, .55, depth)) + col * E * .8; float b = 0.; for (int i = 0; i < 6; i++) { float f = float(i); vec2 c = vec2(sin(f * 7.3) * 13., 0.) - d * (mod(tm * (.8 + f * .23) * (1. + bub * 5.) + f * 1.7, 9.) - 4.5) * vec2(1., .9); float r = .28 + .22 * fract(f * .618) + bub * .15; float q = length(p - c); b += smoothstep(r, r - .12, q) - .75 * smoothstep(r - .1, r - .25, q); } liq += col * b * (.10 + .30 * glow) + b * .02;
      vec3 gas = vec3(.010, .011, .013) + E * .02 + col * glow * .018; vec3 c = mix(gas, liq, w); c += smoothstep(.55, .0, abs(air)) * (col * .28 * glow + E * .35 + .010); c *= 1. - rim * .55;
      vec3 R = reflect(-V, normalize(n + vec3(0., 0., 0.) + normalize(vec3(.0001) + dFdy(W)) * ex * -.55 * sign(p.y))); c += textureLod(uEnvCube, R, 1.2).rgb * uAmbLevel * (.05 + .5 * rim) + lamp * pow(max(dot(R, toL), 0.), 90.) * 1.6; float hl = smoothstep(.55, .0, abs(p.y - 2.6)) * smoothstep(16., 12., abs(p.x)); c += hl * (.018 + .10 * dot(E, vec3(.33))); gl_FragColor = vec4(c, 1.); }` });
  plate.material = Array.isArray(plate.material) ? plate.material : plate.material;
  const rest = { p: piv.position.clone(), q: piv.quaternion.clone() }, dial = nodes.Card_Dial, btn = nodes.Card_Button, sw = nodes.Card_Switch, cap = nodes.Card_Capsule, go = nodes.Card_Go, edge = nodes.Card_Edge, hover = nodes.Anchor_CardHover.getWorldPosition(new T.Vector3());
  const b0 = btn.position.clone(), s0 = sw.position.clone(), g0 = go.position.clone(), d0 = dial.quaternion.clone(); let lift = 0, liftGoal = 0, held = false, yaw = 0, pitch = 0, vy = 0, vp = 0, turnTo = null, dialA = 0, dialV = 0, tick = 0, pulse = -1, glow = 1, glowV = 1, slV = 0, slAng = 0, slPrev = 0, bub = 0; const sv = new T.Vector2(), ss = new T.Vector2(), q1 = new T.Quaternion(), q2 = new T.Quaternion(), qy = new T.Quaternion(), qx = new T.Quaternion(), bx = new T.Vector3(), by = new T.Vector3(), bz = new T.Vector3(), m4 = new T.Matrix4(), wp = new T.Vector3(), w2 = new T.Vector3(), inv = new T.Matrix4(), sc = new T.Vector3(), AX = new T.Vector3(1, 0, 0), AZ = new T.Vector3(0, 0, 1), sph = new T.Vector3();
  const meshes = []; piv.traverse(o => o.isMesh && meshes.push(o));
  const layer = n => meshes.forEach(o => o.layers.set(n));
  return {
    root, piv, material: mat, capsule: capM, meshes, small, uniforms: S, get lift() { return lift; }, get up() { return liftGoal > 0; }, get side() { return Math.abs(Math.round(pitch / Math.PI) + Math.round(yaw / Math.PI)) % 2; }, get glow() { return glow; },
    /** the sharp artwork takes a moment to paint: done while nobody is waiting for it */
    prepare() { if (big) return; big = setup(new T.CanvasTexture(paintCard(touch ? 1260 : 1960))); renderer.initTexture(big); },
    raise(v) { liftGoal = v ? 1 : 0; if (v) { yaw = reduced ? 0 : -.55; pitch = reduced ? 0 : .35; vy = reduced ? 0 : 5.5; vp = 0; this.prepare(); S.art.value = big; S.texel.value = 1 / big.image.width; } else { turnTo = null; pitch = ((pitch + Math.PI) % TAU + TAU) % TAU - Math.PI; yaw = ((yaw + Math.PI) % TAU + TAU) % TAU - Math.PI; } },
    /** spin by a drag, pixels */
    grab(v) { held = v; if (v) turnTo = null; }, drag(dx, dy) { yaw += dx * CARD.spin; pitch += dy * CARD.spin; vy = lerp(vy, dx * CARD.spin * 60, .4); vp = lerp(vp, dy * CARD.spin * 60, .4); slV += (dx - dy) * .004; },
    flip() { turnTo = ((turnTo ?? Math.round(pitch / Math.PI) * Math.PI) / Math.PI + 1) * Math.PI; if (reduced) { pitch = turnTo; vp = 0; } sound.whoosh?.(); },
    turnDial(d) { dialA += d; dialV = d * 60; const t = Math.round(dialA / .2618); if (t !== tick) { tick = t; sound.tick(); } }, nudge() { dialV += 7; },
    press() { pulse = 0; sound.key(); const r = b0; tw.run(70, e => { btn.position.copy(r); btn.position.y -= .0011 * e; }, { done: () => tw.run(220, e => { btn.position.y = r.y - .0011 * (1 - e); }) }); },
    pressGo(done) { sound.key(); tw.run(90, e => { go.position.y = g0.y + .0009 * e; }, { done: () => tw.run(200, e => { go.position.y = g0.y + .0009 * (1 - e); }, { done }) }); },
    toggle() { glow = glow ? 0 : 1; sound.click(); const a = sw.position.x, b = s0.x + (glow ? 0 : .0086); tw.run(130, e => { sw.position.x = a + (b - a) * e; }); return glow; },
    shake() { slV += 9 * (Math.random() < .5 ? -1 : 1); bub = 1; sound.drop(); },
    cursor(p) { if (p) S.cur.value.lerp(p, .35); S.curK.value = damp(S.curK.value, p && lift > .5 ? 1 : 0, 6, .016); },
    pose: () => ({ yaw, pitch }),
    update(dt, cam) {
      const was = lift; lift = Math.abs(lift - liftGoal) < 1e-4 ? liftGoal : damp(lift, liftGoal, reduced ? 60 : 5.2, dt); S.lift.value = lift > .02 ? 1 : 0; root.userData.lifted = clamp(lift * 6, 0, 1); root.userData.glow = glowV; glowV = damp(glowV, glow, 8, dt);
      const E = LIGHT.glow, k = .03 + .97 * glowV * (1 + (pulse >= 0 ? 1.4 * Math.exp(-pulse * 5) : 0)); edge.material.color.setRGB(E[0] * k, E[1] * k, E[2] * k); Q.glow.value = .12 + .88 * glowV; bub = damp(bub, 0, 1.2, dt); Q.bub.value = bub;
      if (this.shiny) for (const m of this.shiny) m.envMapIntensity = 1 + 4 * lift; edge.scale.set(1 + .0062 * lift, 1, 1 + .0101 * lift);
      if (Math.abs(dialV) > .01) { const d = dialV * dt; dialA += d; dialV *= Math.exp(-3.4 * dt); const t = Math.round(dialA / .2618); if (t !== tick) { tick = t; sound.tick(); } } dial.quaternion.copy(d0).multiply(q1.setFromAxisAngle(w2.set(0, 1, 0), -dialA)); S.hue.value = dialA * 1.35 + (lift > .5 && !reduced ? U.uTime.value * .12 : 0);
      if (pulse >= 0) { pulse += dt; if (pulse > 2.2) pulse = -1; } S.pulse.value.z = pulse;
      if (lift > .0005 || was !== lift) {
        if (!held && turnTo !== null) { vp += ((turnTo - pitch) * 34 - vp * 8.6) * dt; pitch += vp * dt; vy *= Math.exp(-6 * dt); yaw += vy * dt; yaw = damp(yaw, Math.round(yaw / Math.PI) * Math.PI, 5, dt); if (Math.abs(turnTo - pitch) < .004 && Math.abs(vp) < .02) turnTo = null; }      // the button always lands on the other side
        else if (!held) { yaw += vy * dt; pitch += vp * dt; const f = Math.exp(-CARD.friction * dt); vy *= f; vp *= f; const ty = Math.round(yaw / Math.PI) * Math.PI, tp = Math.round(pitch / Math.PI) * Math.PI, calm = 1 - clamp((Math.abs(vy) + Math.abs(vp)) / 7, 0, 1); vy += (ty - yaw) * CARD.spring * calm * dt; vp += (tp - pitch) * CARD.spring * calm * dt; vy *= 1 - calm * dt * 4.5; vp *= 1 - calm * dt * 4.5; }
        // resting attitude in front of the camera: face to the eye, top edge up
        bz.copy(cam.position).sub(hover).normalize(); bx.set(0, 1, 0).cross(bz).normalize(); by.crossVectors(bz, bx); m4.makeBasis(bx, bz, by.clone().negate()); q1.setFromRotationMatrix(m4); const sway = reduced || held ? 0 : 1; qx.setFromAxisAngle(AX, pitch + Math.sin(U.uTime.value * .9) * .035 * sway - .06); qy.setFromAxisAngle(AZ, -yaw + Math.sin(U.uTime.value * .7) * .05 * sway); q1.multiply(q2.copy(qy).multiply(qx).normalize()); if (Math.round(yaw / Math.PI) & 1) q1.multiply(q2.set(0, 1, 0, 0));      // turned sideways the back would stand on its head: roll it half a turn while the card is edge-on
        root.updateMatrixWorld(); inv.copy(root.matrixWorld); wp.copy(rest.p).applyMatrix4(inv); inv.decompose(sph, q2, sc); q2.multiply(rest.q); const e = lift * lift * (3 - 2 * lift); w2.lerpVectors(wp, hover, e); w2.y += Math.sin(e * Math.PI) * .03; q2.slerp(q1, e);
        inv.copy(root.matrixWorld).invert(); piv.position.copy(w2).applyMatrix4(inv); root.getWorldQuaternion(qx).invert(); piv.quaternion.copy(qx.multiply(q2)); if (lift === 0) { piv.position.copy(rest.p); piv.quaternion.copy(rest.q); S.art.value = small; S.texel.value = 1 / 560; } layer(lift > .001 ? 1 : 0);
      }
      // gravity as the water in the capsule feels it, with inertia
      piv.updateMatrixWorld(); piv.matrixWorld.extractBasis(bx, by, bz); const gx = -bx.y, gy = bz.y, K = 46, C = 3.2; sv.x += ((gx - ss.x) * K - sv.x * C) * dt; sv.y += ((gy - ss.y) * K - sv.y * C) * dt; ss.x += sv.x * dt; ss.y += sv.y * dt; Q.g.value.copy(ss).clampLength(0, 1); slV += -slAng * 60 * dt; slV *= Math.exp(-1.7 * dt); slAng += slV * dt; Q.sl.value = clamp(slAng + sv.x * .25, -1.2, 1.2);
      const live = Math.abs(slAng) + Math.abs(slV) * .1 + sv.length() * .1 + Math.abs(dialV) + (pulse >= 0 ? 1 : 0) > .02 || Math.abs(glowV - glow) > .01; return live || lift > .0005;
    },
    dispose() { small.dispose(); big?.dispose(); mat.dispose(); capM.dispose(); },
  };
}
