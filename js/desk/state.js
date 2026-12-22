/* One source of truth for the whole scene; every control (mesh, HTML button, key) goes through it. */
export function createState(init) {
  const s = { ...init }, subs = {};
  return {
    get: k => s[k],
    set(k, v) { const p = s[k]; if (p === v) return; s[k] = v; (subs[k] || []).forEach(f => f(v, p)); (subs['*'] || []).forEach(f => f(k, v)); },
    on(k, f, now) { (subs[k] ||= []).push(f); if (now) f(s[k], undefined); },
    dump: () => ({ ...s }),
  };
}
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const ease = { out: t => 1 - Math.pow(1 - t, 3), io: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 };

/** Tiny tween pool, stepped by the render loop so it pauses together with the scene. */
export function createTweens() {
  const list = new Set();
  return {
    run(ms, fn, { easing = ease.out, delay = 0, done } = {}) { const t = { e: -delay, ms, fn, easing, done }; list.add(t); return () => list.delete(t); },
    step(dt) {
      for (const t of [...list]) {
        t.e += dt * 1000; if (t.e < 0) continue;
        const k = t.ms <= 0 ? 1 : Math.min(1, t.e / t.ms); t.fn(t.easing(k), k);
        if (k >= 1) { list.delete(t); t.done && t.done(); }
      }
    },
    get busy() { return list.size > 0; },
  };
}
