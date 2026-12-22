/* Optional sounds, synthesised on the fly: keys, water, rain, thunder. Off until the visitor turns them on. */
export function createSound(state) {
  let ctx, bed = null; const on = () => state.get('soundEnabled'), R = Math.random;
  let out;                                                                                // one bus with a limiter: thunder over rain must never clip
  const get = () => { if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createDynamicsCompressor(); out.threshold.value = -14; out.knee.value = 8; out.ratio.value = 12; out.attack.value = .004; out.release.value = .3; const m = ctx.createGain(); m.gain.value = .7; out.connect(m).connect(ctx.destination); } return ctx; };
  const noise = (c, sec, f) => { const n = Math.ceil(c.sampleRate * sec), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = f(i / n, i); return b; };
  function burst({ f = 1800, q = 2, ms = 40, gain = .12, type = 'bandpass', slide = 1 }) {
    if (!on()) return; const c = get(), s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = noise(c, ms / 1000, k => (R() * 2 - 1) * Math.pow(1 - k, 3)); fl.type = type; fl.frequency.setValueAtTime(f, c.currentTime); fl.frequency.exponentialRampToValueAtTime(f * slide, c.currentTime + ms / 1000); fl.Q.value = q; g.gain.value = gain; s.connect(fl).connect(g).connect(out); s.start();
  }
  function tone(f0, f1, ms, gain) { if (!on()) return; const c = get(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + ms / 1000); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + ms / 1000); o.connect(g).connect(out); o.start(); o.stop(t + ms / 1000); }
  /* rain behind glass and the fountain on the desk: two filtered noise loops */
  function ambience(v) {
    if (!v) { if (bed) { const b = bed; bed = null; b.g.gain.setTargetAtTime(0, ctx.currentTime, .25); setTimeout(() => b.src.forEach(s => s.stop()), 1200); } return; }
    if (bed) return; const c = get(); c.resume?.(); const g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1, c.currentTime, .8); g.connect(out); let last = 0;
    const loop = (buf, type, f, gain) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), k = c.createGain(); s.buffer = buf; s.loop = true; fl.type = type; fl.frequency.value = f; k.gain.value = gain; s.connect(fl).connect(k).connect(g); s.start(); return s; };
    bed = { g, src: [loop(noise(c, 4, () => (last = last * .86 + (R() * 2 - 1) * .14)), 'lowpass', 900, .34), loop(noise(c, 3, () => (R() < .0016 ? (R() * 2 - 1) : 0)), 'bandpass', 2600, .5), loop(noise(c, 2.7, () => R() * 2 - 1), 'bandpass', 3400, .010)] };
  }
  state.on('soundEnabled', ambience); document.addEventListener('visibilitychange', () => { if (ctx && on()) document.hidden ? ctx.suspend() : ctx.resume(); });
  return {
    key() { burst({ f: 2400, ms: 26, gain: .22 }); setTimeout(() => burst({ f: 1300, ms: 34, gain: .12 }), 62); }, click() { burst({ f: 3200, ms: 18, gain: .16 }); }, tick() { burst({ f: 4200, q: 4, ms: 9, gain: .14 }); }, whoosh() { burst({ f: 500, q: .8, ms: 260, gain: .06, slide: 3 }); },
    thud() { burst({ f: 240, q: .8, ms: 90, gain: .3, type: 'lowpass' }); }, crt(up) { tone(up ? 90 : 900, up ? 1400 : 60, up ? 420 : 260, .02); burst({ f: 900, ms: 60, gain: .1 }); }, drop() { tone(620 + R() * 300, 1500, 90, .035); },
    /** the flash first, the sound later: `delay` seconds away */
    thunder(delay, power = 1) {
      if (!on()) return; setTimeout(() => { if (!on()) return; const c = get(), s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); let l = 0, a = 0; s.buffer = noise(c, 4.2, k => { if (R() < .0004) a = .5 + R() * .7; a *= .99985; l = l * .985 + (R() * 2 - 1) * .015; return l * (3.2 * Math.exp(-k * 9) + a * 2.4) * Math.pow(1 - k, 1.6) * Math.min(1, k * 60); }); fl.type = 'lowpass'; fl.frequency.value = 260 + 340 / (1 + delay); g.gain.value = 1.1 * power; s.connect(fl).connect(g).connect(out); s.start(); }, delay * 1000);
    },
    quiet: v => { if (bed) bed.g.gain.setTargetAtTime(v ? 0 : 1, ctx.currentTime, .3); }, dispose() { ambience(false); },
  };
}
