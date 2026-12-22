/* Camera rig: composition per aspect ratio, inertial parallax, monitor close-up */
import * as T from '../vendor/three.bundle.min.js';
import { CAMERA } from './config.js';
import { clamp, damp, lerp } from './state.js';

export function createRig(anchors, vfov, { reduced }) {
  const cam = new T.PerspectiveCamera(vfov, 1.8, .2, 9), A = anchors;
  const home = { p: new T.Vector3(), t: new T.Vector3(), fov: vfov, shift: [0, 0] }, look = new T.Vector2(), cur = new T.Vector2(), p = new T.Vector3(), t = new T.Vector3(), o = new T.Vector3(), sph = new T.Spherical();
  const f = { p: new T.Vector3(), t: A.Anchor_ScreenCenter.clone() }; let focus = 0, aspect = 1.8, portrait = false;
  const base = Math.tan(vfov * Math.PI / 360) * (1690 / 931);                       // half width of the authored frame at distance 1
  const fovFor = hw => 2 * Math.atan(hw / aspect) * 180 / Math.PI;
  return {
    cam, get portrait() { return portrait; }, get focus() { return focus; }, set focus(v) { focus = v; },
    resize(w, h) {
      aspect = w / h; portrait = aspect < .82; cam.aspect = aspect;
      if (portrait) {
        // the scene sits in the lower part of the screen, the headline keeps the top
        home.p.copy(A.Anchor_MobileCamera); home.t.copy(A.Anchor_MobileTarget); const k = clamp((aspect - .46) / .30, 0, 1); home.fov = fovFor(lerp(.172, .235, k)); home.shift = [0, lerp(.235, .20, k)];
      } else {
        home.p.copy(A.Anchor_DesktopCamera); home.t.set(0, home.p.y - Math.tan(7.4 * Math.PI / 180) * 1.67, 0);
        const k = clamp((1.815 - aspect) / .8, 0, 1);                                  // squarer window: keep the full width, slide right and down so the text stays clear
        home.fov = aspect >= 1.815 ? vfov : fovFor(base * lerp(1, .93, k)); home.shift = [lerp(0, -.045, k), lerp(0, .10, k)];
        if (aspect > 2.1) home.fov = fovFor(base * aspect / 2.0);
      }
      const hw = Math.tan(home.fov * Math.PI / 360) * aspect, need = Math.max(.74, .172 / hw, .165 / Math.tan(home.fov * Math.PI / 360));
      f.p.copy(A.Anchor_MonitorFocus).sub(f.t).setLength(need).add(f.t);
    },
    point(x, y) { look.set(x, y); },
    update(dt) {
      const k = reduced ? 0 : 1 - focus * .72;
      cur.x = damp(cur.x, look.x, CAMERA.ease, dt); cur.y = damp(cur.y, look.y, CAMERA.ease, dt);
      p.lerpVectors(home.p, f.p, focus); t.lerpVectors(home.t, f.t, focus);
      o.copy(p).sub(t); sph.setFromVector3(o); sph.theta -= cur.x * CAMERA.yaw * Math.PI / 180 * k; sph.phi -= -cur.y * CAMERA.pitch * Math.PI / 180 * k; o.setFromSpherical(sph);
      cam.position.copy(t).add(o); cam.fov = home.fov; cam.lookAt(t); cam.updateProjectionMatrix();
      const s = 1 - focus; cam.projectionMatrix.elements[8] += home.shift[0] * 2 * s; cam.projectionMatrix.elements[9] += home.shift[1] * 2 * s; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld();
      return Math.abs(cur.x - look.x) + Math.abs(cur.y - look.y) > .0015;
    },
  };
}
