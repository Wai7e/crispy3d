/* ============================================================
   The Artist's Desk — entry: decides on quality, mounts the scene over the poster, connects it to the page.
   Everything here is optional for the visitor: without WebGL the poster and the regular buttons stay.
   ============================================================ */
import { QUALITY } from './config.js';
import { createState } from './state.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

function detect() {
  const c = document.createElement('canvas'), gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true }); if (!gl) return null;
  const e = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)), max = gl.getParameter(gl.MAX_TEXTURE_SIZE); gl.getExtension('WEBGL_lose_context')?.loseContext();
  if (/swiftshader|llvmpipe|software|basic render/i.test(name) || max < 4096 || navigator.connection?.saveData) return null;
  const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 4, coarse = matchMedia('(pointer:coarse)').matches;
  if (coarse) return mem <= 3 || cores <= 4 ? 'low' : 'medium';
  if (/(intel).*(hd|uhd)|mali|adreno [1-5]\d\d/i.test(name)) return 'medium'; return mem <= 4 && cores <= 4 ? 'medium' : 'high';
}

export async function mountDesk({ projects, lenis, reduced, onReady }) {
  const hero = $('.hero'), canvas = $('.hero__gl'), ui = $('.desk'), params = new URLSearchParams(location.search);
  if (!hero || !canvas) return null; const level = params.get('q') || detect(); if (!level || !QUALITY[level]) { hero.classList.add('is-static'); return null; }
  const q = { ...QUALITY[level] }, touch = matchMedia('(pointer:coarse)').matches; if (innerWidth < 760) q.mobileAssets = true;
  const state = createState({ activeProject: 0, monitorPower: true, lampPower: true, lampLevel: 1, materialMode: 'render', cameraMode: 'desk', qualityLevel: level, draggedObject: null, soundEnabled: false });

  const hint = $('.desk__hint'), title = $('.desk__title'), count = $('.desk__count'), link = $('.desk__case'), reset = $('.desk__reset'), live = $('.desk__live');
  let desk = null, hintOn = null, slides = 0;
  const stopSlides = () => { clearInterval(slides); slides = 0; };
  const contact = () => { const el = $('#contact'); if (lenis && !lenis.isStopped) lenis.scrollTo(el, { offset: -90, duration: 1.4 }); else el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); };
  const focus = v => { if ((state.get('cameraMode') === 'monitor') === v) return; stopSlides(); state.set('cameraMode', v ? 'monitor' : 'desk'); hero.classList.toggle('is-focus', v); desk.setFocus(v ? 1 : 0); if (v) { if (scrollY > 4) lenis ? lenis.scrollTo(0, { duration: .8 }) : scrollTo(0, 0); $('.desk__close').focus({ preventScroll: true }); } };
  const open = p => {
    // the project lives in the regular feed below: go there, then point at the card
    const go = () => {
      const card = $$('#worksGrid a.work').find(a => a.getAttribute('href').endsWith('=' + p.id)); if (!card) { location.href = `project.html?id=${p.id}`; return; }
      const y = -Math.max(90, (innerHeight - card.offsetHeight) / 2), flash = () => { card.classList.add('is-called'); setTimeout(() => card.classList.remove('is-called'), 2200); card.focus({ preventScroll: true }); };
      if (lenis) lenis.scrollTo(card, { offset: y, duration: reduced ? 0 : 1.5, onComplete: flash }); else { card.scrollIntoView({ block: 'center' }); flash(); }
    };
    if (state.get('cameraMode') === 'monitor') { focus(false); setTimeout(go, reduced ? 0 : 350); } else go();
  };
  const on = {
    open, contact, focus, browse: stopSlides, miss() { if (state.get('cameraMode') === 'monitor') focus(false); }, dragging(v) { state.set('draggedObject', v || null); hero.classList.toggle('is-dragging', v); }, changed(v) { reset.hidden = !v; },
    hint(t, x, y, type) {
      hero.classList.toggle('is-hot', !!t); if (t !== hintOn) { hintOn = t; hint.classList.toggle('is-on', !!t && !touch); if (t) hint.textContent = t; document.dispatchEvent(new CustomEvent('desk:hover', { detail: t ? type : null })); }
      if (t && x != null) { const r = hero.getBoundingClientRect(); hint.style.transform = `translate3d(${x - r.left}px,${y - r.top}px,0)`; }
    },
  };

  const { createScene } = await import('./scene.js');
  try { desk = await createScene({ canvas, host: $('.hero__bg'), state, projects, quality: q, reduced, touch, on }); } catch (e) { console.warn('[desk] falling back to the still image:', e); hero.classList.add('is-static'); return null; }

  /* ---- HTML twin of the 3D controls: same state, works from the keyboard */
  ui.hidden = false; const list = desk.crt.list;
  $$('[data-desk]', ui).forEach(b => b.addEventListener('click', () => { const a = b.dataset.desk; if (a === 'close') { focus(false); return; } if (a === 'reset') { desk.reset(); return; } if (a === 'sound') { state.set('soundEnabled', !state.get('soundEnabled')); return; } if (a === 'focus') { focus(true); return; } desk.actions[a]?.(); }));
  state.on('activeProject', i => { const p = list[i]; title.textContent = p.title; count.textContent = `${String(i + 1).padStart(2, '0')} / ${String(list.length).padStart(2, '0')}`; link.href = `project.html?id=${p.id}`; if (!slides) live.textContent = `Project ${i + 1} of ${list.length}: ${p.title}`; }, true);
  const press = (k, f) => state.on(k, v => $$(f(v), ui).forEach(b => b.setAttribute('aria-pressed', b.dataset.value ? b.dataset.value === v : !!v)), true);
  press('lampPower', () => '[data-desk="lamp_toggle"]'); press('monitorPower', () => '[data-desk="monitor_power"]'); press('soundEnabled', () => '[data-desk="sound"]'); press('materialMode', () => '[data-value]');
  addEventListener('keydown', e => { if (state.get('cameraMode') !== 'monitor') return; if (e.key === 'Escape') focus(false); else if (e.key === 'ArrowLeft') desk.actions.project_previous(); else if (e.key === 'ArrowRight') desk.actions.project_next(); else return; e.preventDefault(); });
  if (lenis) lenis.on('scroll', ({ scroll }) => { if (state.get('cameraMode') === 'monitor' && scroll > innerHeight * .22) focus(false); });

  /* ---- run only while visible */
  let seen = true; const sync = () => { seen && !document.hidden ? desk.start() : desk.stop(); };
  new IntersectionObserver(es => { seen = es[0].isIntersecting; sync(); }, { rootMargin: '40px' }).observe(hero); document.addEventListener('visibilitychange', sync);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); desk.stop(); hero.classList.remove('is-live'); hero.classList.add('is-static'); });
  if (!reduced && !params.has('shot')) slides = setInterval(() => { if (seen && !document.hidden && state.get('monitorPower') && !state.get('draggedObject')) state.set('activeProject', (state.get('activeProject') + 1) % list.length); }, 6500);
  sync(); requestAnimationFrame(() => requestAnimationFrame(() => { hero.classList.add('is-live'); onReady?.(desk); }));
  if (params.has('desk')) window.__desk = desk; return desk;
}
