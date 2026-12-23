/* Optional sounds, off until the visitor turns them on. Rain and thunder are recordings (audio/*.mp3, fetched only then), keys and water are synthesised.
   If a recording cannot be loaded, a synthesised one takes its place. */
const DIR = new URL('../../audio/', import.meta.url).href, LOOP = [.11, 60.11];                      // rain.mp3 is a 60 s period with spare ends: any window of that length loops without a seam
const LEVEL = { rain: .34, thunder: .5, far: 1.15 };                                                 // rain: heard at about 40 % of the recording's own level
export function createSound(state) {
  let ctx, bed = null, awake = true; const on = () => state.get('soundEnabled'), R = Math.random;
  let out;                                                                                // one bus with a limiter: thunder over rain must never clip
  const get = () => { if (!ctx) { ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createDynamicsCompressor(); out.threshold.value = -14; out.knee.value = 8; out.ratio.value = 12; out.attack.value = .004; out.release.value = .3; const m = ctx.createGain(); m.gain.value = .7; out.connect(m).connect(ctx.destination); } return ctx; };
  const noise = (c, sec, f) => { const n = Math.ceil(c.sampleRate * sec), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = f(i / n, i); return b; };
  function burst({ f = 1800, q = 2, ms = 40, gain = .12, type = 'bandpass', slide = 1 }) {
    if (!on()) return; const c = get(), s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = noise(c, ms / 1000, k => (R() * 2 - 1) * Math.pow(1 - k, 3)); fl.type = type; fl.frequency.setValueAtTime(f, c.currentTime); fl.frequency.exponentialRampToValueAtTime(f * slide, c.currentTime + ms / 1000); fl.Q.value = q; g.gain.value = gain; s.connect(fl).connect(g).connect(out); s.start();
  }
  function tone(f0, f1, ms, gain) { if (!on()) return; const c = get(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + ms / 1000); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + ms / 1000); o.connect(g).connect(out); o.start(); o.stop(t + ms / 1000); }
  const tape = {}, load = n => (tape[n] ||= fetch(DIR + n + '.mp3').then(r => { if (!r.ok) throw r.status; return r.arrayBuffer(); }).then(b => new Promise((ok, no) => get().decodeAudioData(b, ok, no))).catch(() => { tape[n] = null; return null; }));
  /* the room: rain behind glass, thunder, and the fountain on the desk; everything in it fades together */
  function ambience(v) {
    if (!v) { if (bed) { const b = bed; bed = null; b.g.gain.setTargetAtTime(0, ctx.currentTime, .25); setTimeout(() => { b.src.forEach(s => s.stop()); b.g.disconnect(); }, 1500); } return; }
    if (bed) return; const c = get(); c.resume?.(); const g = c.createGain(); g.gain.value = 0; if (awake) g.gain.setTargetAtTime(1, c.currentTime, .6); g.connect(out);
    const loop = (buf, type, f, gain) => { const s = c.createBufferSource(), fl = c.createBiquadFilter(), k = c.createGain(); s.buffer = buf; s.loop = true; fl.type = type; fl.frequency.value = f; k.gain.value = gain; s.connect(fl).connect(k).connect(g); s.start(); return s; };
    const b = bed = { g, src: new Set([loop(noise(c, 3, () => (R() < .0016 ? (R() * 2 - 1) : 0)), 'bandpass', 2600, .3), loop(noise(c, 2.7, () => R() * 2 - 1), 'bandpass', 3400, .006)]) };
    load('thunder'); load('rain').then(buf => {
      if (bed !== b) return; let last = 0; if (!buf) { b.src.add(loop(noise(c, 4, () => (last = last * .86 + (R() * 2 - 1) * .14)), 'lowpass', 900, .34)); return; }
      const s = c.createBufferSource(), k = c.createGain(); s.buffer = buf; s.loop = true; [s.loopStart, s.loopEnd] = LOOP; k.gain.value = 0; k.gain.setTargetAtTime(LEVEL.rain, c.currentTime, .5); s.connect(k).connect(g); s.start(0, LOOP[0] + R() * 30); b.src.add(s);
    });
  }
  /** a near strike cracks; a far one is only its rumble, duller. Pitch and filter vary, so two in a row never sound the same */
  async function roll(delay, power) {
    const b = bed, buf = await load('thunder'); if (!b || bed !== b || !awake) return; const c = ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; fl.type = 'lowpass'; let peak = 1.1 * power, at = 0;
    if (buf) { const far = delay > 1.35; at = far ? 6.7 : 0; s.buffer = buf; s.playbackRate.value = .86 + R() * .2; fl.frequency.value = far ? 520 + R() * 300 : 9000 / (1 + delay * 2.2); peak = (far ? LEVEL.far : LEVEL.thunder) * power; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + (far ? .7 : .02)); }
    else { let l = 0, a = 0; s.buffer = noise(c, 4.2, k => { if (R() < .0004) a = .5 + R() * .7; a *= .99985; l = l * .985 + (R() * 2 - 1) * .015; return l * (3.2 * Math.exp(-k * 9) + a * 2.4) * Math.pow(1 - k, 1.6) * Math.min(1, k * 60); }); fl.frequency.value = 260 + 340 / (1 + delay); g.gain.value = peak; }
    s.connect(fl).connect(g).connect(b.g); s.start(t, at); b.src.add(s); s.onended = () => { b.src.delete(s); g.disconnect(); };
  }
  state.on('soundEnabled', ambience); document.addEventListener('visibilitychange', () => { if (ctx && on()) document.hidden ? ctx.suspend() : ctx.resume(); });
  return {
    key() { burst({ f: 2400, ms: 26, gain: .22 }); setTimeout(() => burst({ f: 1300, ms: 34, gain: .12 }), 62); }, click() { burst({ f: 3200, ms: 18, gain: .16 }); }, tick() { burst({ f: 4200, q: 4, ms: 9, gain: .14 }); }, whoosh() { burst({ f: 500, q: .8, ms: 260, gain: .06, slide: 3 }); },
    knock() { tone(210, 120, 70, .10); burst({ f: 900, q: 1.2, ms: 34, gain: .12 }); setTimeout(() => { tone(200, 115, 70, .08); burst({ f: 850, q: 1.2, ms: 30, gain: .09 }); }, 130); },
    thud() { burst({ f: 240, q: .8, ms: 90, gain: .3, type: 'lowpass' }); }, crt(up) { tone(up ? 90 : 900, up ? 1400 : 60, up ? 420 : 260, .02); burst({ f: 900, ms: 60, gain: .1 }); }, drop() { tone(620 + R() * 300, 1500, 90, .035); },
    /** the flash first, the sound later: `delay` seconds away */
    thunder(delay, power = 1) { if (on()) setTimeout(() => on() && roll(delay, power), delay * 1000); },
    quiet: v => { awake = !v; if (bed) bed.g.gain.setTargetAtTime(v ? 0 : 1, ctx.currentTime, .3); }, dispose() { ambience(false); },
  };
}
