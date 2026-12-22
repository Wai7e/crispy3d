/* Simple table-top physics: every prop is a few circles, every fixed object an oriented box. No engine needed for this. */
import * as T from '../vendor/three.bundle.min.js';
import { DRAG } from './config.js';
import { clamp, damp } from './state.js';

// x, z, radius of the circles that cover a prop, and how tall it is
const SHAPES = { Prop_Mug: [[0, 0, .052]], Prop_Notebook: [[0, -.062, .088], [0, .062, .088]], Contact_Root: [[-.028, 0, .036], [0, 0, .0305], [.028, 0, .036]] }, TALL = { Prop_Mug: .12, Prop_Notebook: .036, Contact_Root: .008 };

export function createPhysics(nodes, colliders) {
  const all = Object.entries(colliders).filter(([n]) => n !== 'Collider_Desk').map(([name, c]) => {
    const f = c.footprint, cx = (f[0][0] + f[2][0]) / 2, cz = (f[0][1] + f[2][1]) / 2, ux = f[1][0] - f[0][0], uz = f[1][1] - f[0][1], vx = f[3][0] - f[0][0], vz = f[3][1] - f[0][1], lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    return { name, h: c.y[1] - .75, cx, cz, u: [ux / lu, uz / lu], v: [vx / lv, vz / lv], hu: lu / 2, hv: lv / 2 };
  });
  // panels, dial and tablet stand elsewhere on a phone: their boxes and cables are kept relative to the object and follow it
  const demo = nodes.Demo_Root ? { x: nodes.Demo_Root.position.x, z: nodes.Demo_Root.position.z, r: .0555, h: .09 } : null;      // it turns, so the circle around its corners
  const yaw = o => new T.Euler().setFromQuaternion(o.quaternion, 'YXZ').y, spin = (x, z, a) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];
  for (const b of all) { const o = nodes[b.name.replace('Collider_', '') + '_Root']; if (!o || !/Panel|Dial|Tablet/.test(b.name)) continue; const a = -yaw(o); b.o = o; b.l = [spin(b.cx - o.position.x, b.cz - o.position.z, a), spin(...b.u, a), spin(...b.v, a)]; }
  const cables = ['Dial_Cable', 'Tablet_Cable'].flatMap(n => { const o = nodes[n], pts = []; if (!o?.geometry) return []; const P = o.geometry.attributes.position, v = new T.Vector3(); o.updateWorldMatrix(true, false); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); if (!pts.some(q => Math.hypot(q[0] - v.x, q[1] - v.z) < .014)) pts.push([v.x, v.z]); } const r = o.parent, a = -yaw(r); return pts.map(q => ({ o: r, l: spin(q[0] - r.position.x, q[1] - r.position.z, a), r: .009 })); });
  let boxes = all, wires = [];
  const props = Object.entries(SHAPES).filter(([n]) => nodes[n]).map(([name, shape]) => ({
    name, shape, o: nodes[name], home: nodes[name].position.clone(), q0: nodes[name].quaternion.clone(), vel: new T.Vector3(), acc: new T.Vector3(), target: new T.Vector3(), held: false, safe: null, stuck: 0, hop: 0, tilt: new T.Vector2(), moved: false,
  }));
  const circles = p => { const a = new T.Euler().setFromQuaternion(p.q0, 'YXZ').y, c = Math.cos(a), s = Math.sin(a); return p.shape.map(([x, z, r]) => [x * c + z * s, -x * s + z * c, r]); };
  /** call after the layout has moved things: this is home now */
  function relayout() {
    props.forEach(p => { p.home.copy(p.o.position); p.q0.copy(p.o.quaternion); p.target.copy(p.home); p.moved = p.homing = p.held = false; p.safe = null; p.c = circles(p); });
    all.forEach(b => { if (!b.o) return; const a = yaw(b.o), c = spin(...b.l[0], a); b.cx = b.o.position.x + c[0]; b.cz = b.o.position.z + c[1]; b.u = spin(...b.l[1], a); b.v = spin(...b.l[2], a); });
    boxes = all.filter(b => !b.o || b.o.visible); wires = cables.filter(w => w.o.visible).map(w => { const c = spin(...w.l, yaw(w.o)); return [w.o.position.x + c[0], w.o.position.z + c[1], w.r]; });
  }
  relayout();

  /** push a prop out of everything taller than `over`; returns how deep it still sits in something */
  function push(p, pos, over, rounds) {
    let left = 0; const B = DRAG.bounds, ex = Math.max(...p.c.map(c => Math.abs(c[0]) + c[2])), ez = Math.max(...p.c.map(c => Math.abs(c[1]) + c[2]));
    for (let it = 0; it < rounds; it++) { left = 0; pos.x = clamp(pos.x, B.x[0] + ex, B.x[1] - ex); pos.z = clamp(pos.z, B.z[0] + ez, B.z[1] - ez);      // inside the loop: the edge of the desk must not push it back into something
      for (const [ox, oz, r] of p.c) {
      const x = pos.x + ox, z = pos.z + oz; let px = 0, pz = 0;
      for (const b of boxes) {
        if (b.h <= over) continue;
        const dx = x + px - b.cx, dz = z + pz - b.cz, lu = dx * b.u[0] + dz * b.u[1], lv = dx * b.v[0] + dz * b.v[1], cu = clamp(lu, -b.hu, b.hu), cv = clamp(lv, -b.hv, b.hv);
        let eu = lu - cu, ev = lv - cv, d = Math.hypot(eu, ev);
        if (d >= r) continue;
        if (d < 1e-6) { const a = b.hu - Math.abs(lu), c = b.hv - Math.abs(lv); if (a < c) { eu = Math.sign(lu) || 1; ev = 0; d = -a; } else { eu = 0; ev = Math.sign(lv) || 1; d = -c; } } else { eu /= d; ev /= d; }
        const m = r - d; left = Math.max(left, m); px += (eu * b.u[0] + ev * b.v[0]) * m; pz += (eu * b.u[1] + ev * b.v[1]) * m;
      }
      const others = props.filter(q => q !== p && q.o.visible && TALL[q.name] > over).flatMap(q => q.c.map(([a, b, rr]) => [q.o.position.x + a, q.o.position.z + b, rr])); if (demo && demo.h > over) others.push([demo.x, demo.z, demo.r]); if (over < .01) others.push(...wires);
      for (const [qx, qz, rr] of others) { const dx = x + px - qx, dz = z + pz - qz, d = Math.hypot(dx, dz) || 1e-4, m = r + rr - d; if (m > 0) { left = Math.max(left, m); px += dx / d * m; pz += dz / d * m; } }
      pos.x += px; pos.z += pz;
    } if (left < 1e-5) break; }
    return left;
  }
  /** a place where the prop fits; where there is none (a gap that is too narrow) it stays at the last good one */
  function resolve(p, pos) {
    if (push(p, pos, 0, 12) < 6e-4) (p.safe ||= new T.Vector3()).copy(pos); else if (p.safe) { pos.x = p.safe.x; pos.z = p.safe.z; } else { pos.x = p.home.x; pos.z = p.home.z; }
    return p.home.y;
  }
  /** the tallest thing on the straight way home: it is lifted over that instead of going through it */
  function hopOver(p) { const a = p.o.position, at = new T.Vector3(); let h = 0; for (let k = 0; k <= 1.001; k += .05) for (const b of [...boxes, ...props.filter(q => q !== p && q.o.visible).map(q => ({ q, h: TALL[q.name] })), demo]) { if (!b || b.h <= h) continue; at.lerpVectors(a, p.home, k); for (const [ox, oz, r] of p.c) { const x = at.x + ox, z = at.z + oz; if (b.u ? Math.abs((x - b.cx) * b.u[0] + (z - b.cz) * b.u[1]) < b.hu + r && Math.abs((x - b.cx) * b.v[0] + (z - b.cz) * b.v[1]) < b.hv + r : Math.hypot(x - (b.q ? b.q.o.position.x : b.x), z - (b.q ? b.q.o.position.z : b.z)) < r + (b.r || .1)) h = b.h; } } return h > DRAG.lift * .6 ? h + .04 : 0; }
  const q = new T.Quaternion(), ax = new T.Vector3(), prev = new T.Vector3(), v0 = new T.Vector3();
  return {
    props, relayout, get: n => props.find(p => p.name === n),
    grab(p) { p.held = true; p.homing = false; p.target.copy(p.o.position); p.moved = true; },
    release(p) { p.held = false; p.stuck = 0; resolve(p, p.target); },
    reset() { props.forEach(p => { p.target.copy(p.home); p.held = false; if (p.o.position.distanceToSquared(p.home) > 1e-8) { p.homing = true; p.moved = true; p.safe = null; p.hop = hopOver(p); } }); },
    /** returns true while anything is still moving */
    update(dt) {
      let live = false;
      for (const p of props) {
        const pos = p.o.position; if (!p.moved) continue;
        prev.copy(pos); v0.copy(p.vel);
        const base = p.homing ? p.home.y : resolve(p, p.target), far = Math.hypot(p.target.x - pos.x, p.target.z - pos.z);
        const hop = p.homing ? p.hop * Math.min(1, far / .10) : 0, lift = Math.max(hop, p.held ? DRAG.lift : Math.min(DRAG.lift, far * .8)), up = hop > .01 ? clamp((pos.y - base) / hop * 1.15 - .15, 0, 1) ** 3 : 1;
        pos.x = damp(pos.x, p.target.x, DRAG.stiffness * up, dt); pos.z = damp(pos.z, p.target.z, DRAG.stiffness * up, dt);
        if (!p.homing) { push(p, pos, Math.max(0, pos.y - base - .004), 3); p.stuck = !p.held && Math.hypot(pos.x - prev.x, pos.z - prev.z) < 1e-4 && far > 4e-4 ? p.stuck + dt : 0; if (p.stuck > .12) { p.target.copy(pos); p.stuck = 0; resolve(p, p.target); } }      // it slides along what is in the way and is put down there
        pos.y = damp(pos.y, base + lift, p.held ? 16 : 22, dt);
        p.vel.copy(pos).sub(prev).divideScalar(Math.max(dt, .004)); p.acc.lerp(v0.negate().add(p.vel).divideScalar(Math.max(dt, .004)), .35);
        p.tilt.x = damp(p.tilt.x, clamp(p.vel.z * .22, -.16, .16) * DRAG.tilt, 10, dt); p.tilt.y = damp(p.tilt.y, clamp(-p.vel.x * .22, -.16, .16) * DRAG.tilt, 10, dt);
        const a = Math.hypot(p.tilt.x, p.tilt.y); q.setFromAxisAngle(ax.set(p.tilt.x, 0, p.tilt.y).normalize(), a); p.o.quaternion.copy(p.q0); if (a > 1e-4) p.o.quaternion.premultiply(q);
        const rest = !p.held && far < 4e-4 && Math.abs(pos.y - base) < 2e-4 && a < 4e-4;
        if (rest) { pos.set(p.target.x, base, p.target.z); p.o.quaternion.copy(p.q0); p.vel.set(0, 0, 0); p.acc.set(0, 0, 0); p.moved = false; if (p.homing) { p.homing = false; pos.copy(p.home); } }
        live = true;
      }
      return live;
    },
    dirty: () => props.some(p => p.o.position.distanceToSquared(p.home) > 1e-5),
  };
}
