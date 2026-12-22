/* Optional UI sounds, synthesised on the fly. Off until the visitor turns them on. */
export function createSound(state) {
  let ctx; const on = () => state.get('soundEnabled');
  const get = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());
  function burst({ f = 1800, q = 2, ms = 40, gain = .12, type = 'bandpass', slide = 1 }) {
    if (!on()) return; const c = get(), n = Math.ceil(c.sampleRate * ms / 1000), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    const s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; fl.type = type; fl.frequency.setValueAtTime(f, c.currentTime); fl.frequency.exponentialRampToValueAtTime(f * slide, c.currentTime + ms / 1000); fl.Q.value = q; g.gain.value = gain; s.connect(fl).connect(g).connect(c.destination); s.start();
  }
  function tone(f0, f1, ms, gain) { if (!on()) return; const c = get(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + ms / 1000); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + ms / 1000); o.connect(g).connect(c.destination); o.start(); o.stop(t + ms / 1000); }
  return {
    key() { burst({ f: 2400, ms: 26, gain: .22 }); setTimeout(() => burst({ f: 1300, ms: 34, gain: .12 }), 62); },
    click() { burst({ f: 3200, ms: 18, gain: .16 }); }, thud() { burst({ f: 240, q: .8, ms: 90, gain: .3, type: 'lowpass' }); },
    crt(up) { tone(up ? 90 : 900, up ? 1400 : 60, up ? 420 : 260, .02); burst({ f: 900, ms: 60, gain: .1 }); }, drop() { tone(620 + Math.random() * 300, 1500, 90, .035); },
  };
}
