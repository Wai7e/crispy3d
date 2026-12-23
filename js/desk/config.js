/* ============================================================
   The Artist's Desk — every tunable in one place
   ============================================================ */
export const ASSETS = new URL('../../assets/workstation/', import.meta.url).href;
export const VER = new URL(import.meta.url).search;                                 // ?v=.. from the import map in index.html, passed on to models and textures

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
  // amb: the light of the window, 1 = as baked (rainy day). lamp: how much of the lamp the eye still sees; mirror: how bright the window is in glossy things; out: brightness of the picture outside; glint: sparkle of the drops
  day: { amb: [1.45, 1.46, 1.50], lamp: .55, mirror: 3.8, out: 2.3, glint: .62 },
  night: { amb: [.92, 1.12, 1.50], lamp: 1.45, mirror: 1.5, out: 1.4, glint: 1.35 },
  lamp: [1.0, .56, .265], lampIntensity: .285, lampSpread: .4,          // fitted to the Cycles bake
  enamel: 2.7, bulb: [16, 8.6, 3.4],
  glow: [6.2, 2.45, .62], icon: [2.6, 2.05, 1.45], led: [6.5, 3.1, 1.05], ledOff: [.115, .085, .060], labelOff: [.33, .27, .21],
  screenLevel: 1.0,
};

export const CRT = {
  brightness: 1.55, contrast: 1.06, scanlines: 150, scanline: .10, rgbShift: .9, mask: .10, barrel: .035, vignette: .42,
  flicker: .012, bloomLift: .10, switchMs: 300, powerOffMs: 420, powerOnMs: 620, res: [1024, 768],
};

export const CAMERA = { yaw: 4.2, pitch: 1.9, ease: 3.2, focusMs: 1150, fountain: { yaw: -10, pitch: 15, minYaw: -12, maxYaw: 66, maxPitch: 40 }, window: { fov: 36, fovPhone: 58, back: .16, up: .13, x: .165 } };

// What is outside when the page opens: 'day' (rain in the mountains) or 'night' (thunderstorm over the river). A visitor's own choice lasts for the visit.
export const OUTSIDE = { start: 'day', fadeMs: 2200 };

// The wet window. flash* scale the lightning, cityLight is what the window adds to it all the time.
// rain: drops per second on the whole pane at a normal wind; runFrom: radius (m) a drop starts running at; shed: radius lost per metre; dry, fogBack, beadsBack: seconds
// views: see storm.look. rect: x, y, w, h of the view directions (tangents) seen through the pane; grows by itself when the camera sees more; night, day: zoom, shift x, shift y of the picture; wet: metres of pane; dir: directions of lightning; foc: blur of the view (0 = sharp)
export const STORM = { rain: 250, runFrom: .0025, shed: .0030, dry: .95, firstStrike: 5.5, every: [9, 18], sheet: [3, 7], flash: 1.5, bolt: 7, flashLight: .62, cityLight: [0, 0, 0], fogBack: 16, beadsBack: 7,
  views: {
    desktop: { rect: [-.17, -.22, .68, .44], night: [1.5, -.181, .038], day: [1.6, 0, .10], wet: [.10, .98], dir: [.24, .35, -.04, .15], foc: 1.15 },
    phone: { rect: [-.16, -.16, .56, .42], night: [1.5, .035, -.045], day: [1.6, -.06, .06], wet: [-.12, .62], dir: [-.02, .20], foc: 1.15 },
    close: { rect: [-.46, -.32, 1.12, .74], night: [1.2, -.100, .038], day: [1.3, .03, .08], wet: [.10, .98], dir: [-.04, .15], foc: 1.15 },                 // in the background of the other close-ups
    window: { rect: [-.48, -.37, 1.13, .76], night: [1, .30, .09], day: [1, 0, .04], wet: [-.16, .92], dir: [-.26, .28], foc: -.5 },
    windowPhone: { rect: [-.34, -.58, .68, 1.16], night: [.66, .20, .10], day: [.70, -.02, .05], wet: [-.16, .54], dir: [-.16, .18], foc: -.5 },
  } };

// Tabletop fountain. gravity is reduced on purpose: the jets read as a big fountain filmed from afar.
export const FOUNTAIN = {
  spacing: .00145, radius: .00150, thick: 1.15, gravity: 3.2, waveSpeed: .23, waveDamping: 1.15, impact: .00009, splash: .17, ball: [.0125, .022], programSeconds: 11, ledLevel: 1.15,
  leds: [{ name: 'Moonlight', c: [.50, .78, 1.10] }, { name: 'Amber', c: [1.25, .62, .20] }, { name: 'Aqua', c: [.10, 1.05, .92] }, { name: 'Rose', c: [1.25, .30, .52] }, { name: 'Violet', c: [.62, .36, 1.35] }],
};

export const CARD = {
  pose: [-.36, -.17, .045], spin: .0085, friction: 1.9, spring: 26, name: 'Boris K', role: 'Senior 3D Artist', mail: 'wvreprod@gmail.com', telegram: '@tentenii', channel: 't.me/crispy3xd',
};

export const TABLET = {
  size: [1400, 982], colors: ['#ffe2ba', '#ff8a5c', '#ff5470', '#7fd0ff', '#7ff0c4', '#f4f1ea'], sizes: [1.5, 60], size0: 5, maxOps: 600,
};

export const DRAG = { lift: .022, stiffness: 14, tilt: .55, bounds: { x: [-.86, .94], z: [-.36, .388] } };

// Portrait phones: the wide composition cannot fit, so the control panels come round to the front of the monitor.
export const PORTRAIT = {
  Panel_Root: { p: [.020, .75, .228], ry: 4 }, PanelMode_Root: { p: [.274, .75, .246], ry: -14 }, Dial_Root: { p: [-.190, .75, .225], ry: 0 }, Contact_Root: { p: [.112, .7503, .338], ry: -5 },
  hide: ['Tablet_Root', 'Prop_Pencil', 'Prop_Mug', 'Prop_Notebook'],
};

export const QUALITY = {
  high: { sharp: true, grain: true, idleFps: 62, dpr: 2, maxPixels: 3.9e6, msaa: 4, bloom: true, refract: 896, shadow: 1536, taps: 12, mobileAssets: false, storm: { view: 1536, near: 2560, rain: 2600, res: 1400, drops: 1100, streams: 10, beads: 1500, spray: 17000, tile: 2048 }, fountain: { count: 9000, res: 1408, blur: 13, passes: 2 } },
  medium: { grain: true, idleFps: 60, start: .85, dpr: 1.5, maxPixels: 2.0e6, msaa: 4, bloom: true, refract: 420, shadow: 1024, taps: 9, mobileAssets: false, storm: { view: 1024, near: 1600, rain: 1400, res: 1024, drops: 760, streams: 8, beads: 1500, spray: 17000, tile: 1024 }, fountain: { count: 5200, res: 768, blur: 8, passes: 2 } },
  low: { idleFps: 31, start: .7, lite: true, dpr: 1.25, maxPixels: 1.0e6, msaa: 2, bloom: false, refract: 256, shadow: 768, taps: 6, mobileAssets: true, storm: { view: 640, near: 896, rain: 520, res: 704, drops: 380, streams: 5, beads: 1200, spray: 11000, tile: 768 }, fountain: { count: 2600, res: 448, blur: 4, passes: 1 } },
};

export const HINTS = {
  project_browse: 'Browse projects', monitor_focus: 'Browse projects', monitor_power: 'Power', project_previous: 'Previous project', project_next: 'Next project', project_open: 'Open project',
  lamp_toggle: 'Toggle light', lamp_dimmer: 'Dim the lamp', fountain_focus: 'Play with the water', window_focus: 'Look out of the window', window_storm: 'Call the lightning', window_knock: 'Knock on the glass', demo_rotate: 'Turn it around',
  material_render: 'Render', material_clay: 'Clay', material_wireframe: 'Wireframe', tablet_focus: 'Sketch something', tablet_draw: 'Sketch something', card_focus: 'Take the card', draggable: 'Move it',
  tablet_brush: 'Brush', tablet_eraser: 'Eraser', tablet_color: 'Next colour', tablet_undo: 'Undo', tablet_clear: 'Clear', tablet_send: 'Show it on the monitor', tablet_save: 'Save as PNG', tablet_size: 'Turn for brush size',
  card_dial: 'Turn it, press it', card_roller: 'Roll it', card_switch: 'Light', card_capsule: 'Shake it', contact_open: 'Start a project',
};
