/* ============================================================
   Pen display you can really draw on.
   Strokes are kept as vectors, so undo replays them; the picture lives in `art`, the panel shows `view` = art + interface.
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { TABLET } from './config.js';
import { clamp, damp } from './state.js';

const PW = .308, PH = .216, BASE = 1400;

export function createTablet(nodes, tw, sound, sketch, { scale = 1, onChange }) {
  const root = nodes.Tablet_Root, mesh = nodes.Tablet_Screen; if (!root || !mesh) return null;
  const [W, H] = TABLET.size, w = Math.round(W * scale), h = Math.round(H * scale), mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.scale(w / W, h / H); g.lineCap = g.lineJoin = 'round'; return [c, g]; };
  const [art, g] = mk(), [view, v] = mk(), tex = new T.CanvasTexture(view); tex.flipY = false; tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  const S = { tool: 'brush', color: 0, size: TABLET.size0 }, ops = []; let redo = [], cur = null, dirty = true, uiA = 0, uiGoal = 0, spinV = 0, cursor = null, hot = null;

  /* ---- drawing */
  const base = () => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); };
  const pen = o => { g.strokeStyle = g.fillStyle = o.tool === 'eraser' ? '#000' : TABLET.colors[o.color]; g.lineWidth = o.size * (o.tool === 'eraser' ? 3.2 : 1); };
  function seg(o, i) {                                                                 // quadratic through midpoints: smooth at any pointer rate
    const p = o.p, n = p.length / 2; pen(o); if (n === 1) { g.beginPath(); g.arc(p[0], p[1], g.lineWidth / 2, 0, 7); g.fill(); return; }
    const x = k => p[k * 2], y = k => p[k * 2 + 1], a = Math.max(0, i - 2), b = i - 1; g.beginPath(); g.moveTo(i < 2 ? x(0) : (x(a) + x(b)) / 2, i < 2 ? y(0) : (y(a) + y(b)) / 2); g.quadraticCurveTo(x(b), y(b), (x(b) + x(i)) / 2, (y(b) + y(i)) / 2); g.stroke();
  }
  const play = o => { if (o.clear) base(); else if (o.img) { base(); g.drawImage(o.img, 0, 0, W, H); } else { const n = o.p.length / 2; for (let i = n > 1 ? 1 : 0; i < n; i++) seg(o, i); } };
  const replay = () => { base(); let from = 0; ops.forEach((o, i) => { if (o.clear || o.img) from = i; }); for (let i = from; i < ops.length; i++) play(ops[i]); dirty = true; };
  if (sketch) ops.push({ img: sketch, keep: true }); replay();
  const changed = () => onChange?.(ops.some(o => !o.keep));

  /* ---- interface on the panel: swatches and the brush, only in the close-up */
  const SW = TABLET.colors.length, swX = i => W / 2 - (SW - 1) * 34 + i * 68, SY = H - 52;
  function ui() {
    v.globalAlpha = 1; v.drawImage(art, 0, 0, W, H); if (uiA < .01) return; v.globalAlpha = uiA;
    v.fillStyle = 'rgba(24,23,22,.92)'; v.beginPath(); v.roundRect(swX(0) - 48, SY - 36, (SW - 1) * 68 + 96, 72, 36); v.fill(); v.strokeStyle = 'rgba(255,255,255,.13)'; v.lineWidth = 1.5; v.stroke();
    TABLET.colors.forEach((c, i) => { const on = i === S.color && S.tool === 'brush'; v.fillStyle = c; v.beginPath(); v.arc(swX(i), SY, hot === i ? 20 : 17, 0, 7); v.fill(); if (on) { v.strokeStyle = '#fff'; v.lineWidth = 3; v.beginPath(); v.arc(swX(i), SY, 25, 0, 7); v.stroke(); } });
    if (cursor && !cur) { const r = Math.max(3, S.size * (S.tool === 'eraser' ? 1.6 : .5)); v.strokeStyle = 'rgba(255,255,255,.75)'; v.lineWidth = 1.6; v.beginPath(); v.arc(cursor[0], cursor[1], r, 0, 7); v.stroke(); }
    v.globalAlpha = 1;
  }

  /* ---- keys and ring */
  const KEY = { brush: 'Tablet_KeyBrush', eraser: 'Tablet_KeyEraser', color: 'Tablet_KeyColor', undo: 'Tablet_KeyUndo', clear: 'Tablet_KeyClear', send: 'Tablet_KeySend', save: 'Tablet_KeySave' }, y0 = {}, icon = {};
  for (const k in KEY) { const o = nodes[KEY[k]]; if (o) { y0[k] = o.position.y; icon[k] = nodes[KEY[k] + '_Icon']; } }
  const tap = k => { const o = nodes[KEY[k]]; sound.key(); if (!o) return; tw.run(60, e => { o.position.y = y0[k] - .0011 * e; }, { done: () => tw.run(170, e => { o.position.y = y0[k] - .0011 * (1 - e); }) }); };
  const c1 = new T.Color(), paint = () => { for (const k in icon) { const m = icon[k]?.material; if (!m) continue; if (k === 'color') { c1.set(TABLET.colors[S.color]); m.color.setRGB(c1.r * 2.4, c1.g * 2.4, c1.b * 2.4); } else { const on = k === S.tool, d = k === 'brush' || k === 'eraser' ? .30 : .85; m.color.setRGB(on ? 5.6 : 1.5 * d, on ? 2.7 : 1.3 * d, on ? .9 : 1.05 * d); } } };

  const inv = new T.Matrix4(), l = new T.Vector3(), ring = nodes.Tablet_Ring; let ringA = 0, detent = 0;
  const api = {
    root, mesh, view, art, texture: tex, state: S, get busy() { return !!cur; }, get empty() { return !ops.some(o => o.p); },
    init() { paint(); },
    focus(on) { uiGoal = on ? 1 : 0; if (!on) { cursor = hot = null; } dirty = true; },
    /** world point → panel pixels */
    uv(p) { l.copy(p).applyMatrix4(inv.copy(mesh.matrixWorld).invert()); return [(l.x / PW + .5) * W, (l.z / PH + .5) * H]; },
    inside: ([x, y]) => x > 0 && y > 0 && x < W && y < H,
    swatch([x, y]) { if (uiA < .5 || Math.abs(y - SY) > 34) return -1; for (let i = 0; i < SW; i++) if (Math.abs(x - swX(i)) < 33) return i; return -1; },
    hover(q) { const was = hot; cursor = q && api.inside(q) ? q : null; hot = q ? api.swatch(q) : null; if (hot === -1) hot = null; if (cursor || was !== hot) dirty = true; },
    draw(q) {                                                                          // q null lifts the pen
      if (!q || !api.inside(q)) { if (cur) { cur = null; changed(); } return false; }
      if (!cur) { cur = { tool: S.tool, color: S.color, size: S.size, p: [q[0], q[1]] }; ops.push(cur); redo = []; if (ops.length > TABLET.maxOps) ops.splice(1, 1); seg(cur, 0); dirty = true; return true; }
      const n = cur.p.length; if (Math.hypot(q[0] - cur.p[n - 2], q[1] - cur.p[n - 1]) < 1.6) return true; cur.p.push(q[0], q[1]); seg(cur, cur.p.length / 2 - 1); dirty = true; return true;
    },
    brush() { tap('brush'); S.tool = 'brush'; paint(); dirty = true; }, eraser() { tap('eraser'); S.tool = S.tool === 'eraser' ? 'brush' : 'eraser'; paint(); dirty = true; },
    color(i) { if (i === undefined) { tap('color'); i = S.color + 1; } else sound.click(); S.color = (i + SW) % SW; S.tool = 'brush'; paint(); dirty = true; },
    undo() { tap('undo'); const last = ops[ops.length - 1]; if (!last || last.keep) return; ops.pop(); replay(); changed(); },
    clear() { tap('clear'); if (ops.length && ops[ops.length - 1].clear) return; ops.push({ clear: true }); replay(); changed(); },
    /** ring: radians */
    turn(a) { ringA += a; if (ring) ring.rotation.y = -ringA; S.size = clamp(S.size * Math.exp(a * .55), ...TABLET.sizes); const d = Math.round(ringA / .22); if (d !== detent) { detent = d; sound.tick(); } dirty = true; }, setSize(s) { S.size = clamp(s, ...TABLET.sizes); dirty = true; },
    press: tap,
    save() { tap('save'); art.toBlob(b => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'crispy-desk-sketch.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png'); },
    reset() { ops.length = 0; if (sketch) ops.push({ img: sketch, keep: true }); S.tool = 'brush'; S.color = 0; S.size = TABLET.size0; replay(); paint(); },
    update(dt) { if (Math.abs(uiA - uiGoal) > .004) { uiA = damp(uiA, uiGoal, 7, dt); dirty = true; } else uiA = uiGoal; if (dirty) { dirty = false; ui(); tex.needsUpdate = true; } },
    dispose() { tex.dispose(); },
  };
  return api;
}
