/* ============================================================
   The Artist's Desk — entry: decides on quality, mounts the scene over the poster, connects it to the page.
   Everything here is optional for the visitor: without WebGL the poster and the regular buttons stay.
   ============================================================ */
import { QUALITY, OUTSIDE } from './config.js';
import { createState } from './state.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

const visit = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { return null; } };
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

function detect() {
  const c = document.createElement('canvas'), gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true }); if (!gl) return null;
  const e = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), max = gl.getParameter(gl.MAX_TEXTURE_SIZE); gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (/swiftshader|llvmpipe|software|basic render/i.test(name) || max < 4096 || navigator.connection?.saveData) return null;
  const crashed = +(store('desk-crash') || 0); if (crashed > 1) return null; if (crashed) return 'low';                 // the driver gave up here before: go easy, then not at all
  const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 4, coarse = matchMedia('(pointer:coarse)').matches;
  if (coarse) return mem <= 3 || cores <= 4 ? 'low' : 'medium';
  // graphics built into the processor: little memory bandwidth, the scene has to be modest from the first frame
  if (/radeon\(tm\) (graphics|vega)|radeon graphics|vega \d|intel.*(hd|uhd)|mali|adreno.* [1-5]\d\d/i.test(name)) return 'low'; if (/iris|intel|radeon.* \d{3}m\b|adreno/i.test(name)) return 'medium'; return mem <= 4 && cores <= 4 ? 'medium' : 'high';
}

export async function mountDesk({ projects, lenis, reduced, onReady }) {
  const hero = $('.hero'), canvas = $('.hero__gl'), ui = $('.desk'), params = new URLSearchParams(location.search);
  if (!hero || !canvas) return null; const level = params.get('q') || detect(); if (!level || !QUALITY[level]) { hero.classList.add('is-static'); return null; }
  const q = { ...QUALITY[level] }, touch = matchMedia('(pointer:coarse)').matches; if (innerWidth < 760) q.mobileAssets = true;
  const outside = [params.get('outside'), visit('desk-outside'), OUTSIDE.start].find(v => v === 'day' || v === 'night');
  const state = createState({ outside, activeProject: 0, monitorPower: true, lampPower: true, lampLevel: 1, materialMode: 'render', cameraMode: 'desk', qualityLevel: level, draggedObject: null, soundEnabled: false });

  const hint = $('.desk__hint'), title = $('.desk__title'), count = $('.desk__count'), link = $('.desk__case'), reset = $('.desk__reset'), live = $('.desk__live');
  let desk = null, hintOn = null, slides = 0, seen = true;
  const stopSlides = () => { clearInterval(slides); slides = 0; };
  const contact = () => { const el = $('#contact'); if (lenis && !lenis.isStopped) lenis.scrollTo(el, { offset: -90, duration: 1.4 }); else el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); };
  const mode = () => state.get('cameraMode');
  const focus = m => {
    if (mode() === m || !desk || desk.setFocus(m) === false) return; const was = mode(), near = m !== 'desk'; stopSlides(); state.set('cameraMode', m); hero.classList.toggle('is-focus', near); if (near) hero.dataset.mode = m;
    if (near) { if (scrollY > 4) lenis ? lenis.scrollTo(0, { duration: .8 }) : scrollTo(0, 0); $('.desk__close').focus({ preventScroll: true }); live.textContent = { monitor: '', tablet: 'Close to the pen display', fountain: 'Close to the fountain', card: 'Holding the business card', window: 'Looking out of the window' }[m]; syncBars(); }
    else if (was !== 'desk' && document.activeElement?.closest?.('.desk')) document.activeElement.blur();
  };
  const goContact = () => { if (mode() !== 'desk') { focus('desk'); setTimeout(contact, reduced ? 0 : 420); } else contact(); };
  const open = p => {
    // the project lives in the regular feed below: go there, then point at the card
    const go = () => {
      const card = $$('#worksGrid a.work').find(a => a.getAttribute('href').endsWith('=' + p.id)); if (!card) { location.href = `project.html?id=${p.id}`; return; }
      const y = -Math.max(90, (innerHeight - card.offsetHeight) / 2), flash = () => { card.classList.add('is-called'); setTimeout(() => card.classList.remove('is-called'), 2200); card.focus({ preventScroll: true }); };
      if (lenis) lenis.scrollTo(card, { offset: y, duration: reduced ? 0 : 1.5, onComplete: flash }); else { card.scrollIntoView({ block: 'center' }); flash(); }
    };
    if (mode() !== 'desk') { focus('desk'); setTimeout(go, reduced ? 0 : 350); } else go();
  };
  const on = {
    waiting(v) { ui.classList.toggle('is-waiting', !!v); },
    open, contact: goContact, focus, browse: stopSlides, miss() { if (mode() !== 'desk') focus('desk'); }, size: () => syncBars(), dragging(v) { state.set('draggedObject', v || null); hero.classList.toggle('is-dragging', v); }, changed(v) { reset.hidden = !v; },
    hint(t, x, y, type, drawing) {
      hero.classList.toggle('is-hot', !!t); hero.classList.toggle('is-drawing', !!drawing); if (t !== hintOn) { hintOn = t; hint.classList.toggle('is-on', !!t && !touch); if (t) hint.textContent = t; document.dispatchEvent(new CustomEvent('desk:hover', { detail: t ? type : null })); }
      if (t && x != null) { const r = hero.getBoundingClientRect(); hint.style.transform = `translate3d(${x - r.left}px,${y - r.top}px,0)`; }
    },
  };

  let lost = false; canvas.addEventListener('webglcontextlost', () => { lost = true; if (!desk && !document.hidden) store('desk-crash', +(store('desk-crash') || 0) + 1); }, { once: true });
  const { createScene } = await import('./scene.js');
  try { desk = await createScene({ canvas, host: $('.hero__bg'), state, projects, quality: q, reduced, touch, on }); } catch (e) { console.warn('[desk] falling back to the still image:', e); hero.classList.add('is-static'); return null; }
  if (lost) { desk.stop(); hero.classList.add('is-static'); return null; }

  /* ---- HTML twin of the 3D controls: same state, works from the keyboard */
  ui.hidden = false; const list = desk.crt.list;
  const range = { size: $('.desk__size'), time: $('.desk__time') }, prog = $('.desk__prog'), parts = $('.desk__parts'), led = $('.desk__led i'), freeze = $('[data-desk="freeze"]');
  const lv = k => Math.log(k / 1.5) / Math.log(40);                                    // brush 1.5…60 px on a logarithmic slider
  function syncBars() {
    const f = desk.fountain, t = desk.tablet; prog.textContent = f.names[f.program]; led.style.background = ['#8fc4ff', '#ffb45e', '#3fe6cf', '#ff7f9c', '#a98bff'][f.led]; freeze.setAttribute('aria-pressed', String(desk.flow.goal < .01)); range.time.value = desk.flow.goal;
    if (t) { range.size.value = lv(t.state.size); $$('[data-tool]', ui).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === t.state.tool))); }
  }
  const calls = {
    close: () => focus('desk'), reset: () => desk.reset(), sound: () => state.set('soundEnabled', !state.get('soundEnabled')), monitor: () => focus('monitor'), fountain: () => focus('fountain'), tablet: () => focus('tablet'), card: () => focus('card'), contact: goContact, window: () => focus('window'),
    weather: () => state.get('outside') === 'day' ? desk.actions.window_gust() : desk.actions.window_storm(),
    freeze: () => desk.actions.fountain_time(desk.flow.goal > .01 ? 0 : 1),
  };
  $$('[data-desk]', ui).forEach(b => b.addEventListener('click', () => { const a = b.dataset.desk; (calls[a] || desk.actions[a])?.(); syncBars(); }));
  range.time.addEventListener('input', () => { desk.actions.fountain_time(+range.time.value); freeze.setAttribute('aria-pressed', String(+range.time.value < .01)); }); range.size.addEventListener('input', () => desk.tablet?.setSize(1.5 * Math.pow(40, +range.size.value)));
  setInterval(() => { if (mode() === 'fountain' && seen && !document.hidden) { const f = desk.fountain; prog.textContent = f.names[f.program]; parts.textContent = `${f.count.toLocaleString('en-US')} particles, ${desk.flow.goal < .02 ? 'frozen' : desk.flow.goal < .9 ? 'slow motion' : 'live'}`; } else if (mode() === 'tablet') syncBars(); }, 250);
  state.on('activeProject', i => { const p = list[i]; title.textContent = p.title; count.textContent = `${String(i + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`; link.href = `project.html?id=${p.id}`; if (!slides) live.textContent = `Project ${i + 1} of ${list.length}: ${p.title}`; }, true);
  const press = (k, f) => state.on(k, v => $$(f(v), ui).forEach(b => b.setAttribute('aria-pressed', b.dataset.value ? b.dataset.value === v : !!v)), true);
  press('lampPower', () => '[data-desk="lamp_toggle"]'); press('monitorPower', () => '[data-desk="monitor_power"]'); press('soundEnabled', () => '[data-desk="sound"]'); press('materialMode', () => '.desk__tools [data-value]'); press('outside', () => '.desk__bar [data-value]');
  const sky = $('.desk__sky'), weather = $$('[data-desk="weather"]', ui); let told = false;
  state.on('outside', v => {
    const day = v === 'day'; hero.dataset.outside = v; sky.setAttribute('aria-label', day ? 'Outside: rainy day. Switch to the night storm' : 'Outside: night storm. Switch to the rainy day'); $('span', sky).textContent = day ? 'Night storm' : 'Rainy day'; weather.forEach(b => { b.textContent = day ? 'Gust of wind' : 'Lightning'; });
    if (told) { visit('desk-outside', v); live.textContent = day ? 'Outside: a rainy day in the mountains' : 'Outside: a thunderstorm at night'; } told = true;
  }, true);
  addEventListener('keydown', e => {
    const m = mode(), A = desk.actions, side = { ArrowLeft: 0, ArrowRight: 1 }[e.key]; if (m === 'desk' || e.ctrlKey && e.key !== 'z' || e.altKey || e.metaKey && e.key !== 'z') return;
    if (e.key === 'Escape') focus('desk'); else if (e.target.matches?.('input')) return;
    else if (side !== undefined && m === 'monitor') side ? A.project_next() : A.project_previous(); else if (side !== undefined && m === 'fountain') side ? A.fountain_next() : A.fountain_previous(); else if (side !== undefined && m === 'card') A.card_flip(); else if (side !== undefined && m === 'window') side ? A.outside_night() : A.outside_day();
    else if (m === 'tablet' && (e.key === 'z')) A.tablet_undo(); else if (m === 'tablet' && e.key === 'e') A.tablet_eraser(); else if (m === 'tablet' && e.key === 'b') A.tablet_brush(); else return;
    e.preventDefault(); syncBars();
  });
  let lastY = scrollY; addEventListener('scroll', () => { const y = scrollY, down = y > lastY; lastY = y; if (down && mode() !== 'desk' && y > innerHeight * .22) focus('desk'); }, { passive: true });      // works with and without the smooth scroll

  /* ---- run only while visible */
  const sync = () => { seen && !document.hidden ? desk.start() : desk.stop(); };
  new IntersectionObserver(es => { seen = es[0].isIntersecting; sync(); }, { rootMargin: '40px' }).observe(hero); document.addEventListener('visibilitychange', sync);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); desk.stop(); if (!document.hidden) store('desk-crash', +(store('desk-crash') || 0) + 1); focus('desk'); ui.hidden = true; hero.classList.remove('is-live'); hero.classList.add('is-static'); });
  if (!reduced && !params.has('shot')) slides = setInterval(() => { if (seen && !document.hidden && state.get('monitorPower') && !state.get('draggedObject')) state.set('activeProject', (state.get('activeProject') + 1) % list.length); }, 6500);
  sync(); requestAnimationFrame(() => requestAnimationFrame(() => { hero.classList.add('is-live'); onReady?.(desk); }));
  if (params.has('desk')) window.__desk = desk; return desk;
}
