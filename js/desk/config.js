/* ============================================================
   The Artist's Desk — every tunable in one place
   ============================================================ */
export const ASSETS = new URL('../../assets/workstation/', import.meta.url).href;

// Projects on the monitor. `img` picks the frame that reads best on a small CRT; ids come from js/data.js.
export const FEATURED = [
  { id: 'long-basin', img: 'p23_003' },
  { id: 'lunas-bedroom', img: 'p32_001' },
  { id: 'reze-cafe', img: 'p37_003' },
  { id: 'spa-lounge', img: 'p1_016' },
  { id: 'blossom-spheres', img: 'p20_004' },
  { id: 'pine-house', img: 'p34_003' },
  { id: 'neon-katana', img: 'p28_003' },
  { id: 'mechanical-timer', img: 'p33_002' },
];

export const LOOK = { exposure: 1.32, contrast: 1.16, saturation: 1.12, vignette: .20, grain: .018, bloom: .26, bloomThreshold: 1.0 };

export const LIGHT = {
  ambient: [.965, .965, 1.0], ambientLevel: 1.0,
  lamp: [1.0, .56, .265], lampIntensity: .285, lampSpread: .4,          // fitted to the Cycles bake
  bounce: [1.0, .56, .27],
  enamel: 2.7, bulb: [16, 8.6, 3.4],
  glow: [6.2, 2.45, .62], icon: [2.6, 2.05, 1.45], led: [6.5, 3.1, 1.05], ledOff: [.115, .085, .060], labelOff: [.33, .27, .21],
  screenLevel: 1.0,
};

export const CRT = {
  brightness: 1.55, contrast: 1.06, scanlines: 150, scanline: .10, rgbShift: .9, mask: .10, barrel: .035, vignette: .42,
  flicker: .012, bloomLift: .10, switchMs: 300, powerOffMs: 420, powerOnMs: 620, res: [1024, 768],
};

export const CAMERA = { yaw: 4.2, pitch: 1.9, ease: 3.2, focusMs: 1100 };

export const FLUID = { n: 40, speed: .62, damping: .55, clickAmp: .0052, clickRadius: .008, slosh: .020, idle: .00012, maxHeight: .0085, level: .056 };

export const DRAG = { lift: .022, stiffness: 14, tilt: .55, bounds: { x: [-.84, .92], z: [-.34, .36] } };

// Portrait phones: the wide composition cannot fit, so the control panels come round to the front of the monitor.
export const PORTRAIT = {
  Panel_Root: { p: [.020, .75, .262], ry: 4 }, PanelMode_Root: { p: [.262, .75, .285], ry: -14 }, Dial_Root: { p: [-.190, .75, .235], ry: 0 },
  hide: ['Tablet_Root', 'Prop_Pencil', 'Prop_Mug', 'Prop_Notebook', 'Contact_Root'],
};

export const QUALITY = {
  high: { dpr: 2, maxPixels: 3.9e6, msaa: 4, bloom: true, refract: 420, shadow: 1536, taps: 12, mobileAssets: false },
  medium: { dpr: 1.5, maxPixels: 2.2e6, msaa: 4, bloom: true, refract: 300, shadow: 1024, taps: 10, mobileAssets: false },
  low: { dpr: 1.25, maxPixels: 1.1e6, msaa: 2, bloom: false, refract: 220, shadow: 768, taps: 6, mobileAssets: true },
};

export const HINTS = {
  project_browse: 'Browse projects', monitor_focus: 'Browse projects', monitor_power: 'Power', project_previous: 'Previous project', project_next: 'Next project', project_open: 'Open project',
  lamp_toggle: 'Toggle light', lamp_dimmer: 'Dim the lamp', fluid_interaction: 'Touch the water', demo_rotate: 'Turn it around',
  material_render: 'Render', material_clay: 'Clay', material_wireframe: 'Wireframe', tablet_draw: 'Sketch something', contact_open: 'Say hello', draggable: 'Move it',
};
