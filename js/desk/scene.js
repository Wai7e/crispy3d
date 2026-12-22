/* ============================================================
   HeroScene — loads the workstation, wires every object to the shared state, runs the frame loop
   ============================================================ */
import * as T from '../vendor/three.bundle.min.js';
import { ASSETS, LIGHT, PORTRAIT, FLUID, HINTS } from './config.js';
import { createTweens, clamp, damp } from './state.js';
import { createLighting } from './lighting.js';
import { litMaterial, wireMaterial, createDeskBuffer } from './materials.js';
import { createCRT } from './crt.js';
import { createFluid, crtGlass } from './fluid.js';
import { createPipeline } from './pipeline.js';
import { createRig } from './camera.js';
import { createPhysics } from './physics.js';
import { createSound } from './sound.js';

const TILES = { Panel_Root: [.215, .150], PanelMode_Root: [.170, .110], Dial_Root: [.140, .140], Tablet_Root: [.250, .185], Prop_Mug: [.120, .120], Prop_Notebook: [.195, .155], Fluid_Root: [.100, .100], Contact_Root: [.060, .043] };
const MODES = ['render', 'clay', 'wire'], MODE_V = { render: [0, 0], clay: [1, 0], wire: [0, 1] }, MODE_KEY = { render: 'Panel_ModeRender', clay: 'Panel_ModeClay', wire: 'Panel_ModeWire' };

const tex = (name, { srgb, mip, flip = false } = {}) => new T.TextureLoader().loadAsync(ASSETS + 'textures/' + name).then(t => { t.flipY = flip; t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.generateMipmaps = !!mip; t.minFilter = mip ? T.LinearMipmapLinearFilter : T.LinearFilter; return t; });

export async function createScene({ canvas, host, state, projects, quality: q, reduced, touch, on }) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
  renderer.info.autoReset = false; renderer.toneMapping = T.NoToneMapping; renderer.outputColorSpace = T.SRGBColorSpace;
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) throw new Error('no float render targets');
  const sfx = q.mobileAssets ? '_m' : '';
  const loader = new T.GLTFLoader(); loader.setMeshoptDecoder(T.MeshoptDecoder);
  const [gltf, man, lmS, lmK, dec, sketch] = await Promise.all([
    loader.loadAsync(ASSETS + (q.mobileAssets ? 'crispy_workstation_mobile.glb' : 'crispy_workstation_desktop.glb')), fetch(ASSETS + 'crispy_workstation_manifest.json').then(r => r.json()),
    tex(`lmS${sfx}.jpg`), tex(`lmK${sfx}.jpg`), tex('decals.jpg', { flip: true }), new T.ImageLoader().loadAsync(ASSETS + 'textures/tablet_sketch.webp').catch(() => null),
  ]);

  let need = 3;                                                                     // frames still to draw when idle in reduced-motion mode
  const scene = new T.Scene(); scene.background = new T.Color(.0032, .0031, .0033); scene.add(gltf.scene); gltf.scene.updateMatrixWorld(true);
  const nodes = {}; gltf.scene.traverse(o => { nodes[o.name] = o; });
  const missing = man.required.filter(n => !nodes[n]); if (missing.length) console.warn('[desk] missing objects, their features are disabled:', missing.join(', '));
  const anchors = {}; for (const n in nodes) if (n.startsWith('Anchor_')) anchors[n] = nodes[n].getWorldPosition(new T.Vector3());

  const light = createLighting(renderer, man, q), U = light.U, tw = createTweens(), sound = createSound(state);
  U.uGlow.value = man.lightmaps.decal_glow_level ?? 1;
  const desk = createDeskBuffer(renderer, dec, man.lightmaps.scales.decal_glow, TILES);
  const pipe = createPipeline(renderer, q), crt = createCRT(renderer, projects, U, { reduced }), fluid = createFluid(light, pipe.refr, q);
  const rig = createRig(anchors, man.camera.desktop.vfov_deg, { reduced });

  /* ---------- materials ---------- */
  const lit = {}, hoverOf = new Map(), statics = new Set(), dynamic = new Set(), movable = new Set(), glow = {};
  const own = (key, kind, src, o) => { lit[key] ||= litMaterial(kind, src, light, { taps: q.taps, ...o }); if (!hoverOf.has(lit[key]) && (kind === 'static' || kind === 'dynamic')) hoverOf.set(lit[key], litMaterial(kind, src, light, { taps: q.taps, ...o })); return lit[key]; };
  const basic = c => new T.MeshBasicMaterial({ color: new T.Color(...c), toneMapped: false, side: T.DoubleSide });
  const movableRoots = Object.keys(TILES).filter(n => n !== 'Fluid_Root').concat('Prop_Pencil');
  for (const n of movableRoots) nodes[n]?.traverse(o => o.isMesh && movable.add(o));
  const S = man.lightmaps.scales;

  /* tablet: a canvas the visitor can draw on */
  const pad = document.createElement('canvas'); pad.width = 1024; pad.height = 718; const pg = pad.getContext('2d');
  const padBase = () => { pg.fillStyle = '#000'; pg.fillRect(0, 0, 1024, 718); if (sketch) pg.drawImage(sketch, 0, 0, 1024, 718); }; padBase();
  const padTex = new T.CanvasTexture(pad); padTex.flipY = false; padTex.colorSpace = T.SRGBColorSpace; padTex.anisotropy = 8; let padDirty = false;

  gltf.scene.traverse(o => {
    if (!o.isMesh && !o.isLineSegments && !o.isLine) return;
    const src = o.material, n = src.name; for (const k of ['map', 'roughnessMap', 'normalMap']) if (src[k]) src[k].anisotropy = n === 'MAT_Desk' ? 8 : 4;
    if (n === 'MAT_Static') { o.material = o.name === 'Lamp_Shade' ? own('Shade', 'static', src, { lm: lmS, lmScale: S.lmS, enamel: LIGHT.enamel }) : o.name === 'CRT_Body' ? own('Body', 'static', src, { lm: lmS, lmScale: S.lmS, shade: .42 }) : own('S', 'static', src, { lm: lmS, lmScale: S.lmS }); statics.add(o); }
    else if (n === 'MAT_Dynamic') { o.material = o.name === 'Dial_Knob' ? own('Dial', 'dynamic', src, { dial: true }) : own('D', 'dynamic', src); dynamic.add(o); }
    else if (n === 'MAT_Desk') o.material = own('K', 'desk', src, { lm: lmK, lmScale: S.lmK, desk });
    else if (n === 'MAT_Wall') o.material = own('W', 'wall', src, { lm: lmK, lmScale: S.lmK });
    else if (n === 'MAT_Leaf') { o.material = own('L', 'leaf', src); dynamic.add(o); }
    else if (n === 'MAT_Screen') o.material = crt.material;
    else if (n === 'MAT_Mask') o.material = basic([.0035, .0035, .0038]);
    else if (n === 'MAT_CRT_Glass') { o.material = crtGlass(light); o.renderOrder = 5; }
    else if (n === 'MAT_Fluid_Glass') { o.material = fluid.material; o.renderOrder = 4; }
    else if (n === 'MAT_Fluid_Water') o.visible = false;
    else if (n === 'MAT_Tablet_Screen') o.material = own('T', 'dynamic', { ...src, name: n, color: src.color, roughness: .30, metalness: 0, emissiveMap: padTex, emissive: [.34, .33, .31] });
    else if (n === 'MAT_Glow') { o.material = basic(LIGHT.glow); glow[o.name] = o.material; }
    else if (n === 'MAT_Icon') { o.material = basic(LIGHT.icon); glow[o.name] = o.material; }
    else if (n === 'MAT_Label') { o.material = basic([.1, .1, .1]); glow[o.name] = o.material; }
    else if (n === 'MAT_Bulb') { o.material = basic(LIGHT.bulb); glow.bulb = o.material; }
    else if (n === 'MAT_Wire') { o.material = wireMaterial(light); o.visible = false; }
  });
  statics.forEach(o => { if (/^Lamp_(Shade|Switch|Emitter)/.test(o.name)) statics.delete(o); });
  const statics0 = new Set([...statics, ...dynamic]), wire = nodes.Demo_Wire, demo = nodes.Demo_Root, waveO = (demo || gltf.scene).getWorldPosition(new T.Vector3());
  U.uWave.value.set(waveO.x, waveO.y, waveO.z, 0);

  /* ---------- screen as a light ---------- */
  if (nodes.CRT_Screen) { const m = nodes.CRT_Screen.matrixWorld, x = new T.Vector3(), y = new T.Vector3(), z = new T.Vector3(); m.extractBasis(x, y, z); light.setScreenFrame(anchors.Anchor_ScreenCenter, z.normalize(), x.normalize(), y.normalize()); }
  let scrPower = 0;

  /* ---------- state → scene ---------- */
  const lamp = { v: 0 }; let first = true;
  const aim = () => (state.get('lampPower') ? state.get('lampLevel') : 0);
  state.on('monitorPower', v => { crt.power(v, tw, first); sound.crt(v); invalidate(); }, true);
  state.on('activeProject', i => { crt.show(i, tw, first); invalidate(); }, true);
  /* wireframe of everything on the desk: a separate file, fetched the first time somebody reaches for the WIRE key */
  const lines = wire ? [wire] : []; let wires = null;
  const loadWires = () => (wires ||= loader.loadAsync(ASSETS + 'crispy_workstation_wire.glb').then(g => {
    const list = []; g.scene.traverse(o => o.isLineSegments && list.push(o));
    for (const o of list) { const host_ = nodes[o.userData.wire_of]; if (!host_) continue; o.position.set(0, 0, 0); o.quaternion.identity(); o.scale.set(1, 1, 1); o.material = wireMaterial(light, o.userData.wire_of === 'Plant_Leaves'); o.visible = lines[0]?.visible || false; o.renderOrder = 3; host_.add(o); lines.push(o); }
    invalidate();
  }).catch(e => console.warn('[desk] wireframe:', e.message)));
  const showLines = v => lines.forEach(l => { l.visible = v; });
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
    monitor_focus() { on.focus(true); },
    project_browse() { if (!state.get('monitorPower')) state.set('monitorPower', true); else on.focus(state.get('cameraMode') !== 'monitor'); },
    lamp_toggle() { sound.click(); if (!state.get('lampPower') && state.get('lampLevel') < .15) state.set('lampLevel', 1); state.set('lampPower', !state.get('lampPower')); },
    lamp_dimmer() { actions.lamp_toggle(); },
    material_render() { press('Panel_ModeRender', .0022); sound.click(); state.set('materialMode', 'render'); },
    material_clay() { press('Panel_ModeClay', .0022); sound.click(); state.set('materialMode', 'clay'); },
    material_wireframe() { press('Panel_ModeWire', .0022); sound.click(); state.set('materialMode', 'wire'); },
    demo_rotate() { spin.v += 6; },
    contact_open() { const o = nodes.Contact_Card; if (o) tw.run(620, (e, k) => { o.position.y = Math.sin(Math.PI * k) * .055; o.rotation.x = -Math.PI * 2 * e; touchShadows(); }); setTimeout(on.contact, reduced ? 0 : 420); },
  };
  const wake = () => { if (!state.get('monitorPower')) state.set('monitorPower', true); };

  /* ---------- picking ---------- */
  const ray = new T.Raycaster(), ndc = new T.Vector2(), targets = []; ray.layers.enableAll();
  gltf.scene.traverse(o => { if (o.isMesh && !/^(Desk_Surface|Wall|Plant|Demo_Wire|CRT_Glass|CRT_Mask)/.test(o.name)) targets.push(o); });
  const actor = o => { for (let p = o; p; p = p.parent) if (p.userData.interaction_type) return p; return null; };
  const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible && !/^Fluid_(Surface|Volume)/.test(p.name)) return false; return true; };
  function cast(x, y) {
    const r = canvas.getBoundingClientRect(); ndc.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); ray.setFromCamera(ndc, rig.cam);
    const h = ray.intersectObjects(targets, false).find(i => shown(i.object)); if (!h) return null; const node = actor(h.object); return { ...h, node, type: node?.userData.interaction_type || null };
  }
  function pick(x, y, fat) {                                                         // fingers get a second chance around the point
    const h = cast(x, y); if (!fat || (h && h.type && !['monitor_focus', 'tablet_draw'].includes(h.type))) return h;
    for (const d of [9, 17]) for (let i = 0; i < 6; i++) { const k = cast(x + Math.cos(i * 1.047) * d, y + Math.sin(i * 1.047) * d); if (k && k.type && !['monitor_focus', 'tablet_draw', 'project_browse'].includes(k.type)) return k; }
    return h;
  }
  const plane = new T.Plane(new T.Vector3(0, 1, 0), 0), hitP = new T.Vector3();
  const onPlane = (x, y, h) => { const r = canvas.getBoundingClientRect(); ndc.set((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2); ray.setFromCamera(ndc, rig.cam); plane.constant = -h; return ray.ray.intersectPlane(plane, hitP); };

  /* ---------- props, stylus ---------- */
  const phys = createPhysics(nodes, man.colliders), pen = nodes.Prop_Pencil, padMesh = nodes.Tablet_Screen;
  const penHome = pen && { p: pen.position.clone(), q: pen.quaternion.clone() }, penGoal = { p: new T.Vector3(), q: new T.Quaternion(), active: false, back: 0 }, WRITE = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(.52, .72, .46).normalize());
  let last = null, drawn = false; const inv = new T.Matrix4(), lp = new T.Vector3(); const PW = .154, PH = .108;
  const padUV = w => { lp.copy(w).applyMatrix4(inv.copy(padMesh.matrixWorld).invert()); return [(lp.x / PW * .5 + .5) * 1024, (lp.z / PH * .5 + .5) * 718]; };
  function stroke(w, down) {
    const [x, y] = padUV(w), ok = x > 0 && y > 0 && x < 1024 && y < 718;
    if (down && ok) { pg.strokeStyle = pg.fillStyle = 'rgba(255,226,186,.95)'; pg.lineWidth = 3.6; pg.lineCap = pg.lineJoin = 'round'; pg.beginPath(); if (last) { pg.moveTo(last[0], last[1]); pg.lineTo(x, y); pg.stroke(); } else { pg.arc(x, y, 1.8, 0, 7); pg.fill(); } last = [x, y]; padDirty = drawn = true; } else last = null;
    return ok;
  }

  /* ---------- hover ---------- */
  let hot = null; const swapped = new Map(), hv = { a: 0 };
  function setHot(node, scope) {
    if (hot === node) return; swapped.forEach((m, o) => { o.material = m; }); swapped.clear(); hot = node; hv.a = 0;
    if (!node) return; const list = scope || node; list.traverse(o => { if (o.isMesh && hoverOf.has(o.material)) { swapped.set(o, o.material); o.material = hoverOf.get(o.material); } });
  }

  /* ---------- pointer ---------- */
  let ptr = { x: 0, y: 0, inside: false }, down = null, moved = 0, wobble = null, lastIn = 0, lastDrop = 0; const live = () => { lastIn = performance.now(); };
  const typeOf = h => (h && h.type === 'monitor_focus' && state.get('cameraMode') === 'monitor' ? null : h && h.type);
  function hover(x, y) {
    const h = pick(x, y, false); let t = typeOf(h), zone = null;
    if (t === 'project_browse' && state.get('monitorPower')) { zone = crt.zone(h.uv); if (zone) t = zone; }
    crt.setHover(zone);
    if (h && h.type === 'fluid_interaction' && !down) { const l = nodes.Fluid_Root.worldToLocal(h.point.clone()); if (wobble && Math.hypot(l.x - wobble.x, l.y - wobble.y) > .0035) fluid.poke(clamp(l.x / .0388, -.85, .85), clamp(l.z / .0388, -.85, .85), FLUID.clickAmp * .20); wobble = l; } else wobble = null;
    setHot(t && t !== 'project_browse' && !zone ? h.node : null, t === 'lamp_toggle' ? nodes.Lamp_Shade_Pivot : null);
    if (t === 'material_wireframe') loadWires();
    if (t === 'project_browse' && state.get('cameraMode') === 'monitor') t = null;
    on.hint(t ? HINTS[t] : null, x, y, t);
    return h;
  }
  const H = {
    down(e) {
      if (e.button) return; live(); const h = pick(e.clientX, e.clientY, e.pointerType !== 'mouse'); moved = 0;
      if (!h || !h.type) { down = { miss: true }; return; }
      down = { h, x: e.clientX, y: e.clientY, id: e.pointerId, kind: 'click', px: e.clientX };
      const u = h.node.userData;
      if (h.type === 'lamp_dimmer') { down.kind = 'dial'; down.v = state.get('lampPower') ? state.get('lampLevel') : 0; }
      else if (h.type === 'demo_rotate') down.kind = 'spin';
      else if (padMesh && (h.type === 'tablet_draw' || h.node === pen)) { down.kind = 'draw'; }
      else if (u.draggable) { down.kind = 'drag'; down.p = phys.get(h.node.name); down.plane = h.point.y; down.off = down.p && h.node.position.clone().sub(h.point); }
      if (h.type === 'fluid_interaction') { const l = nodes.Fluid_Root.worldToLocal(h.point.clone()); fluid.poke(clamp(l.x / .0388, -.8, .8), clamp(l.z / .0388, -.8, .8)); sound.drop(); }
      if (down.kind !== 'click') { try { canvas.setPointerCapture(e.pointerId); } catch {} }
      if (down.kind === 'draw' && e.pointerType === 'mouse') { drawAt(e, true); }
      invalidate();
    },
    move(e) {
      live(); const r = canvas.getBoundingClientRect(); ptr.x = e.clientX; ptr.y = e.clientY; ptr.inside = true;
      if (e.pointerType === 'mouse') rig.point(clamp((e.clientX - r.left) / r.width * 2 - 1, -1, 1), clamp(1 - (e.clientY - r.top) / r.height * 2, -1, 1));
      if (!down || down.miss) return; moved = Math.max(moved, Math.hypot(e.clientX - down.x, e.clientY - down.y)); const dx = e.clientX - down.px; down.px = e.clientX;
      if (moved < 5) return; on.hint(null);
      if (down.kind === 'dial') { down.v = clamp(down.v + dx * .0055, 0, 1.25); state.set('lampLevel', Math.max(.02, down.v)); state.set('lampPower', down.v > .02); if (nodes.Dial_Knob) { nodes.Dial_Knob.rotation.y -= dx * .011; } }
      else if (down.kind === 'spin') { spin.held = true; demo.rotation.y += dx * .012; spin.v = dx * .5; }
      else if (down.kind === 'draw') drawAt(e, true);
      else if (down.kind === 'drag' && down.p) { if (!down.p.held) phys.grab(down.p); const p = onPlane(e.clientX, e.clientY, down.plane); if (p) { down.p.target.set(p.x + down.off.x, 0, p.z + down.off.z); } on.dragging(true); }
      invalidate();
    },
    up(e) {
      live(); const d = down; down = null; spin.held = false; if (!d) return;
      if (d.miss) { if (moved < 5) on.miss(); return; }
      if (d.kind === 'draw') { last = null; penGoal.back = performance.now() + 900; if (moved >= 5 || e.type === 'pointercancel') { on.changed(true); return; } }
      if (d.kind === 'drag' && d.p && d.p.held) { phys.release(d.p); sound.thud(); on.dragging(false); on.changed(true); return; }
      if (moved >= 6 || e.type === 'pointercancel') return;
      let t = d.h.type; if (t === 'project_browse' && state.get('monitorPower')) { const z = crt.zone(d.h.uv); if (z) return actions[z]('screen'); }
      if (t === 'monitor_focus' && state.get('cameraMode') === 'monitor') return; actions[t]?.();
      invalidate();
    },
    leave() { ptr.inside = false; rig.point(0, 0); crt.setHover(null); setHot(null); on.hint(null); },
  };
  function drawAt(e, ink) {
    const y = padMesh.getWorldPosition(new T.Vector3()).y, p = onPlane(e.clientX, e.clientY, y); if (!p) return; p.x = clamp(p.x, -.8, .85); p.z = clamp(p.z, -.32, .37);
    const over = stroke(p, ink && penGoal.active && pen.position.distanceTo(penGoal.p) < .05); penGoal.p.copy(p); penGoal.p.y = y + (over ? .0006 : .012); penGoal.q.copy(WRITE); penGoal.active = true; penGoal.back = Infinity;
  }
  canvas.addEventListener('pointerdown', H.down); addEventListener('pointermove', H.move, { passive: true }); addEventListener('pointerup', H.up); addEventListener('pointercancel', H.up); host.addEventListener('pointerleave', H.leave);

  /* ---------- layout ---------- */
  const homeT = {}; for (const n in PORTRAIT) if (n !== 'hide' && nodes[n]) homeT[n] = { p: nodes[n].position.clone(), q: nodes[n].quaternion.clone() };
  let W = 0, HH = 0, scale = 1, wasPortrait = null;
  function resize() {
    const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; W = w; HH = h; rig.resize(w, h);
    const dpr = Math.min(devicePixelRatio || 1, q.dpr, Math.sqrt(q.maxPixels / (w * h))) * scale; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); pipe.size(canvas.width, canvas.height);
    if (rig.portrait !== wasPortrait) {
      wasPortrait = rig.portrait;
      for (const n in homeT) { const o = nodes[n], c = PORTRAIT[n]; if (wasPortrait) { o.position.set(...c.p); o.rotation.set(0, c.ry * Math.PI / 180, 0); } else { o.position.copy(homeT[n].p); o.quaternion.copy(homeT[n].q); } }
      for (const n of PORTRAIT.hide) if (nodes[n]) nodes[n].visible = !wasPortrait;
      gltf.scene.updateMatrixWorld(true); touchShadows();
    }
    invalidate();
  }

  /* ---------- frame ---------- */
  let running = false, raf = 0, prev = 0, time = 0, frames = 0, slow = 0, acc = 0, cnt = 0, disposed = false; const fc = new T.Vector3(), aL = new T.Vector3(), stats = { fps: 0, ms: 0 };
  function invalidate() { need = 2; } function touchShadows() { light.invalidate(); desk.invalidate(); need = 2; }
  const autoQ = { on: true };
  function frame(now) {
    raf = requestAnimationFrame(frame); const real = (now - prev) / 1000; prev = now; const dt = Math.min(.05, real); frames++;
    const idle = now - lastIn > 2500 && !tw.busy && !down && Math.abs(spin.v) < .05 && fluid.energy < .0002;
    if (reduced) { if (need <= 0 && !tw.busy && !down && idle) return; } else if (idle && frames % 2) { acc = 0; cnt = 0; return; }                    // 30 fps while nobody touches anything
    step(idle && !reduced ? Math.min(.05, dt * 2) : dt); need--;
    if (!idle && real < .25) { acc += real; if (++cnt >= 50) { const ms = acc / cnt * 1000; stats.ms = ms; stats.fps = 1000 / ms; if (autoQ.on && ms > 24 && scale > .55) { scale *= .82; resize(); } acc = 0; cnt = 0; } }
  }
  function step(dt) {
    time += dt; U.uTime.value = reduced ? 0 : time; tw.step(dt);
    if (ptr.inside && !down && !touch) hover(ptr.x, ptr.y);
    hv.a = damp(hv.a, hot ? .5 : 0, 12, dt); hoverOf.forEach(m => { m.userData.own.uHover.value = hv.a; });
    // filament: warms up slower than it cools down
    const goal = aim(); lamp.v = damp(lamp.v, goal, first || reduced ? 60 : goal > lamp.v ? 6.5 : 10, dt); if (Math.abs(lamp.v - goal) > .003) need = 2; U.uLamp.value = lamp.v * lamp.v * .35 + lamp.v * .65;
    const f = clamp(U.uLamp.value, 0, 1.4), warm = clamp(lamp.v * 1.4, 0, 1); glow.bulb?.color.setRGB(LIGHT.bulb[0] * f + .02, LIGHT.bulb[1] * f * (.55 + .45 * warm) + .018, LIGHT.bulb[2] * f * (.3 + .7 * warm) + .016);
    const pw = state.get('monitorPower') ? 1 : 0; scrPower = damp(scrPower, pw, 14, dt); U.uScr.value = LIGHT.screenLevel; glow.CRT_PowerLED?.color.setRGB(...LIGHT.glow.map(c => c * (.03 + .97 * scrPower)));
    if (demo && Math.abs(spin.v) > .002) { if (!spin.held) { demo.rotation.y += spin.v * dt; spin.v *= Math.exp(-2.1 * dt); } if (need < 1) need = 1; }
    if (phys.update(dt)) { touchShadows(); const p = phys.get('Fluid_Root'); if (p) { aL.copy(p.acc).applyQuaternion(nodes.Fluid_Root.quaternion.clone().invert()); fluid.slosh(aL.x, aL.z); } } else fluid.slosh(0, 0);
    if (penGoal.active) {
      const back = performance.now() > penGoal.back, gp = back ? penHome.p : penGoal.p, gq = back ? penHome.q : penGoal.q; pen.position.lerp(gp, 1 - Math.exp(-(back ? 7 : 26) * dt)); pen.quaternion.slerp(gq, 1 - Math.exp(-(back ? 7 : 16) * dt)); touchShadows();
      if (back && pen.position.distanceToSquared(gp) < 1e-8) { pen.position.copy(gp); pen.quaternion.copy(gq); penGoal.active = false; }
    }
    if (padDirty) { padTex.needsUpdate = true; padDirty = false; }
    if (rig.update(dt)) need = 2;
    scene.updateMatrixWorld(); renderer.info.reset(); crt.compose(); light.renderShadows(scene, movable, statics0); desk.update(nodes);
    if (nodes.Fluid_Glass && nodes.Fluid_Root.visible) { fluid.update(nodes.Fluid_Root, rig.cam, dt); fc.set(0, .043, 0).applyMatrix4(nodes.Fluid_Root.matrixWorld); pipe.refraction(scene, rig.cam, fc, .135, [nodes.Fluid_Glass], canvas.width, canvas.height); }
    pipe.render(scene, rig.cam, reduced ? 0 : time);
  }

  function setFocus(v, done) { const a = rig.focus; tw.run(reduced ? 0 : 1100, e => { rig.focus = a + (v - a) * e; }, { easing: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, done }); invalidate(); }
  resize(); const ro = new ResizeObserver(resize); ro.observe(host);
  await renderer.compileAsync?.(scene, rig.cam).catch(() => {});
  for (let i = 0; i < 3; i++) step(.05);
  first = false;

  return {
    renderer, scene, nodes, state, deskBuf: desk, loadWires, crt, fluid, light, pipe, rig, phys, actions, stats, tw, step, resize, autoQ, touchShadows, setFocus, lamp,
    get info() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, size: [canvas.width, canvas.height], scale, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries }; },
    start() { if (running || disposed) return; running = true; prev = performance.now(); raf = requestAnimationFrame(frame); }, stop() { running = false; cancelAnimationFrame(raf); },
    reset() { phys.reset(); padBase(); padDirty = true; drawn = false; penGoal.back = 0; if (demo) spin.v = 0; fluid.poke(0, 0); lastIn = performance.now(); state.set('materialMode', 'render'); state.set('lampLevel', 1); state.set('lampPower', true); state.set('monitorPower', true); on.changed(false); invalidate(); },
    dispose() { disposed = true; this.stop(); ro.disconnect(); canvas.removeEventListener('pointerdown', H.down); removeEventListener('pointermove', H.move); removeEventListener('pointerup', H.up); removeEventListener('pointercancel', H.up); host.removeEventListener('pointerleave', H.leave); scene.traverse(o => { o.geometry?.dispose(); }); [crt, fluid, light, pipe, desk].forEach(x => x.dispose()); renderer.dispose(); },
  };
}
