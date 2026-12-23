/* ============================================================
   HeroScene — loads the workstation, wires every object to the shared state, runs the frame loop
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { ASSETS, VER, LIGHT, PORTRAIT, CAMERA, FOUNTAIN, STORM, OUTSIDE, HINTS } from './config.js';
import { createTweens, clamp, damp, lerp, ease } from './state.js';
import { createLighting } from './lighting.js';
import { litMaterial, wireMaterial, createDeskBuffer } from './materials.js';
import { createCRT, crtGlass } from './crt.js';
import { createStorm } from './storm.js';
import { createFountain } from './fountain.js';
import { createCard } from './card.js';
import { createTablet } from './tablet.js';
import { createPipeline } from './pipeline.js';
import { createDetail } from './detail.js';
import { createSmoother } from './lightmaps.js';
import { createRig } from './camera.js';
import { createPhysics } from './physics.js';
import { createSound } from './sound.js';

const TILES = { Panel_Root: [.215, .150], PanelMode_Root: [.170, .110], Dial_Root: [.140, .140], Tablet_Root: [.250, .185], Prop_Mug: [.120, .120], Prop_Notebook: [.195, .155], Contact_Root: [.076, .056] };
const MODES = ['render', 'clay', 'wire'], MODE_V = { render: [0, 0], clay: [1, 0], wire: [0, 1] }, MODE_KEY = { render: 'Panel_ModeRender', clay: 'Panel_ModeClay', wire: 'Panel_ModeWire' };

const tex = (name, { srgb, mip, flip = false } = {}) => new T.TextureLoader().loadAsync(ASSETS + 'textures/' + name + VER).then(t => { t.flipY = flip; t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.generateMipmaps = !!mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; return t; });

export async function createScene({ canvas, host, state, projects, quality: q, reduced, touch, on }) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
  renderer.info.autoReset = false; renderer.toneMapping = T.NoToneMapping; renderer.outputColorSpace = T.SRGBColorSpace;
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) throw new Error('no float render targets');
  const sfx = q.mobileAssets ? '_m' : '';
  const loader = new T.GLTFLoader(); loader.setMeshoptDecoder(T.MeshoptDecoder);
  // pictures of the outdoors: only the set that is needed first, the other one follows when it is asked for
  const SETS = { day: [`day_back${sfx}.webp`, `day_mist${sfx}.webp`, `day_near${sfx}.webp`, `day_sky${sfx}.webp`], night: [`out_night${sfx}.webp`, `out_fore${sfx}.webp`, `out_flash${sfx}.jpg`, `out_sky${sfx}.jpg`] }, sets = {};
  const loadSet = k => (sets[k] ||= Promise.all(SETS[k].map(n => tex(n, { flip: true, mip: true }))).catch(e => { sets[k] = null; throw e; }));
  const [gltf, man, ...pics] = await Promise.all([
    loader.loadAsync(ASSETS + (q.mobileAssets ? 'crispy_workstation_mobile.glb' : 'crispy_workstation_desktop.glb') + VER), fetch(ASSETS + 'crispy_workstation_manifest.json' + VER).then(r => r.json()),
    tex(`lmS${sfx}.jpg`, { mip: true }), tex(`lmK${sfx}.jpg`, { mip: true }), tex(`lmS_w${sfx}.jpg`, { mip: true }), tex(`lmK_w${sfx}.jpg`, { mip: true }), tex(`lmS_d${sfx}.jpg`, { mip: true }), tex(`lmK_d${sfx}.jpg`, { mip: true }), tex('room.jpg', { flip: true }), loadSet(state.get('outside')), tex('decals.jpg', { flip: true }), new T.ImageLoader().loadAsync(ASSETS + 'textures/tablet_sketch.webp' + VER).catch(() => null),
  ]);

  const iron = createSmoother(renderer), [lmS, lmK, lmSw, lmKw, lmSd, lmKd] = pics.splice(0, 6).map(iron), [room, view0, dec, sketch] = pics;

  let need = 3;                                                                     // frames still to draw when idle in reduced-motion mode
  const scene = new T.Scene(); scene.background = new T.Color(.0032, .0031, .0033); scene.add(gltf.scene); gltf.scene.updateMatrixWorld(true);
  const nodes = {}; gltf.scene.traverse(o => { nodes[o.name] = o; });
  const missing = man.required.filter(n => !nodes[n]); if (missing.length) console.warn('[desk] missing objects, their features are disabled:', missing.join(', '));
  const anchors = {}; for (const n in nodes) if (n.startsWith('Anchor_')) anchors[n] = nodes[n].getWorldPosition(new T.Vector3());

  const light = createLighting(renderer, man, q, room), U = light.U, tw = createTweens(), sound = createSound(state);
  U.uGlow.value = man.lightmaps.decal_glow_level ?? 1;
  const desk = createDeskBuffer(renderer, dec, man.lightmaps.scales.decal_glow, TILES);
  const pipe = createPipeline(renderer, q), crt = createCRT(renderer, projects, U, { reduced }), storm = createStorm(renderer, light, q, { reduced }), fountain = createFountain(renderer, light, pipe, nodes, q, { reduced });
  storm.setPictures(state.get('outside'), view0); U.uLMKw.value = lmKw; U.uLMKd.value = lmKd; U.uLMKdS.value = man.lightmaps.scales.day.lmK; storm.onThunder = (d, p) => sound.thunder(d, p); scene.add(storm.mesh, fountain.water, fountain.dots);
  const rig = createRig(anchors, man.camera.desktop.vfov_deg, { reduced });

  /* ---------- materials ---------- */
  const lit = {}, hoverOf = new Map(), statics = new Set(), dynamic = new Set(), movable = new Set(), glow = {};
  const own = (key, kind, src, o) => { lit[key] ||= litMaterial(kind, src, light, { taps: q.taps, ...o }); if (!hoverOf.has(lit[key]) && (kind === 'static' || kind === 'dynamic')) hoverOf.set(lit[key], litMaterial(kind, src, light, { taps: q.taps, ...o })); return lit[key]; };
  const basic = c => new T.MeshBasicMaterial({ color: new T.Color(...c), toneMapped: false, side: T.DoubleSide });
  const movableRoots = Object.keys(TILES).concat('Prop_Pencil');
  for (const n of movableRoots) nodes[n]?.traverse(o => o.isMesh && movable.add(o));
  const S = man.lightmaps.scales, detail = q.grain ? createDetail(renderer).texture : null;
  // what each thing is made of: [slope, tile, roughness, tone] of its grain, see detail.js
  const G = { plastic: [.115, .046, .16, .07], paint: [.075, .030, .12, .05], blasted: [.070, .019, .10, .04], cloth: [.150, .034, .10, .16], stone: [.110, .038, .16, .06] };
  const STUFF = { CRT_Body: { grain: G.plastic }, CRT_PowerButton: { grain: G.paint }, Books_Stack: { grain: G.cloth, bump: .0005 }, Stone_Plinth: { grain: G.stone, bump: .0011 }, Fountain_Bowl: { grain: G.stone, bump: .0011 }, Window_Frame: { grain: G.paint }, Lamp_Arm: { grain: G.blasted }, Lamp_Shade: { grain: G.blasted, enamel: LIGHT.enamel }, Lamp_Switch: { grain: G.blasted }, Fountain_Nozzle: {}, Dial_Knob: { dial: true }, Demo_Mesh: {}, Prop_Notebook_Body: { grain: G.cloth }, Panel_Prev: { grain: G.paint }, Panel_Open: { grain: G.paint }, Panel_Next: { grain: G.paint } };

  const tablet = createTablet(nodes, tw, sound, sketch, { scale: q.mobileAssets ? .73 : 1, onChange: v => { crt.refresh(); if (v) on.changed(true); } }), card = createCard(renderer, light, nodes, tw, sound, { reduced, touch, lite: q.lite });

  gltf.scene.traverse(o => {
    if (!o.isMesh && !o.isLineSegments && !o.isLine) return;
    const src = o.material, n = src.name; for (const k of ['map', 'roughnessMap', 'normalMap']) if (src[k]) src[k].anisotropy = n === 'MAT_Desk' ? 8 : 4;
    if (n === 'MAT_Static' || n === 'MAT_Dynamic') {
      const st = n === 'MAT_Static', k = STUFF[o.name] || (st ? {} : { grain: G.blasted }), key = (st ? 'S' : 'D') + (STUFF[o.name] ? o.name : '');
      o.material = own(key, st ? 'static' : 'dynamic', src, { ...(st && { lm: lmS, lmW: lmSw, lmD: lmSd, lmScale: S.lmS, dayScale: S.day.lmS }), detail, ...k }); (st ? statics : dynamic).add(o);
    }
    else if (n === 'MAT_Desk') o.material = own('K', 'desk', src, { lm: lmK, lmW: lmKw, lmD: lmKd, lmScale: S.lmK, dayScale: S.day.lmK, desk });
    else if (n === 'MAT_Wall') o.material = own('W', 'wall', src, { lm: lmK, lmW: lmKw, lmD: lmKd, lmScale: S.lmK, dayScale: S.day.lmK });
    else if (n === 'MAT_Window') o.material = storm.material;
    else if (n === 'MAT_Fountain_LED') { o.material = basic([1, 1, 1]); glow.water = o.material; }
    else if (n === 'MAT_Card') { o.material = card.material(o); dynamic.add(o); }
    else if (/^MAT_(Brass|Steel|Graphite|Ink2?|Tablet_Glass)$/.test(n)) { o.material = own(n, 'dynamic', src); if (n === 'MAT_Tablet_Glass') o.material.envMapIntensity = .55; dynamic.add(o); }
    else if (n === 'MAT_Screen') o.material = crt.material;
    else if (n === 'MAT_Mask') o.material = basic([.0035, .0035, .0038]);
    else if (n === 'MAT_CRT_Glass') { o.material = crtGlass(light); o.renderOrder = 5; }
    else if (n === 'MAT_Tablet_Screen') o.material = own('T', 'dynamic', { ...src, name: n, color: src.color, roughness: .30, metalness: 0, emissiveMap: tablet.texture, emissive: [.95, .92, .87] }), o.material.envMapIntensity = .30;
    else if (n === 'MAT_Glow') { o.material = basic(LIGHT.glow); glow[o.name] = o.material; }
    else if (n === 'MAT_Icon') { o.material = basic(LIGHT.icon); glow[o.name] = o.material; }
    else if (n === 'MAT_Label') { o.material = basic([.1, .1, .1]); glow[o.name] = o.material; }
    else if (n === 'MAT_Bulb') { o.material = basic(LIGHT.bulb); glow.bulb = o.material; }
    else if (n === 'MAT_Wire') { o.material = wireMaterial(light); o.visible = false; }
  });
  tablet?.init();
  statics.forEach(o => { if (/^Lamp_(Shade|Switch|Emitter)/.test(o.name)) statics.delete(o); });
  const statics0 = new Set([...statics, ...dynamic]), wire = nodes.Demo_Wire, demo = nodes.Demo_Root, waveO = (demo || gltf.scene).getWorldPosition(new T.Vector3());
  U.uWave.value.set(waveO.x, waveO.y, waveO.z, 0);

  /* ---------- screen as a light ---------- */
  if (nodes.CRT_Screen) { const m = nodes.CRT_Screen.matrixWorld, x = new T.Vector3(), y = new T.Vector3(), z = new T.Vector3(); m.extractBasis(x, y, z); light.setScreenFrame(anchors.Anchor_ScreenCenter, z.normalize(), x.normalize(), y.normalize()); }
  let scrPower = 0;

  /* ---------- state → scene ---------- */
  const lamp = { v: 0 }; let first = true;
  const aim = () => (state.get('lampPower') ? state.get('lampLevel') : 0);
  /* day or night: the same light maps, other strength and tint; the two pictures cross-fade */
  let lampK = 1, turn = 0;
  function daylight(d) {
    const a = LIGHT.night, b = LIGHT.day, m = k => lerp(a[k], b[k], d); U.uDay.value = d; U.uAmb.value.set(...a.amb.map((v, i) => lerp(v, b.amb[i], d))); U.uMir.value = m('mirror'); U.uGl.value = m('glint'); lampK = m('lamp'); invalidate();
  }
  state.on('outside', async v => {
    const id = ++turn, goal = v === 'day' ? 1 : 0; if (first) { daylight(goal); return; }
    on.waiting?.(true); try { const t = await loadSet(v); if (disposed) return; if (!storm.have[v]) { storm.setPictures(v, t); t.forEach(x => renderer.initTexture(x)); if (sharp === 2) sharpenView(); } } catch (e) { console.warn('[desk] view outside:', e.message); if (id === turn) { on.waiting?.(false); state.set('outside', v === 'day' ? 'night' : 'day'); } return; }
    if (id !== turn) return; on.waiting?.(false); const d0 = U.uDay.value; if (goal) storm.calm(); tw.run(reduced ? 0 : OUTSIDE.fadeMs, e => { if (id === turn) daylight(lerp(d0, goal, e)); }, { easing: ease.io });
  }, true);
  state.on('monitorPower', v => { crt.power(v, tw, first); sound.crt(v); invalidate(); }, true);
  state.on('activeProject', i => { crt.show(i, tw, first); invalidate(); }, true);
  /* wireframe of everything on the desk: a separate file, fetched the first time somebody reaches for the WIRE key */
  const lines = wire ? [wire] : []; let wires = null;
  const loadWires = () => (wires ||= loader.loadAsync(ASSETS + 'crispy_workstation_wire.glb' + VER).then(g => {
    const list = []; g.scene.traverse(o => o.isLineSegments && list.push(o));
    for (const o of list) { const host_ = nodes[o.userData.wire_of]; if (!host_) continue; o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); o.material = wireMaterial(light); o.visible = lines[0]?.visible || false; o.renderOrder = 3; host_.add(o); lines.push(o); }
    invalidate();
  }).catch(e => console.warn('[desk] wireframe:', e.message)));
  const showLines = v => { lines.forEach(l => { l.visible = v; }); fountain.dots.visible = v; };
  state.on('materialMode', (v, p) => {
    if (v === 'wire') { loadWires(); showLines(true); }
    U.uModeFrom.value.set(...MODE_V[p || 'render']); U.uModeTo.value.set(...MODE_V[v]);
    const jump = first || reduced; tw.run(jump ? 0 : 1500, e => { U.uWave.value.w = e * 3.2; }, { easing: t => t * t * (1.6 - .6 * t), done: () => { if (state.get('materialMode') !== 'wire') showLines(false); } });
    if (demo && !jump) { const a = demo.rotation.y; spin.v += 5.2; demo.rotation.y = a; }
    for (const m of MODES) { const k = MODE_KEY[m], a = m === v, c = a ? LIGHT.led : LIGHT.ledOff; glow[k + '_LED']?.color.setRGB(...c); glow[k + '_Label']?.color.setRGB(...(a ? LIGHT.icon : LIGHT.labelOff)); }
    invalidate();
  }, true);
  const spin = { v: 0, held: false }; if (demo) demo.rotation.reorder('YXZ');

  /* ---------- controls ---------- */
  const rest = {}; for (const n of ['Panel_Prev', 'Panel_Open', 'Panel_Next', 'Panel_ModeRender', 'Panel_ModeClay', 'Panel_ModeWire', 'CRT_PowerButton', 'Lamp_Switch']) if (nodes[n]) rest[n] = { p: nodes[n].position.clone(), q: nodes[n].quaternion.clone(), up: new T.Vector3(0, 1, 0).applyQuaternion(nodes[n].quaternion) };
  function press(n, depth = .0038) {
    const o = nodes[n], r = rest[n]; if (!o) return;
    tw.run(70, e => { o.position.copy(r.p).addScaledVector(r.up, -depth * e); touchShadows(); }, { done: () => tw.run(190, e => { o.position.copy(r.p).addScaledVector(r.up, -depth * (1 - e)); touchShadows(); }) });
  }
  const powerRock = v => { const o = nodes.CRT_PowerButton, r = rest.CRT_PowerButton; if (!o) return; const a = v ? 0 : -.10, q0 = o.quaternion.clone(), q1 = r.q.clone().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), a)); tw.run(110, e => o.quaternion.slerpQuaternions(q0, q1, e)); };
  state.on('monitorPower', powerRock);

  const actions = {
    project_previous(src) { if (src !== 'screen') press('Panel_Prev'); sound.key(); on.browse(); wake(); state.set('activeProject', (state.get('activeProject') - 1 + crt.list.length) % crt.list.length); },
    project_next(src) { if (src !== 'screen') press('Panel_Next'); sound.key(); on.browse(); wake(); state.set('activeProject', (state.get('activeProject') + 1) % crt.list.length); },
    project_open(src) { if (src !== 'screen') press('Panel_Open'); sound.key(); on.browse(); on.open(crt.list[state.get('activeProject')]); },
    monitor_power() { state.set('monitorPower', !state.get('monitorPower')); },
    monitor_focus() { on.focus('monitor'); },
    project_browse() { if (!state.get('monitorPower')) state.set('monitorPower', true); else on.focus(state.get('cameraMode') !== 'monitor' ? 'monitor' : 'desk'); },
    lamp_toggle() { sound.click(); if (!state.get('lampPower') && state.get('lampLevel') < .15) state.set('lampLevel', 1); state.set('lampPower', !state.get('lampPower')); },
    lamp_dimmer() { actions.lamp_toggle(); },
    material_render() { press('Panel_ModeRender', .0022); sound.click(); state.set('materialMode', 'render'); },
    material_clay() { press('Panel_ModeClay', .0022); sound.click(); state.set('materialMode', 'clay'); },
    material_wireframe() { press('Panel_ModeWire', .0022); sound.click(); state.set('materialMode', 'wire'); },
    demo_rotate() { spin.v += 6; },
    /* water */
    fountain_focus() { on.focus('fountain'); }, fountain_next() { sound.click(); fountain.setProgram(fountain.program + 1); invalidate(); return fountain.program; }, fountain_previous() { sound.click(); fountain.setProgram(fountain.program - 1); invalidate(); return fountain.program; },
    fountain_light() { sound.click(); invalidate(); return fountain.setLed(fountain.led + 1); }, fountain_time(v) { flow.goal = clamp(v, 0, 1); invalidate(); },
    window_focus() { on.focus('window'); }, window_gust() { storm.gustUp(); invalidate(); },
    window_storm(p) { struck = true; if (state.get('outside') === 'day') { storm.knock(p || { x: .16, y: 1.45 }); sound.knock(); } else if (p) storm.strikeAt(p, rig.cam); else storm.strike(); invalidate(); }, window_knock(p) { actions.window_storm(p); },
    outside_day() { state.set('outside', 'day'); }, outside_night() { state.set('outside', 'night'); }, outside_toggle() { state.set('outside', state.get('outside') === 'day' ? 'night' : 'day'); },
    /* pen display */
    tablet_focus() { on.focus('tablet'); }, tablet_draw() { on.focus('tablet'); }, tablet_brush() { tablet.brush(); }, tablet_eraser() { tablet.eraser(); }, tablet_color(i) { tablet.color(typeof i === 'number' ? i : undefined); }, tablet_undo() { tablet.undo(); }, tablet_clear() { tablet.clear(); }, tablet_save() { tablet.save(); }, tablet_size() {},
    tablet_send() { tablet.press('send'); wake(); on.browse(); crt.showGuest(tablet.art, 'Drawn on this desk', ['Pen display', 'just now'], tw); on.focus('monitor'); on.changed(true); },
    /* card */
    card_focus() { on.focus('card'); }, card_flip() { card.flip(); invalidate(); }, card_dial(_, n) { card.press(n); }, card_roller() { card.nudgeRoller(); }, card_switch() { card.toggle(); }, card_capsule() { card.shake(); }, contact_open(_, n) { card.pressGo(on.contact, n); },
    /* everything loose hops when poked */
    draggable(src, node) { const o = node; if (!o || o.userData.hop) return; o.userData.hop = true; const y = o.position.y, a = o.rotation.y; sound.click(); tw.run(460, (e, k) => { o.position.y = y + Math.sin(Math.PI * k) * .034; o.rotation.y = a + Math.sin(Math.PI * 2 * k) * .10; touchShadows(); }, { easing: t => t, done: () => { o.position.y = y; o.rotation.y = a; o.userData.hop = false; sound.thud(); } }); },
  };
  const flow = { v: 1, goal: 1 }; let struck = false;
  const wake = () => { if (!state.get('monitorPower')) state.set('monitorPower', true); };

  /* ---------- picking ---------- */
  const ray = new T.Raycaster(), ndc = new T.Vector2(), all = [], onTablet = [], pen = nodes.Prop_Pencil, inTree = (o, r) => { for (let p = o; p; p = p.parent) if (p === r) return true; return false; }; ray.layers.enableAll();
  gltf.scene.traverse(o => { if (!o.isMesh || /^(Desk_Surface|Wall|Demo_Wire|CRT_Glass|CRT_Mask|Fountain_LED)/.test(o.name)) return; all.push(o); if (inTree(o, nodes.Tablet_Root) || inTree(o, pen)) onTablet.push(o); });
  const actor = o => { for (let p = o; p; p = p.parent) if (p.userData.interaction_type) return p; return null; }, mode = () => state.get('cameraMode');
  const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const aimRay = (x, y) => { const r = canvas.getBoundingClientRect(); ndc.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); ray.setFromCamera(ndc, rig.cam); };
  const FO = fountain.root.getWorldPosition(new T.Vector3()), wl = new T.Vector3();
  /** the jets are particles, not meshes: hit-test the slice through the axis of the fountain that faces the viewer */
  function onWater() {
    const o = ray.ray.origin, d = ray.ray.direction, nx = o.x - FO.x, nz = o.z - FO.z, k = d.x * nx + d.z * nz; if (Math.abs(k) < 1e-6) return null;
    const t = -(nx * nx + nz * nz) / k; if (t < 0) return null; wl.copy(d).multiplyScalar(t).add(o).sub(FO); return Math.hypot(wl.x, wl.z) < .080 && wl.y > .035 && wl.y < .215 ? { t, p: wl } : null;
  }
  function cast(x, y) {
    aimRay(x, y); const m = mode(), w = m === 'desk' || m === 'fountain' ? onWater() : null, h = ray.intersectObjects(m === 'card' ? card.meshes : m === 'tablet' ? onTablet : all, false).find(i => shown(i.object));
    let node = h && actor(h.object), type = node?.userData.interaction_type || null; if (!type && h && (m === 'desk' || m === 'monitor') && /^Window_(Frame|Handle)/.test(h.object.name)) { node = nodes.Window_Glass; type = 'window_storm'; }      // frame and handle belong to the window
    if (w && (!h || w.t < h.distance || node === fountain.root)) return { node: fountain.root, type: 'fountain_focus', water: w.p.clone(), point: w.p.clone().add(FO), object: fountain.root };
    if (!h) return null;
    if (m !== 'card' && node && inTree(node, card?.root)) { node = card.root; type = 'card_focus'; }                                // from afar the card and the tablet are one thing each
    if (m !== 'tablet' && node && inTree(node, nodes.Tablet_Root) && type !== 'tablet_draw') { node = nodes.Tablet_Root; type = 'tablet_focus'; }
    if (type === 'window_storm') { if (m === 'desk' || m === 'monitor') type = 'window_focus'; else if (state.get('outside') === 'day') type = 'window_knock'; }      // from the desk: come closer; at the pane: play with it
    return { ...h, node, type };
  }
  const GLASS = /^window_/, BIG = ['monitor_focus', 'tablet_draw', 'project_browse', 'window_focus', 'window_storm', 'window_knock', 'fountain_focus'];
  function pick(x, y, fat) {                                                         // fingers get a second chance around the point
    const h = cast(x, y); if (!fat || (h && h.type && !['monitor_focus', 'tablet_draw', 'window_focus', 'window_storm', 'window_knock'].includes(h.type)) || (h && h.type === 'tablet_draw' && mode() === 'tablet')) return h;
    for (const d of [9, 17]) for (let i = 0; i < 6; i++) { const k = cast(x + Math.cos(i * 1.047) * d, y + Math.sin(i * 1.047) * d); if (k && k.type && !BIG.includes(k.type)) return k; }
    return h;
  }
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0), hitP = new T.Vector3();
  const onPlane = (x, y, h) => { aimRay(x, y); plane.constant = -h; return ray.ray.intersectPlane(plane, hitP); };
  const toScreen = o => { const p = o.getWorldPosition(new T.Vector3()).project(rig.cam), r = canvas.getBoundingClientRect(); return [r.left + (p.x * .5 + .5) * r.width, r.top + (.5 - p.y * .5) * r.height]; };

  /* ---------- props, stylus ---------- */
  const phys = createPhysics(nodes, man.colliders);
  const penHome = pen && { p: pen.position.clone(), q: pen.quaternion.clone() }, penGoal = { p: new T.Vector3(), q: new T.Quaternion(), active: false, back: 0 }, WRITE = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(.56, .74, .38).normalize());
  function penAt(x, y, ink) {
    const gy = tablet.mesh.getWorldPosition(wl).y, p = onPlane(x, y, gy); if (!p) return; p.x = clamp(p.x, -.8, .85); p.z = clamp(p.z, -.32, .42);
    const q_ = tablet.uv(p), over = tablet.inside(q_); if (ink) tablet.draw(over ? q_ : null); else tablet.hover(q_);
    penGoal.p.copy(p); penGoal.p.y = gy + (over ? (ink ? .0006 : .0075) : .020); penGoal.q.copy(WRITE); penGoal.active = true; penGoal.back = Infinity; return q_;
  }

  /* ---------- hover ---------- */
  let hot = null, far = false; const swapped = new Map(), hv = { a: 0 };
  function setHot(node, scope) {
    if (hot === node) return; swapped.forEach((m, o) => { o.material = m; }); swapped.clear(); hot = node; hv.a = 0;
    if (!node) return; const list = scope || node; list.traverse(o => { if (o.isMesh && hoverOf.has(o.material)) { swapped.set(o, o.material); o.material = hoverOf.get(o.material); } });
  }

  /* ---------- pointer ---------- */
  let ptr = { x: 0, y: 0, inside: false, fresh: false }, down = null, moved = 0, lastIn = 0; const live = () => { lastIn = performance.now(); };
  const typeOf = h => (h && h.type === 'monitor_focus' && mode() === 'monitor' ? null : h && h.type);
  function hover(x, y) {
    const h = pick(x, y, false), m = mode(); let t = typeOf(h), zone = null;
    if (t === 'project_browse' && state.get('monitorPower')) { zone = crt.zone(h.uv); if (zone) t = zone; }
    crt.setHover(zone);
    fountain.touch(h && h.water ? h.water : null, false); storm.wipeAt(h && GLASS.test(h.type || '') ? h.point : null); if (h && (h.water || GLASS.test(h.type || ''))) invalidate();
    if (m === 'tablet') { const q_ = penAt(x, y, false); if (q_ && tablet.swatch(q_) >= 0) t = 'tablet_color'; }
    if (m === 'card') card.cursor(h ? h.point : ray.ray.at(.2, hitP)); else card?.cursor(null); card?.point(m === 'card' && h ? h.node : null); const mine = h && card && inTree(h.node, card.root); far = !!mine;      // the card answers with its own light
    setHot(t && !mine && !zone && !['project_browse', 'window_focus', 'window_storm', 'window_knock', 'fountain_focus', 'tablet_draw'].includes(t) ? h.node : null, t === 'lamp_toggle' ? nodes.Lamp_Shade_Pivot : null);
    if (t === 'material_wireframe') loadWires();
    if ((m === 'monitor' && t === 'project_browse') || (m === 'tablet' && /_(draw|focus)$/.test(t || '')) || (m === 'card' && t === 'card_focus') || (m === 'fountain') || (/^window_(storm|knock)$/.test(t || '') && struck)) { on.hint(null, x, y, t, m === 'tablet' && t === 'tablet_draw'); return h; }
    on.hint(t ? HINTS[t] : null, x, y, t);
    return h;
  }
  const H = {
    down(e) {
      if (e.button) return; live(); const m = mode(), h = pick(e.clientX, e.clientY, e.pointerType !== 'mouse'); moved = 0; const t = h && h.type;
      if (m !== 'card' && m !== 'fountain' && !t) { down = { miss: true, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY }; return; }
      down = { h, t, x: e.clientX, y: e.clientY, id: e.pointerId, kind: 'click', px: e.clientX, py: e.clientY, mouse: e.pointerType === 'mouse' }; const u = h?.node?.userData || {};
      if (m === 'card') { down.kind = t === 'card_dial' ? 'carddial' : t === 'card_roller' ? 'cardroll' : 'cardspin'; if (down.kind === 'cardspin') card.grab(true); }
      else if (m === 'fountain') { if (h?.water) { down.kind = 'water'; fountain.touch(h.water, true); sound.drop(); } else down.kind = 'orbit'; }
      else if (m === 'tablet') { if (t === 'tablet_draw' || h.node === pen) { const p = penAt(e.clientX, e.clientY, false), i = p ? tablet.swatch(p) : -1; if (i >= 0) { tablet.color(i); down.kind = 'none'; } else { down.kind = 'draw'; penAt(e.clientX, e.clientY, true); } } else if (t === 'tablet_size') { down.kind = 'ring'; down.c = toScreen(nodes.Tablet_Ring); down.a = Math.atan2(e.clientY - down.c[1], e.clientX - down.c[0]); } }
      else if (t === 'lamp_dimmer') { down.kind = 'dial'; down.v = state.get('lampPower') ? state.get('lampLevel') : 0; }
      else if (t === 'demo_rotate') down.kind = 'spin';
      else if (tablet && (t === 'tablet_draw' || h.node === pen)) down.kind = 'draw';
      else if (GLASS.test(t || '')) down.kind = 'wipe';
      else if (u.draggable) { down.kind = 'drag'; down.p = phys.get(h.node.name); down.plane = h.point.y; down.off = down.p && h.node.position.clone().sub(h.point); }
      if (down.kind !== 'click') { try { canvas.setPointerCapture(e.pointerId); } catch {} }
      invalidate();
    },
    move(e) {
      live(); const r = canvas.getBoundingClientRect(); ptr.x = e.clientX; ptr.y = e.clientY; ptr.inside = true; ptr.fresh = true;
      if (e.pointerType === 'mouse') rig.point(clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1), clamp(1 - (e.clientY - r.top) / r.height * 2, -1, 1));
      if (!down) return; moved = Math.max(moved, Math.hypot(e.clientX - down.x, e.clientY - down.y)); if (down.miss) return; const dx = e.clientX - down.px, dy = e.clientY - down.py, k = down.kind; down.px = e.clientX; down.py = e.clientY;
      if (k === 'water') { const h = (aimRay(e.clientX, e.clientY), onWater()); if (h) fountain.touch(h.p, true); invalidate(); return; }
      if (k === 'draw' && mode() === 'tablet') { for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) penAt(c.clientX, c.clientY, true); invalidate(); return; }
      if (moved < 5) return; if (k !== 'click') on.hint(null);
      if (k === 'dial') { down.v = clamp(down.v + dx * .0055, 0, 1.25); state.set('lampLevel', Math.max(.02, down.v)); state.set('lampPower', down.v > .02); if (nodes.Dial_Knob) nodes.Dial_Knob.rotation.y -= dx * .011; }
      else if (k === 'spin') { spin.held = true; demo.rotation.y += dx * .012; spin.v = dx * .5; }
      else if (k === 'draw') penAt(e.clientX, e.clientY, true);
      else if (k === 'ring') { const a = Math.atan2(e.clientY - down.c[1], e.clientX - down.c[0]); let d = a - down.a; if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; down.a = a; tablet.turn(d); on.size?.(); }
      else if (k === 'wipe') { const h = cast(e.clientX, e.clientY); storm.wipeAt(h && GLASS.test(h.type || '') ? h.point : null); }
      else if (k === 'orbit') rig.turn(dx * .22, dy * .16);
      else if (k === 'cardspin') card.drag(dx, dy);
      else if (k === 'carddial') card.turnDial((Math.abs(dx) > Math.abs(dy) ? dx : -dy) * .022);
      else if (k === 'cardroll') card.turnRoller((Math.abs(dy) > Math.abs(dx) ? dy : dx) * .020);
      else if (k === 'drag' && down.p) { if (!down.p.held) phys.grab(down.p); const p = onPlane(e.clientX, e.clientY, down.plane); if (p) down.p.target.set(p.x + down.off.x, 0, p.z + down.off.z); on.dragging(true); }
      invalidate();
    },
    up(e) {
      live(); const d = down; down = null; spin.held = false; if (!d) return; const m = mode(), cancel = e.type === 'pointercancel';
      if (d.miss) { if (moved < 5 && !cancel) on.miss(); return; }
      if (d.kind === 'cardspin') card.grab(false); if (d.kind === 'water') { fountain.touch(null); return; } if (d.kind === 'wipe') storm.wipeAt(null);
      if (d.kind === 'draw') { tablet.draw(null); if (m !== 'tablet') penGoal.back = performance.now() + 900; if (m === 'tablet' || moved >= 5 || cancel) return; }
      if (d.kind === 'none' || d.kind === 'ring') return;
      if (d.kind === 'drag' && d.p && d.p.held) { phys.release(d.p); sound.thud(); on.dragging(false); on.changed(true); return; }
      if (moved >= 6 || cancel) return;
      let t = d.t; if (m === 'card' && !t) { on.miss(); return; } if (m === 'card' && t === 'card_focus') { card.tap(d.h.point); invalidate(); return; } if (m === 'fountain' && !/^window_(storm|knock)$/.test(t || '')) return;
      if (t === 'project_browse' && state.get('monitorPower')) { const z = crt.zone(d.h.uv); if (z) return actions[z]('screen'); }
      if (t === 'monitor_focus' && m === 'monitor') return; if (/^window_(storm|knock)$/.test(t || '')) actions.window_storm(d.h.point); else actions[t]?.(undefined, d.h.node);
      invalidate();
    },
    leave() { ptr.inside = false; rig.point(0, 0); crt.setHover(null); setHot(null); on.hint(null); fountain.touch(null); storm.wipeAt(null); tablet?.hover(null); card?.cursor(null); card?.point(null); far = false; if (penGoal.active && !down) penGoal.back = performance.now() + 500; },
    /** the wheel belongs to the page, except right on the ring of the tablet and the dial of the card */
    wheel(e) { const m = mode(); if (m !== 'tablet' && m !== 'card') return; const h = cast(e.clientX, e.clientY), t = h && h.type; if (t !== 'tablet_size' && t !== 'card_dial' && t !== 'card_roller') return; e.preventDefault(); e.stopPropagation(); const d = clamp(-e.deltaY, -120, 120) * .0022; if (t === 'tablet_size') { tablet.turn(d); on.size?.(); } else if (t === 'card_roller') card.turnRoller(d * 2); else card.turnDial(d); live(); invalidate(); },
  };
  canvas.addEventListener('pointerdown', H.down); addEventListener('pointermove', H.move, { passive: true }); addEventListener('pointerup', H.up); addEventListener('pointercancel', H.up); host.addEventListener('pointerleave', H.leave); canvas.addEventListener('wheel', H.wheel, { passive: false });

  /* ---------- layout ---------- */
  const homeT = {}; for (const n in PORTRAIT) if (n !== 'hide' && nodes[n]) homeT[n] = { p: nodes[n].position.clone(), q: nodes[n].quaternion.clone() };
  const viewOf = m => STORM.views[m === 'desk' ? (rig.portrait ? 'phone' : 'desktop') : m === 'window' ? (rig.portrait ? 'windowPhone' : 'window') : 'close'], views = { a: null, b: null };
  let W = 0, HH = 0, scale = q.start || 1, top_ = 1, wasPortrait = null;
  function resize() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; W = w; HH = h; rig.resize(w, h);
    const dpr = Math.min(devicePixelRatio || 1, q.dpr, Math.sqrt(q.maxPixels / (w * h))) * scale; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); pipe.size(canvas.width, canvas.height);
    if (rig.portrait !== wasPortrait) {
      wasPortrait = rig.portrait;
      for (const n in homeT) { const o = nodes[n], c = PORTRAIT[n]; if (wasPortrait) { o.position.set(...c.p); o.rotation.set(0, c.ry * Math.PI / 180, 0); } else { o.position.copy(homeT[n].p); o.quaternion.copy(homeT[n].q); } }
      for (const n of PORTRAIT.hide) if (nodes[n]) nodes[n].visible = !wasPortrait;
      gltf.scene.updateMatrixWorld(true); phys.relayout(); touchShadows(); views.a = views.b = viewOf(mode()); storm.resolve(views.b, mode() === 'window');
    }
    invalidate();
  }

  /* ---------- frame ---------- */
  /* ---------- the sharp set: 4K maps for graphics cards that can take them, fetched once the scene is up and running well ---------- */
  let sharp = 0, sharpView = false;
  const get = async (n, up) => { const r = await fetch(`${ASSETS}textures/hi_${n}.avif${VER}`); if (!r.ok) throw new Error(n + ' ' + r.status); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: up ? 'flipY' : 'from-image' }); };
  async function sharpenView() {                                                      // hills and trees at 4K, for looking out of the window
    if (sharpView || !storm.have.day || disposed) return; sharpView = true;
    try { const [b, n] = await Promise.all([get('day_back', true), get('day_near', true)]); if (disposed) return; const T4 = im => { const t = new T.CanvasTexture(im); t.flipY = false; t.premultiplyAlpha = false; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.onUpdate = () => { t.onUpdate = null; setTimeout(() => im.close(), 0); }; return t; }, tb = T4(b), tn = T4(n); storm.setPictures('day', [tb, null, tn]); renderer.initTexture(tb); await new Promise(requestAnimationFrame); renderer.initTexture(tn); invalidate(); } catch (e) { console.warn('[desk] view at 4K:', e.message); }
  }
  async function sharpen() {
    if (sharp || disposed) return; sharp = 1;
    const mats = [...Object.values(lit), ...hoverOf.values()], pick = (k, f) => f(lit[Object.keys(lit).find(n => n.startsWith(k))]);
    const jobs = [['S_base', pick('SCRT_Body', m => m.map)], ['S_orm', pick('SCRT_Body', m => m.roughnessMap)], ['lmS', lmS], ['lmS_w', lmSw], ['desk_base', lit.K?.map], ['lmK', lmK], ['D_base', pick('D', m => m.map)], ['D_orm', pick('D', m => m.roughnessMap)], ['desk_normal', lit.K?.normalMap], ['desk_orm', lit.K?.roughnessMap], ['wall_base', lit.W?.map], ['wall_normal', lit.W?.normalMap], ['lmK_w', lmKw], ['lmS_d', lmSd], ['lmK_d', lmKd]].sort((a, b) => /_d$/.test(b[0]) - /_d$/.test(a[0]));
    try {
      for (const [n, old] of jobs) {
        if (!old) continue; const im = await get(n); if (disposed) { im.close(); return; }
        let t = new T.CanvasTexture(im); t.flipY = false; t.colorSpace = old.colorSpace; t.wrapS = old.wrapS; t.wrapT = old.wrapT; t.channel = old.channel; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.onUpdate = () => { t.onUpdate = null; setTimeout(() => im.close(), 0); };
        await new Promise(requestAnimationFrame); if (n.startsWith('lm')) { t.generateMipmaps = false; t.minFilter = T.LinearFilter; t = iron(t); } else renderer.initTexture(t);                     // one upload per frame
        for (const m of mats) { for (const k of ['map', 'roughnessMap', 'metalnessMap', 'aoMap', 'normalMap']) if (m[k] === old) m[k] = t; const o = m.userData.own; for (const k of ['uLM', 'uLMw', 'uLMd']) if (o[k].value === old) o[k].value = t; }
        for (const k of ['uLMKw', 'uLMKd']) if (U[k].value === old) U[k].value = t; old.free ? old.free() : old.dispose(); invalidate();
      }
      sharp = 2; await sharpenView();
    } catch (e) { console.warn('[desk] staying with the light textures:', e.message); }
  }

  let running = false, raf = 0, prev = 0, time = 0, frames = 0, acc = 0, cnt = 0, good = 0, disposed = false, offscreen = false; const stats = { fps: 0, ms: 0 }, HIDE = [fountain.water, fountain.surface, fountain.dots];
  function invalidate() { need = 2; } function touchShadows() { light.invalidate(); desk.invalidate(); need = 2; }
  const autoQ = { on: true };
  function frame(now) {
    raf = requestAnimationFrame(frame); const idle = now - lastIn > 2500 && !tw.busy && !down && Math.abs(spin.v) < .05;
    if (reduced && need <= 0 && !tw.busy && !down && idle) { prev = now; return; }
    const gap = idle ? 1000 / q.idleFps : 0; if (gap && now - prev < gap - 3) return;                       // nobody is touching anything: no reason to run at 200 Hz
    const real = (now - prev) / 1000; prev = now; frames++; step(Math.min(.05, real)); need--;
    if (!sharp && q.sharp && time > 1.4 && scale >= 1 && canvas.width >= 1100 && !document.hidden) sharpen();
    if (real < .25) { acc += real; if (++cnt >= 40) {
      const ms = acc / cnt * 1000, lim = Math.max(24, gap * 1.3); stats.ms = ms; stats.fps = 1000 / ms; acc = 0; cnt = 0;
      if (autoQ.on && ms > lim && scale > .5) { top_ = scale * .92; scale = Math.max(.5, scale * (ms > lim * 1.8 ? .68 : .82)); good = 0; resize(); } else if (autoQ.on && scale < top_ - .01 && ms < lim * .8 && ++good > 2) { good = 0; scale = Math.min(top_, scale * 1.14); resize(); }
    } }
  }
  function step(dt) {
    time += dt; U.uTime.value = reduced ? 0 : time; tw.step(dt); const m = mode();
    if (ptr.inside && !down && !touch && (ptr.fresh || frames % 8 === 0)) { ptr.fresh = false; hover(ptr.x, ptr.y); }
    hv.a = damp(hv.a, hot ? .5 : 0, 12, dt); hoverOf.forEach(o => { o.userData.own.uHover.value = hv.a; }); if (card) card.uniforms.uHover.value = damp(card.uniforms.uHover.value, far && m === 'desk' ? .5 : 0, 9, dt);
    // filament: warms up slower than it cools down
    const goal = aim() * lampK; lamp.v = damp(lamp.v, goal, first || reduced ? 60 : goal > lamp.v ? 6.5 : 10, dt); if (Math.abs(lamp.v - goal) > .003) need = 2; U.uLamp.value = lamp.v * lamp.v * .35 + lamp.v * .65;
    const f = clamp(U.uLamp.value, 0, 1.4), warm = clamp(lamp.v * 1.4, 0, 1); glow.bulb?.color.setRGB(LIGHT.bulb[0] * f + .02, LIGHT.bulb[1] * f * (.55 + .45 * warm) + .018, LIGHT.bulb[2] * f * (.3 + .7 * warm) + .016);
    const pw = state.get('monitorPower') ? 1 : 0; scrPower = damp(scrPower, pw, 14, dt); U.uScr.value = LIGHT.screenLevel; glow.CRT_PowerLED?.color.setRGB(...LIGHT.glow.map(c => c * (.03 + .97 * scrPower)));
    if (demo && Math.abs(spin.v) > .002) { if (!spin.held) { demo.rotation.y += spin.v * dt; spin.v *= Math.exp(-2.1 * dt); } if (need < 1) need = 1; }
    if (phys.update(dt)) touchShadows();
    if (penGoal.active) {
      const back = performance.now() > penGoal.back && m !== 'tablet', gp = back ? penHome.p : penGoal.p, gq = back ? penHome.q : penGoal.q; pen.position.lerp(gp, 1 - Math.exp(-(back ? 7 : 34) * dt)); pen.quaternion.slerp(gq, 1 - Math.exp(-(back ? 7 : 16) * dt)); touchShadows();
      if (back && pen.position.distanceToSquared(gp) < 1e-8) { pen.position.copy(gp); pen.quaternion.copy(gq); penGoal.active = false; }
    }
    tablet?.update(dt); if (rig.update(dt)) need = 2;
    if (card) { const l0 = card.lift, g0 = card.root.userData.glow; if (card.update(dt, rig.cam)) need = 2; if (card.lift !== l0) touchShadows(); else if (Math.abs(card.root.userData.glow - g0) > .001) desk.invalidate(); }
    flow.v = damp(flow.v, flow.goal, 5, dt); if (flow.goal === 0 && flow.v < .012) flow.v = 0; fountain.rate = flow.v;
    storm.look(views.a, views.b, rig.k, rig.cam); U.uFoc.value = lerp(views.a.foc, views.b.foc, rig.k);
    if (!q.lite || frames % 2) storm.update(q.lite ? dt * 2 : dt, flow.v); if (!offscreen) fountain.simulate(dt);
    const L = U.uLed.value; glow.water?.color.setRGB(L.x * 5 + .02, L.y * 5 + .02, L.z * 5 + .02);
    scene.updateMatrixWorld(); renderer.info.reset(); crt.compose(); light.renderShadows(scene, movable, statics0); desk.update(nodes);
    const rc = pipe.refraction(scene, rig.cam, fountain.centre, fountain.radius, HIDE, canvas.width, canvas.height); offscreen = !rc; fountain.water.visible = !!rc; if (rc) fountain.render(rc, pipe.crop, tw.busy ? 0 : pipe.crop.w * canvas.height);
    pipe.render(scene, rig.cam, reduced ? 0 : time, card ? card.lift : 0);
  }

  let stopMove = null;
  function setFocus(m) {
    if (m === 'tablet' && !(tablet && shown(tablet.root))) return false;
    if (m === 'window' && !anchors.Anchor_WindowFocus) return false;
    stopMove?.(); setHot(null); views.a = views.b; views.b = viewOf(m); if (m === 'window') storm.resolve(views.b, true); struck = false; rig.go(m); tablet?.focus(m === 'tablet'); if (m === 'tablet') { penGoal.back = Infinity; } else if (penGoal.active) penGoal.back = performance.now(); if (card && (m === 'card') !== card.up) card.raise(m === 'card'); if (m !== 'fountain') { flow.goal = 1; fountain.touch(null); }
    stopMove = tw.run(reduced ? 0 : CAMERA.focusMs * (m === 'window' ? 1.35 : 1), e => { rig.k = e; }, { easing: ease.io, done: () => { if (m !== 'window') storm.resolve(views.b, false); } }); invalidate(); return true;
  }
  resize(); const ro = new ResizeObserver(resize); ro.observe(host);
  await renderer.compileAsync?.(scene, rig.cam).catch(() => {});
  for (let i = 0; i < 3; i++) step(.05);
  first = false;
  if (card && !q.lite) { const idle = window.requestIdleCallback || (f => setTimeout(f, 1200)); (document.fonts?.ready || Promise.resolve()).then(() => setTimeout(() => idle(() => { if (!disposed) card.prepare(); }), 900)); }

  return {
    get sharp() { return sharp; }, sharpen, renderer, scene, nodes, state, deskBuf: desk, loadWires, crt, storm, fountain, tablet, card, flow, light, pipe, rig, phys, actions, stats, tw, step, resize, autoQ, touchShadows, setFocus, lamp,
    get info() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, size: [canvas.width, canvas.height], scale, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries }; },
    start() { if (running || disposed) return; running = true; sound.quiet(false); prev = performance.now(); raf = requestAnimationFrame(frame); }, stop() { running = false; cancelAnimationFrame(raf); sound.quiet(true); },
    reset() { phys.reset(); tablet?.reset(); penGoal.back = 0; if (demo) spin.v = 0; if (card && !card.glow) card.toggle(); fountain.auto = !reduced; fountain.setLed(0); flow.goal = 1; if (crt.guest) crt.show(state.get('activeProject'), tw); lastIn = performance.now(); state.set('materialMode', 'render'); state.set('lampLevel', 1); state.set('lampPower', true); state.set('monitorPower', true); on.changed(false); invalidate(); },
    dispose() { disposed = true; this.stop(); ro.disconnect(); canvas.removeEventListener('pointerdown', H.down); removeEventListener('pointermove', H.move); removeEventListener('pointerup', H.up); removeEventListener('pointercancel', H.up); host.removeEventListener('pointerleave', H.leave); canvas.removeEventListener('wheel', H.wheel); scene.traverse(o => { o.geometry?.dispose(); }); [crt, storm, fountain, light, pipe, desk, sound, ...(card ? [card] : []), ...(tablet ? [tablet] : [])].forEach(x => x.dispose()); renderer.dispose(); },
  };
}
