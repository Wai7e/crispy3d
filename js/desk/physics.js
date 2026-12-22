/* Simple table-top physics: every prop is a few circles, every fixed object an oriented box. No engine needed for this. */
import * as T from '../vendor/three.bundle.min.js';
import { DRAG } from './config.js';
import { clamp, damp } from './state.js';

const SHAPES = { Prop_Mug: [[0, 0, .052]], Prop_Notebook: [[0, -.062, .088], [0, .062, .088]], Fluid_Root: [[0, 0, .060]], Contact_Root: [[-.022, 0, .030], [.022, 0, .030]] };
const TABLE = .75, PLINTH = .782;

export function createPhysics(nodes, colliders) {
  const boxes = Object.entries(colliders).filter(([n]) => n !== 'Collider_Desk').map(([name, c]) => {
    const f = c.footprint, cx = (f[0][0] + f[2][0]) / 2, cz = (f[0][1] + f[2][1]) / 2, ux = f[1][0] - f[0][0], uz = f[1][1] - f[0][1], vx = f[3][0] - f[0][0], vz = f[3][1] - f[0][1], lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    return { name, cx, cz, u: [ux / lu, uz / lu], v: [vx / lv, vz / lv], hu: lu / 2, hv: lv / 2 };
  });
  const plinth = boxes.find(b => b.name === 'Collider_Plinth'), demo = nodes.Demo_Root ? { x: nodes.Demo_Root.position.x, z: nodes.Demo_Root.position.z, r: .046 } : null;
  const props = Object.entries(SHAPES).filter(([n]) => nodes[n]).map(([name, shape]) => ({
    name, shape, o: nodes[name], home: nodes[name].position.clone(), q0: nodes[name].quaternion.clone(), vel: new T.Vector3(), acc: new T.Vector3(), target: new T.Vector3(), held: false, settle: 0, tilt: new T.Vector2(), moved: false,
  }));
  const inside = (b, x, z, m) => { const dx = x - b.cx, dz = z - b.cz; return Math.abs(dx * b.u[0] + dz * b.u[1]) < b.hu - m && Math.abs(dx * b.v[0] + dz * b.v[1]) < b.hv - m; };
  const circles = p => { const a = new T.Euler().setFromQuaternion(p.q0, 'YXZ').y, c = Math.cos(a), s = Math.sin(a); return p.shape.map(([x, z, r]) => [x * c + z * s, -x * s + z * c, r]); };
  props.forEach(p => { p.c = circles(p); });

  function resolve(p, pos) {
    const onPlinth = p.name === 'Fluid_Root' && inside(plinth, pos.x, pos.z, .018);
    for (let it = 0; it < 4; it++) for (const [ox, oz, r] of p.c) {
      const x = pos.x + ox, z = pos.z + oz; let px = 0, pz = 0;
      for (const b of boxes) {
        if (onPlinth && b === plinth) continue;
        const dx = x + px - b.cx, dz = z + pz - b.cz, lu = dx * b.u[0] + dz * b.u[1], lv = dx * b.v[0] + dz * b.v[1], cu = clamp(lu, -b.hu, b.hu), cv = clamp(lv, -b.hv, b.hv);
        let eu = lu - cu, ev = lv - cv, d = Math.hypot(eu, ev);
        if (d >= r) continue;
        if (d < 1e-6) { const a = b.hu - Math.abs(lu), c = b.hv - Math.abs(lv); if (a < c) { eu = Math.sign(lu) || 1; ev = 0; d = -a; } else { eu = 0; ev = Math.sign(lv) || 1; d = -c; } } else { eu /= d; ev /= d; }
        const m = r - d; px += (eu * b.u[0] + ev * b.v[0]) * m; pz += (eu * b.u[1] + ev * b.v[1]) * m;
      }
      const others = props.filter(q => q !== p && q.o.visible).flatMap(q => q.c.map(([a, b, rr]) => [q.o.position.x + a, q.o.position.z + b, rr])); if (demo) others.push([demo.x, demo.z, onPlinth ? demo.r + .001 : demo.r]);
      for (const [qx, qz, rr] of others) { const dx = x + px - qx, dz = z + pz - qz, d = Math.hypot(dx, dz) || 1e-4, m = r + rr - d; if (m > 0) { px += dx / d * m; pz += dz / d * m; } }
      pos.x += px; pos.z += pz;
    }
    const e = Math.max(...p.c.map(c => Math.hypot(c[0], c[1]) + c[2])) * .7, B = DRAG.bounds;
    pos.x = clamp(pos.x, B.x[0] + e, B.x[1] - e); pos.z = clamp(pos.z, B.z[0] + e, B.z[1] - e);
    return onPlinth ? PLINTH : TABLE;
  }
  const q = new T.Quaternion(), ax = new T.Vector3(), prev = new T.Vector3(), v0 = new T.Vector3();
  return {
    props, get: n => props.find(p => p.name === n),
    grab(p) { p.held = true; p.homing = false; p.target.copy(p.o.position); p.moved = true; },
    release(p) { p.held = false; resolve(p, p.target); },
    reset() { props.forEach(p => { p.target.copy(p.home); p.held = false; if (p.o.position.distanceToSquared(p.home) > 1e-8) { p.homing = true; p.moved = true; } }); },
    /** returns true while anything is still moving */
    update(dt) {
      let live = false;
      for (const p of props) {
        const pos = p.o.position; if (!p.moved) continue;
        prev.copy(pos); v0.copy(p.vel);
        const base = p.homing ? (p.name === 'Fluid_Root' ? PLINTH : TABLE) : resolve(p, p.target), far = Math.hypot(p.target.x - pos.x, p.target.z - pos.z);
        const lift = p.held ? DRAG.lift : Math.min(DRAG.lift, far * .8);
        pos.x = damp(pos.x, p.target.x, DRAG.stiffness, dt); pos.z = damp(pos.z, p.target.z, DRAG.stiffness, dt); pos.y = damp(pos.y, base + lift, p.held ? 16 : 22, dt);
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
