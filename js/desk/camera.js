/* Camera rig: composition per aspect ratio, inertial parallax, and close-ups (monitor, tablet, fountain, card, window).
   Every mode is a pose recomputed each frame; changing mode blends from wherever the camera is now. */
import * as T from '../vendor/three.bundle.min.js';
import { CAMERA } from './config.js';
import { clamp, damp, lerp } from './state.js';

const RAD = Math.PI / 180;

export function createRig(anchors, vfov, { reduced }) {
  const cam = new T.PerspectiveCamera(vfov, 1.8, .10, 9), A = anchors, V = () => new T.Vector3();
  const home = { p: V(), t: V(), fov: vfov, shift: [0, 0] }, look = new T.Vector2(), cur = new T.Vector2(), p = V(), t = V(), o = V(), sph = new T.Spherical();
  let k = 1, mode = 'desk', aspect = 1.8, portrait = false, hw = .4, hh = .22;
  const from = { p: V(), t: V(), s: [0, 0], f: vfov }, to = { p: V(), t: V(), s: [0, 0], f: vfov };
  const orbit = { yaw: 0, pitch: 0, gy: 0, gp: 0 };
  const base = Math.tan(vfov * Math.PI / 360) * (1690 / 931);                       // half width of the authored frame at distance 1
  const fovFor = w => 2 * Math.atan(w / aspect) * 180 / Math.PI;
  const along = (dir, dist, target) => { to.t.copy(target); to.p.copy(dir).setLength(dist).add(target); };
  const pose = {
    desk() { to.p.copy(home.p); to.t.copy(home.t); to.s = home.shift; },
    monitor() { along(o.copy(A.Anchor_MonitorFocus).sub(A.Anchor_ScreenCenter), Math.max(.74, .172 / hw, .165 / hh), A.Anchor_ScreenCenter); to.s = portrait ? [0, 0] : [0, .012]; },
    tablet() { along(o.copy(A.Anchor_TabletFocus).sub(A.Anchor_TabletCenter), Math.max(.40, .216 / hw, .158 / hh), A.Anchor_TabletCenter); to.s = [0, .045]; },
    fountain() { sph.set(Math.max(.40, .155 / hw, .165 / hh), Math.PI / 2 - (CAMERA.fountain.pitch + orbit.pitch) * RAD, (CAMERA.fountain.yaw + orbit.yaw) * RAD); along(o.setFromSpherical(sph), sph.radius, A.Anchor_FountainCenter); to.s = [0, .055]; },
    card() { along(o.copy(home.p).sub(A.Anchor_CardHover), Math.max(.20, .058 / hw, .052 / hh), A.Anchor_CardHover); to.s = [0, .045]; },
    // standing at the pane. On a phone a step further back with a wider lens, so a whole casement fits
    window() { to.p.copy(A.Anchor_WindowFocus); to.t.copy(A.Anchor_WindowCenter); to.s = [0, 0]; to.f = CAMERA.window.fov; if (portrait) { to.p.z += CAMERA.window.back; to.p.x = to.t.x = CAMERA.window.x; to.p.y += CAMERA.window.up; to.t.y += CAMERA.window.up; to.f = CAMERA.window.fovPhone; } },
  };
  const par = { desk: 1, monitor: .28, tablet: .10, fountain: .35, card: .12, window: 1.5 }; let pk = 1, pk0 = 1;
  return {
    cam, orbit, get portrait() { return portrait; }, get mode() { return mode; }, get k() { return k; }, set k(v) { k = v; }, get halfWidth() { return hw; },
    /** start a move to another pose; the caller animates k from 0 to 1 */
    go(m) { from.p.copy(p); from.t.copy(t); from.s = to.now ? [...to.now] : [0, 0]; from.f = cam.fov; pk0 = pk; mode = m; k = 0; if (m === 'fountain') orbit.yaw = orbit.pitch = orbit.gy = orbit.gp = 0; },
    turn(dx, dy) { orbit.gy = clamp(orbit.gy - dx, CAMERA.fountain.minYaw, CAMERA.fountain.maxYaw); orbit.gp = clamp(orbit.gp + dy, 4 - CAMERA.fountain.pitch, CAMERA.fountain.maxPitch - CAMERA.fountain.pitch); },
    resize(w, h) {
      aspect = w / h; portrait = aspect < .82; cam.aspect = aspect;
      if (portrait) {
        // the scene sits in the lower part of the screen, the headline keeps the top
        home.p.copy(A.Anchor_MobileCamera); home.t.copy(A.Anchor_MobileTarget); const q = clamp((aspect - .46) / .30, 0, 1); home.fov = fovFor(lerp(.172, .235, q)); home.shift = [0, q < .4 ? lerp(.190, .212, q / .4) : lerp(.212, .19, (q - .4) / .6)];
      } else {
        home.p.copy(A.Anchor_DesktopCamera); home.t.set(0, home.p.y - Math.tan(7.4 * RAD) * 1.67, 0);
        const q = clamp((1.815 - aspect) / .8, 0, 1);                                  // squarer window: keep the full width, slide right and down so the text stays clear
        home.fov = aspect >= 1.815 ? vfov : fovFor(base * lerp(1, .93, q)); home.shift = [lerp(0, -.045, q), lerp(0, .10, q)];
        if (aspect > 2.1) home.fov = fovFor(base * aspect / 2.0);
      }
      hh = Math.tan(home.fov * Math.PI / 360); hw = hh * aspect;
    },
    point(x, y) { look.set(x, y); },
    update(dt) {
      cur.x = damp(cur.x, look.x, CAMERA.ease, dt); cur.y = damp(cur.y, look.y, CAMERA.ease, dt); orbit.yaw = damp(orbit.yaw, orbit.gy, 9, dt); orbit.pitch = damp(orbit.pitch, orbit.gp, 9, dt);
      to.f = home.fov; pose[mode](); p.lerpVectors(from.p, to.p, k); t.lerpVectors(from.t, to.t, k); if (k >= 1) { p.copy(to.p); t.copy(to.t); }
      const s = to.now = [lerp(from.s[0], to.s[0], k), lerp(from.s[1], to.s[1], k)]; pk = lerp(pk0, par[mode], k); const a = reduced ? 0 : pk;
      o.copy(p).sub(t); sph.setFromVector3(o); sph.theta -= cur.x * CAMERA.yaw * RAD * a; sph.phi -= -cur.y * CAMERA.pitch * RAD * a; o.setFromSpherical(sph);
      cam.position.copy(t).add(o); cam.fov = lerp(from.f, to.f, Math.min(1, k)); cam.lookAt(t); cam.updateProjectionMatrix();
      cam.projectionMatrix.elements[8] += s[0] * 2; cam.projectionMatrix.elements[9] += s[1] * 2; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld();
      return Math.abs(cur.x - look.x) + Math.abs(cur.y - look.y) > .0015 || Math.abs(orbit.yaw - orbit.gy) + Math.abs(orbit.pitch - orbit.gp) > .01;
    },
  };
}
