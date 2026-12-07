// three.js rendering: a floating island with the puzzle board on it, seen through a
// camera you can rotate, tilt, zoom and pan. Pump, taps, obstacles, glass pipes,
// the water flow animation, hazards and all effects live here.
import * as THREE from '../vendor/three.module.min.js';
import { RoundedBoxGeometry } from '../vendor/RoundedBoxGeometry.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { DX, DY, opp, TYPES } from './pipes.js';

const PIPE_Y = 0.26;
const GLASS_R = 0.16;
const WATER_R = 0.1;
const HUMP = 0.26;   // crossover bridge height
const STEP = 0.17;   // seconds for water to cross one tile
const SEA_Y = -1.5;

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clamp01 = (t) => clamp(t, 0, 1);
const easeOutBack = (t) => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rand = (a, b) => a + Math.random() * (b - a);

/** Path inside one tile from side a to side b (-1 = tile centre), in tile-local XZ. */
class SegCurve extends THREE.Curve {
  constructor(a, b, hump = 0) {
    super();
    this.hump = hump;
    const pt = (s) => (s < 0 ? [0, 0] : [DX[s] * 0.5, DY[s] * 0.5]);
    [this.sx, this.sz] = pt(a);
    [this.ex, this.ez] = pt(b);
    this.line = a < 0 || b < 0 || a === opp(b);
    if (!this.line) {
      this.cx = (DX[a] + DX[b]) * 0.5; this.cz = (DY[a] + DY[b]) * 0.5;
      this.a0 = Math.atan2(this.sz - this.cz, this.sx - this.cx);
      const a1 = Math.atan2(this.ez - this.cz, this.ex - this.cx);
      let d = a1 - this.a0;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.a1 = this.a0 + d;
    }
  }
  getPoint(t, target = new THREE.Vector3()) {
    const y = PIPE_Y + this.hump * Math.pow(Math.sin(Math.PI * t), 2);
    if (this.line) return target.set(lerp(this.sx, this.ex, t), y, lerp(this.sz, this.ez, t));
    const ang = lerp(this.a0, this.a1, t);
    return target.set(this.cx + 0.5 * Math.cos(ang), y, this.cz + 0.5 * Math.sin(ang));
  }
}

// ---------- procedural textures ----------
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const TEX = {
  outline: () => canvasTex(128, 128, (g) => {
    g.strokeStyle = '#fff'; g.lineWidth = 9;
    g.beginPath(); g.roundRect(7, 7, 114, 114, 22); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill();
  }),
  arrow: () => canvasTex(128, 128, (g) => {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const [y, a] of [[80, 0.5], [48, 1]]) {
      g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 15;
      g.beginPath(); g.moveTo(30, y + 24); g.lineTo(64, y - 6); g.lineTo(98, y + 24); g.stroke();
    }
  }),
  grass: () => canvasTex(256, 256, (g, s) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, s, s);
    let seed = 7;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 1100; i++) {
      const x = r() * s, y = r() * s, l = 3 + r() * 7;
      g.strokeStyle = r() < 0.5 ? 'rgba(30,80,15,0.22)' : 'rgba(255,255,210,0.25)';
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - l); g.stroke();
    }
  }),
  gauge: () => canvasTex(128, 128, (g, s) => {
    g.fillStyle = '#f7f7f2'; g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#333'; g.lineWidth = 6; g.stroke();
    g.lineWidth = 4;
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI * 0.75 + (i / 8) * Math.PI * 1.5;
      g.strokeStyle = i > 6 ? '#d33' : '#333';
      g.beginPath(); g.moveTo(s / 2 + Math.cos(a) * 40, s / 2 + Math.sin(a) * 40); g.lineTo(s / 2 + Math.cos(a) * 52, s / 2 + Math.sin(a) * 52); g.stroke();
    }
  }),
  hazard: () => canvasTex(128, 128, (g, s) => {
    g.fillStyle = '#2b2f36'; g.fillRect(0, 0, s, s);
    g.save();
    g.beginPath(); g.rect(0, 0, s, s); g.rect(16, 16, s - 32, s - 32); g.clip('evenodd');
    for (let i = -s; i < s * 2; i += 24) {
      g.fillStyle = '#ffcc00'; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 12, 0); g.lineTo(i + 12 - s, s); g.lineTo(i - s, s); g.fill();
    }
    g.restore();
  }),
  sign: () => canvasTex(128, 128, (g) => {
    g.fillStyle = '#ffcc00'; g.strokeStyle = '#111'; g.lineWidth = 8; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(64, 10); g.lineTo(120, 112); g.lineTo(8, 112); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#111';
    g.beginPath(); g.moveTo(70, 38); g.lineTo(48, 78); g.lineTo(62, 78); g.lineTo(56, 102); g.lineTo(82, 64); g.lineTo(67, 64); g.lineTo(76, 38); g.closePath(); g.fill();
  }),
  glow: () => canvasTex(64, 64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }),
  ring: () => canvasTex(128, 128, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, s * 0.28, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }),
  flow: () => {
    const t = canvasTex(128, 16, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, '#0b5fe0'); gr.addColorStop(0.45, '#2f95ff'); gr.addColorStop(0.55, '#8fd0ff'); gr.addColorStop(0.65, '#2f95ff'); gr.addColorStop(1, '#0b5fe0');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
    return t;
  },
};

// Animated sea around the island (simple waves + foam at the shore).
const SEA_VERT = `
  uniform float uTime;
  varying vec3 vPos;
  void main() {
    vec3 p = position;
    float w = sin(p.x * 0.35 + uTime * 1.1) * 0.12 + sin(p.y * 0.42 - uTime * 0.9) * 0.1 + sin((p.x + p.y) * 0.9 + uTime * 1.7) * 0.04;
    p.z += w;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const SEA_FRAG = `
  uniform float uTime;
  uniform vec2 uHalf;
  varying vec3 vPos;
  void main() {
    float r = length(vPos.xz);
    vec2 q = abs(vPos.xz) - uHalf;
    float shore = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    vec3 deep = vec3(0.05, 0.36, 0.66);
    vec3 shallow = vec3(0.16, 0.72, 0.80);
    vec3 col = mix(shallow, deep, smoothstep(0.0, 6.0, shore));
    float sparkle = pow(max(0.0, sin(vPos.x * 1.7 + vPos.z * 0.6 + uTime * 1.3) * sin(vPos.z * 1.9 - vPos.x * 0.4 - uTime * 1.1)), 30.0);
    col += sparkle * 0.18;
    float band = smoothstep(0.7, 0.0, shore) + smoothstep(0.25, 0.0, abs(shore - 0.9 - 0.25 * sin(uTime * 1.2)));
    float foam = band * (0.6 + 0.4 * sin(vPos.x * 6.0 + vPos.z * 5.0 + uTime * 2.0));
    col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foam, 0.0, 1.0) * 0.7);
    float a = 1.0 - smoothstep(16.0, 36.0, r);
    gl_FragColor = vec4(col, a);
  }`;

export class World {
  constructor(canvas, { hq = true } = {}) {
    this.canvas = canvas;
    this.hq = hq;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hq ? 2 : 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
    this.insets = { top: 0, bottom: 0, right: 0 };
    this.view = { az: 0, el: 1.0, zoom: 1, px: 0, pz: 0 };
    this.viewT = { ...this.view };
    this.viewDirty = true;

    scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x4d6a3a, 0.95));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.3);
    sun.position.set(-5, 11, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(hq ? 2048 : 1024, hq ? 2048 : 1024);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun, sun.target);
    this.sun = sun;

    this.tex = {};
    for (const k of Object.keys(TEX)) this.tex[k] = TEX[k]();

    const std = (o) => new THREE.MeshStandardMaterial(o);
    const add = (o) => new THREE.SpriteMaterial({ map: this.tex.glow, color: o.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.mats = {
      grass: std({ color: 0xffffff, map: this.tex.grass, roughness: 0.95 }),
      frame: std({ color: 0x9a6a3e, roughness: 0.7 }),
      bed: std({ color: 0x4a3220, roughness: 1 }),
      cliff: std({ color: 0x6b5442, roughness: 0.95, flatShading: true }),
      cliffDark: std({ color: 0x5b4a3b, roughness: 1, flatShading: true }),
      sand: std({ color: 0xd9b96e, roughness: 1 }),
      rock: std({ color: 0x9aa0a8, roughness: 0.85, flatShading: true }),
      rockDark: std({ color: 0x737a84, roughness: 0.9, flatShading: true }),
      moss: std({ color: 0x6aa84f, roughness: 0.9, flatShading: true }),
      crate: std({ color: 0xc58b4a, roughness: 0.8 }),
      crateDark: std({ color: 0x8a5a2b, roughness: 0.85 }),
      barrel: std({ color: 0x2f7d5b, roughness: 0.5, metalness: 0.3 }),
      barrelTop: std({ color: 0x3a9a70, roughness: 0.5, metalness: 0.3 }),
      bush: std({ color: 0x3f9a3a, roughness: 0.9, flatShading: true }),
      bushLight: std({ color: 0x5bbd45, roughness: 0.9, flatShading: true }),
      berry: std({ color: 0xe8413b, roughness: 0.4 }),
      plate: std({ color: 0x3e5873, roughness: 0.5, metalness: 0.25 }),
      plateFixed: std({ color: 0x2a3038, roughness: 0.45, metalness: 0.45 }),
      copper: std({ color: 0xd9813f, roughness: 0.28, metalness: 0.9 }),
      steel: std({ color: 0xa6b1bd, roughness: 0.3, metalness: 0.9 }),
      chrome: std({ color: 0xe6edf3, roughness: 0.12, metalness: 1 }),
      darkSteel: std({ color: 0x4b5562, roughness: 0.4, metalness: 0.7 }),
      transformer: std({ color: 0x6f7d73, roughness: 0.55, metalness: 0.5 }),
      insulator: std({ color: 0xf2efe6, roughness: 0.25 }),
      hazardTile: std({ map: this.tex.hazard, roughness: 0.7 }),
      sign: new THREE.MeshBasicMaterial({ map: this.tex.sign, transparent: true, side: THREE.DoubleSide }),
      bolt: std({ color: 0xf2c14e, roughness: 0.3, metalness: 0.8 }),
      glass: std({ color: 0xd8f1ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 0.6 }),
      glassLive: std({ color: 0x8fd8ff, emissive: 0x1a6fb5, emissiveIntensity: 0.45, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.36, depthWrite: false }),
      water: std({ color: 0xffffff, map: this.tex.flow, emissive: 0x0a3d9e, emissiveIntensity: 0.5, roughness: 0.25, metalness: 0, envMapIntensity: 0.3 }),
      waterDrop: std({ color: 0x3a9bff, emissive: 0x0a4fc0, emissiveIntensity: 0.5, roughness: 0.2 }),
      waterSurf: std({ color: 0x2d8bff, emissive: 0x0a4fc0, emissiveIntensity: 0.4, roughness: 0.1, transparent: true, opacity: 0.85 }),
      pumpBody: std({ color: 0x1f6fd6, roughness: 0.35, metalness: 0.45 }),
      pumpHousing: std({ color: 0xe0483d, roughness: 0.35, metalness: 0.4 }),
      ceramic: std({ color: 0xf6f8fb, roughness: 0.25, metalness: 0.05 }),
      red: std({ color: 0xe0423a, roughness: 0.4, metalness: 0.3 }),
      blueKnob: std({ color: 0x3a8dff, roughness: 0.4, metalness: 0.3 }),
      puddle: std({ color: 0x3aa9ff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.7 }),
      dust: std({ color: 0xc9b48c, roughness: 1 }),
      cloud: std({ color: 0xffffff, roughness: 1, emissive: 0xffffff, emissiveIntensity: 0.25, flatShading: true }),
      spark: add({ color: 0xffe680 }),
      sparkBlue: add({ color: 0x9fd8ff }),
      head: add({ color: 0x9fdcff }),
      sparkleMat: add({ color: 0xffffff }),
    };

    this.geo = {
      plate: new RoundedBoxGeometry(0.9, 0.05, 0.9, 2, 0.025),
      flange: new THREE.CylinderGeometry(0.195, 0.195, 0.07, 20),
      hub: new THREE.CylinderGeometry(0.21, 0.21, 0.3, 24),
      hubCap: new THREE.CylinderGeometry(0.15, 0.15, 0.04, 20),
      bolt: new THREE.SphereGeometry(0.03, 8, 6),
      rock: new THREE.IcosahedronGeometry(0.27, 0),
      bush: new THREE.IcosahedronGeometry(0.2, 1),
      drop: new THREE.SphereGeometry(0.035, 6, 4),
      dust: new THREE.IcosahedronGeometry(0.06, 0),
      tile: new RoundedBoxGeometry(0.95, 0.12, 0.95, 2, 0.04),
    };
    this.pieceGeoCache = new Map();

    this.envGroup = new THREE.Group();
    this.board = new THREE.Group();
    this.pieceLayer = new THREE.Group();
    this.waterLayer = new THREE.Group();
    this.fxLayer = new THREE.Group();
    scene.add(this.envGroup, this.board, this.pieceLayer, this.waterLayer, this.fxLayer);

    const mkMarker = (color) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tex.outline, transparent: true, depthWrite: false, color }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 3;
      scene.add(m);
      return m;
    };
    this.hover = mkMarker(0xffffff);
    this.selMarker = mkMarker(0xffd23f);

    this.ghost = null; this.ghostKey = '';
    this.anims = [];
    this.particles = [];
    this.water = null;
    this.level = null;
    this.taps = [];
    this.arrows = [];
    this.hazards = [];
    this.blockers = []; // animated obstacles (windmills, gears, crabs...)
    this.pumps = [];
    this.heads = [];
    this.clock = new THREE.Clock();
    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.shakeT = 0;
    this.pumpOn = false;
    this.onSpark = null;

    this.buildEnvironment();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    renderer.setAnimationLoop(() => this.frame());
  }

  // ---------- environment ----------
  buildEnvironment() {
    const seaGeo = new THREE.PlaneGeometry(90, 90, 90, 90);
    this.lakeU = { uTime: { value: 0 } };
    this.mats.lake = new THREE.ShaderMaterial({
      uniforms: this.lakeU,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform float uTime; varying vec3 vW; void main(){ float r = sin(vW.x * 5.0 + uTime * 1.6) * 0.5 + sin(vW.z * 6.5 - uTime * 1.2) * 0.5 + sin((vW.x + vW.z) * 9.0 + uTime * 2.2) * 0.35; vec3 deep = vec3(0.05, 0.30, 0.62); vec3 lite = vec3(0.26, 0.66, 0.92); vec3 c = mix(deep, lite, smoothstep(-0.9, 1.2, r)); c += vec3(1.0) * smoothstep(1.0, 1.25, r) * 0.3; gl_FragColor = vec4(c, 1.0); }',
    });
    this.seaMat = new THREE.ShaderMaterial({
      vertexShader: SEA_VERT, fragmentShader: SEA_FRAG, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uHalf: { value: new THREE.Vector2(5, 5) } },
    });
    const sea = new THREE.Mesh(seaGeo, this.seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = SEA_Y;
    sea.renderOrder = -1;
    this.envGroup.add(sea);

    // Clouds
    this.clouds = new THREE.Group();
    const cg = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Group();
      const n = 3 + Math.floor(Math.random() * 3);
      for (let k = 0; k < n; k++) {
        const p = new THREE.Mesh(cg, this.mats.cloud);
        p.scale.set(rand(1, 1.8), rand(0.7, 1.1), rand(0.9, 1.4));
        p.position.set(k * 1.3 - n * 0.6, rand(-0.2, 0.3), rand(-0.4, 0.4));
        c.add(p);
      }
      const a = (i / 9) * Math.PI * 2 + rand(-0.3, 0.3), r = rand(16, 26);
      c.position.set(Math.cos(a) * r, rand(3, 8), Math.sin(a) * r);
      c.rotation.y = rand(0, Math.PI);
      this.clouds.add(c);
    }
    this.envGroup.add(this.clouds);

    // Floating sparkles
    this.sparkles = [];
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(this.mats.sparkleMat);
      s.scale.setScalar(0.1);
      this.resetSparkle(s, true);
      this.envGroup.add(s);
      this.sparkles.push(s);
    }
  }

  resetSparkle(s, initial) {
    const w = this.level ? this.level.w : 8, h = this.level ? this.level.h : 8;
    s.position.set(rand(-w / 2 - 2, w / 2 + 2), initial ? rand(-1, 3) : -1.2, rand(-h / 2 - 2, h / 2 + 2));
    s.userData.v = rand(0.15, 0.4);
    s.userData.ph = rand(0, 6);
  }

  // ---------- camera / view ----------
  setInsets(top, bottom, right = 0) {
    this.insets = { top, bottom, right };
    this.resize();
  }
  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.viewDirty = true;
    this.applyView();
  }
  defaultElevation() { return window.innerWidth < window.innerHeight ? 1.02 : 0.88; }
  resetView(animated = true) {
    Object.assign(this.viewT, { az: Math.round(this.viewT.az / (Math.PI * 2)) * Math.PI * 2, el: this.defaultElevation(), zoom: 1, px: 0, pz: 0 });
    if (!animated) Object.assign(this.view, this.viewT);
    this.viewDirty = true;
  }
  orbit(dAz, dEl) {
    this.viewT.az += dAz;
    this.viewT.el = clamp(this.viewT.el + dEl, 0.5, 1.45);
    this.viewDirty = true;
  }
  rotateStep(sign) {
    this.viewT.az = Math.round((this.viewT.az + sign * Math.PI / 4) / (Math.PI / 4)) * (Math.PI / 4);
    this.viewDirty = true;
  }
  zoomBy(f) {
    this.viewT.zoom = clamp(this.viewT.zoom * f, 0.75, 2.8);
    this.viewDirty = true;
  }
  panBy(dx, dy) {
    const H = window.innerHeight;
    const d = this.camera.position.distanceTo(this.lookTarget || new THREE.Vector3());
    const wpp = (2 * d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / H;
    const az = this.view.az;
    const rx = Math.cos(az), rz = -Math.sin(az);         // screen right on the ground
    const fx = -Math.sin(az), fz = -Math.cos(az);        // screen up on the ground
    const k = wpp, kf = wpp / Math.max(0.5, Math.sin(this.view.el));
    this.viewT.px -= rx * dx * k - fx * dy * kf;
    this.viewT.pz -= rz * dx * k - fz * dy * kf;
    const l = this.level;
    if (l) { this.viewT.px = clamp(this.viewT.px, -l.w / 2, l.w / 2); this.viewT.pz = clamp(this.viewT.pz, -l.h / 2, l.h / 2); }
    this.viewDirty = true;
  }

  /** Place the camera for the current view: fit the board into the free screen area, then apply zoom and pan. */
  applyView() {
    const W = window.innerWidth, H = window.innerHeight;
    const cam = this.camera;
    const top = Math.min(this.insets.top, H * 0.3), bottom = Math.min(this.insets.bottom, H * 0.45);
    const avail = Math.max(120, H - top - bottom);
    const c = top + avail / 2;
    const F = 2 * Math.max(c, H - c);
    const r = Math.min(this.insets.right || 0, W * 0.45);
    const FW = W + r;
    cam.setViewOffset(FW, F, r, F / 2 - c, W, H);
    cam.aspect = FW / F;

    const { az, el, zoom, px, pz } = this.view;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const bw = (this.level ? this.level.w : 8) + 0.8, bh = (this.level ? this.level.h : 8) + 0.8;
    const corners = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [-0.2, 0.9]) corners.push(new THREE.Vector3(sx * bw / 2, y, sz * bh / 2));
    const mx = Math.min(10, W * 0.02), my = 4;
    const v = new THREE.Vector3(), origin = new THREE.Vector3();
    let lo = 2, hi = 150;
    for (let i = 0; i < 26; i++) {
      const d = (lo + hi) / 2;
      cam.position.copy(dir).multiplyScalar(d);
      cam.lookAt(origin);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
      let ok = true;
      for (const p of corners) {
        v.copy(p).project(cam);
        const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
        if (sx < mx || sx > W - mx - r || sy < top + my || sy > H - bottom - my) { ok = false; break; }
      }
      if (ok) hi = d; else lo = d;
    }
    this.lookTarget = new THREE.Vector3(px, 0, pz);
    cam.position.copy(dir).multiplyScalar(hi / zoom).add(this.lookTarget);
    cam.lookAt(this.lookTarget);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const s = Math.max(bw, bh) * 0.8;
    const sc = this.sun.shadow.camera;
    sc.left = -s; sc.right = s; sc.top = s; sc.bottom = -s; sc.near = 1; sc.far = 40;
    sc.updateProjectionMatrix();
  }

  stepView(dt) {
    const k = 1 - Math.exp(-dt * 10);
    let moving = this.viewDirty;
    for (const key of ['az', 'el', 'zoom', 'px', 'pz']) {
      const d = this.viewT[key] - this.view[key];
      if (Math.abs(d) > 1e-4) { this.view[key] += d * k; moving = true; } else this.view[key] = this.viewT[key];
    }
    if (moving) { this.applyView(); this.viewDirty = false; if (this.onView) this.onView(); }
  }

  cellPos(x, y, out = new THREE.Vector3()) {
    const l = this.level;
    return out.set(x - (l.w - 1) / 2, 0, y - (l.h - 1) / 2);
  }
  screenOf(x, y) {
    const v = this.cellPos(x, y).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }
  pickCell(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    if (!this.level || !this.raycaster.ray.intersectPlane(this.plane, p)) return { inside: false, x: -1, y: -1, point: p };
    const l = this.level;
    const x = Math.round(p.x + (l.w - 1) / 2), y = Math.round(p.z + (l.h - 1) / 2);
    return { x, y, inside: x >= 0 && y >= 0 && x < l.w && y < l.h, point: p };
  }

  // ---------- level ----------
  buildLevel(level) {
    const pending = this.anims;
    this.anims = [];
    for (const a of pending) { a.fn(1); a.done && a.done(); }
    this.anims = [];
    this.level = level;
    this.clearWater(true);
    for (const g of [this.board, this.pieceLayer, this.fxLayer]) while (g.children.length) g.remove(g.children[0]);
    this.particles = [];
    this.selMarker.visible = false;
    this.hover.visible = false;
    this.selected = null;
    this.taps = [];
    this.arrows = [];
    this.hazards = [];
    this.blockers = [];
    this.pumps = [];
    this.pumpOn = false;
    const { w, h } = level;
    this.seaMat.uniforms.uHalf.value.set(w / 2 + 0.75, h / 2 + 0.75);
    const kindAt = new Map(level.rocks.map(([x, y, k]) => [x + ',' + y, k || 'rock']));

    // Island: rugged cliff under the board, sandy shore at the waterline
    const cliffGeo = new THREE.CylinderGeometry(1, 0.62, 1, 14, 3);
    const pos = cliffGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < 0.49) { const j = 1 + (Math.sin(i * 12.989) * 0.5) * 0.12; pos.setX(i, pos.getX(i) * j); pos.setZ(i, pos.getZ(i) * j); }
    }
    cliffGeo.computeVertexNormals();
    const cliff = new THREE.Mesh(cliffGeo, this.mats.cliff);
    cliff.scale.set((w + 0.7) * 0.62, 2.2, (h + 0.7) * 0.62);
    cliff.position.y = -1.6;
    cliff.receiveShadow = true;
    const shore = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.15, 0.3, 28), this.mats.sand);
    shore.scale.set((w + 0.7) * 0.6, 1, (h + 0.7) * 0.6);
    shore.position.y = SEA_Y + 0.02;
    this.board.add(cliff, shore);
    // A few rocks sticking out of the water
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const r = new THREE.Mesh(this.geo.rock, this.mats.cliffDark);
      r.scale.setScalar(rand(1.2, 2.4));
      r.position.set(Math.cos(a) * (w * 0.62 + 1.6), SEA_Y + 0.05, Math.sin(a) * (h * 0.62 + 1.6));
      r.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
      this.board.add(r);
    }

    // Frame + soil bed
    const frame = new THREE.Mesh(new RoundedBoxGeometry(w + 0.62, 0.5, h + 0.62, 3, 0.16), this.mats.frame);
    frame.position.y = -0.27;
    frame.receiveShadow = true; frame.castShadow = true;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.06, h + 0.1), this.mats.bed);
    bed.position.y = -0.09;
    this.board.add(frame, bed);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 16), this.mats.steel);
      b.position.set(sx * (w / 2 + 0.16), -0.01, sz * (h / 2 + 0.16));
      this.board.add(b);
    }

    // Grass tiles
    const tiles = new THREE.InstancedMesh(this.geo.tile, this.mats.grass, w * h);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    let i = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = this.cellPos(x, y);
      m.makeTranslation(p.x, -0.06, p.z);
      tiles.setMatrixAt(i, m);
      const k = kindAt.get(x + ',' + y);
      col.set((x + y) % 2 ? 0x5cab3c : 0x50a034).offsetHSL(0, 0, Math.sin(x * 12.9 + y * 78.2) * 0.012);
      if (k === 'lake') col.set(0xc9b06a);            // sandy lake bed
      else if (k === 'forest') col.set(0x3f8a33);     // shaded forest floor
      else if (k === 'boulders') col.set(0x8a8573);   // gravel
      tiles.setColorAt(i++, col);
    }
    tiles.receiveShadow = true;
    this.board.add(tiles);

    // Obstacles
    let seed = level.index * 97 + 13;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [x, y, kind = 'rock'] of level.rocks) {
      const g = new THREE.Group();
      this.cellPos(x, y, g.position);
      const same = (dx, dy) => kindAt.get((x + dx) + ',' + (y + dy)) === kind;
      this['make_' + kind](g, rnd, { x, y, same });
      g.traverse((o) => { if (o.isMesh) { o.castShadow = kind !== 'lake'; o.receiveShadow = true; } });
      this.board.add(g);
    }

    (level.sources || [level.source]).forEach((s) => this.buildPump(s));
    level.drains.forEach((d) => this.buildTap(d));
    for (const s of this.sparkles) this.resetSparkle(s, true);
    this.view.zoom = this.viewT.zoom = 1;
    this.resetView(false);
    this.viewDirty = true;
    this.applyView();
  }

  /** One cell of a lake: moving water, a sandy rim on the sides that face dry land, lily pads. */
  make_lake(g, rnd, { same }) {
    const water = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.02), this.mats.lake);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.02;
    g.add(water);
    const sides = [[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 3]];
    for (const [dx, dy, d] of sides) {
      if (same(dx, dy)) continue;
      const bank = new THREE.Mesh(new RoundedBoxGeometry(d % 2 ? 0.14 : 1.0, 0.1, d % 2 ? 1.0 : 0.14, 1, 0.04), this.mats.sand);
      bank.position.set(dx * 0.46, 0.04, dy * 0.46);
      g.add(bank);
    }
    for (let k = 0; k < 2; k++) {
      if (rnd() < 0.45) continue;
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 14), this.mats.bush);
      pad.position.set((rnd() - 0.5) * 0.6, 0.035, (rnd() - 0.5) * 0.6);
      g.add(pad);
      this.blockers.push({ kind: 'pad', obj: pad, base: pad.position.clone(), ph: rnd() * 6 });
      if (rnd() < 0.5) {
        const flower = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), this.mats.red);
        flower.position.y = 0.03; pad.add(flower);
      }
    }
  }

  /** A patch of forest: swaying pines. */
  make_forest(g, rnd) {
    const n = 2 + (rnd() < 0.5 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const t = new THREE.Group();
      const s = 0.75 + rnd() * 0.55;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.26, 7), this.mats.crateDark);
      trunk.position.y = 0.13;
      t.add(trunk);
      for (let c = 0; c < 3; c++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24 - c * 0.05, 0.3, 8), c % 2 ? this.mats.bushLight : this.mats.bush);
        cone.position.y = 0.3 + c * 0.2;
        t.add(cone);
      }
      const a = (k / n) * Math.PI * 2 + rnd();
      t.position.set(Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22);
      t.scale.setScalar(s);
      g.add(t);
      this.blockers.push({ kind: 'sway', obj: t, ph: rnd() * 6, amp: 0.025 + rnd() * 0.02 });
    }
  }

  /** Rocky ground: heaps of big boulders that join up with their neighbours. */
  make_boulders(g, rnd) {
    const n = 3 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      const r = new THREE.Mesh(this.geo.rock, k % 2 ? this.mats.rockDark : this.mats.rock);
      const s = 1.5 + rnd() * 0.9;
      r.scale.set(s, s * (0.8 + rnd() * 0.4), s);
      const a = rnd() * Math.PI * 2, off = k ? 0.22 + rnd() * 0.12 : 0;
      r.position.set(Math.cos(a) * off, 0.1 * s, Math.sin(a) * off);
      r.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      g.add(r);
    }
    const moss = new THREE.Mesh(this.geo.bush, this.mats.moss);
    moss.scale.set(1.3, 0.35, 1.3);
    moss.position.set(0.1, 0.36, -0.05);
    g.add(moss);
  }

  /** A windmill: the sails turn all the time. */
  make_windmill(g, rnd) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.62, 10), this.mats.ceramic);
    tower.position.y = 0.31;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.22, 10), this.mats.red);
    roof.position.y = 0.72;
    const rot = new THREE.Group();
    rot.position.set(0, 0.56, 0.2);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), this.mats.darkSteel);
    rot.add(hub);
    for (let k = 0; k < 4; k++) {
      const arm = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.012), this.mats.crate);
      blade.position.y = 0.22;
      arm.add(blade);
      arm.rotation.z = (k / 4) * Math.PI * 2;
      rot.add(arm);
    }
    const holder = new THREE.Group();
    holder.add(tower, roof, rot);
    holder.rotation.y = Math.floor(rnd() * 4) * Math.PI / 2;
    g.add(holder);
    this.blockers.push({ kind: 'spin', obj: rot, axis: 'z', speed: 1.4 + rnd() * 0.5 });
  }

  /** A big cog on a plate, turning slowly. */
  make_gear(g, rnd) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 20), this.mats.darkSteel);
    plate.position.y = 0.025;
    g.add(plate);
    const cog = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.14, 20), this.mats.steel);
    cog.add(body);
    for (let k = 0; k < 12; k++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.12), this.mats.steel);
      const a = (k / 12) * Math.PI * 2;
      tooth.position.set(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
      tooth.rotation.y = -a;
      cog.add(tooth);
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 10), this.mats.copper);
    cog.add(axle);
    cog.position.y = 0.14;
    g.add(cog);
    this.blockers.push({ kind: 'spin', obj: cog, axis: 'y', speed: (rnd() < 0.5 ? -1 : 1) * (0.8 + rnd() * 0.5) });
  }

  /** A crab scuttling back and forth inside its cell. */
  make_crab(g, rnd) {
    const crab = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), this.mats.red);
    body.scale.set(1.3, 0.62, 1);
    body.position.y = 0.12;
    crab.add(body);
    for (const sx of [-1, 1]) {
      const claw = new THREE.Group();
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.14, 6), this.mats.red);
      arm.rotation.x = Math.PI / 2; arm.position.set(0, 0, 0.07);
      const pinch = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), this.mats.red);
      pinch.scale.set(1, 0.7, 1.2); pinch.position.set(0, 0, 0.16);
      claw.add(arm, pinch);
      claw.position.set(sx * 0.2, 0.13, 0.1);
      crab.add(claw);
      this.blockers.push({ kind: 'claw', obj: claw, side: sx, ph: rnd() * 6 });
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), this.mats.ceramic);
      eye.position.set(sx * 0.07, 0.24, 0.1);
      crab.add(eye);
      for (let l = 0; l < 3; l++) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5), this.mats.red);
        leg.rotation.z = Math.PI / 2 - sx * 0.35; leg.position.set(sx * 0.27, 0.06, -0.08 + l * 0.08);
        crab.add(leg);
      }
    }
    g.add(crab);
    this.blockers.push({ kind: 'crab', obj: crab, ph: rnd() * 6, speed: 0.9 + rnd() * 0.6 });
  }

  make_rock(g, rnd) {
    const n = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      const r = new THREE.Mesh(this.geo.rock, k ? this.mats.rockDark : this.mats.rock);
      const s = k === 0 ? 1.15 + rnd() * 0.3 : 0.5 + rnd() * 0.3;
      r.scale.set(s * (0.9 + rnd() * 0.3), s * (0.85 + rnd() * 0.4), s * (0.9 + rnd() * 0.3));
      const ang = rnd() * Math.PI * 2, off = k === 0 ? 0 : 0.27;
      r.position.set(Math.cos(ang) * off, 0.14 * s, Math.sin(ang) * off);
      r.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      g.add(r);
    }
    const moss = new THREE.Mesh(this.geo.bush, this.mats.moss);
    moss.scale.set(0.9, 0.35, 0.9);
    moss.position.set(0.05, 0.33, 0);
    g.add(moss);
  }

  make_crate(g, rnd) {
    const stack = rnd() < 0.4;
    const mk = (s, y, rot) => {
      const c = new THREE.Group();
      const box = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 1, 0.03), this.mats.crate);
      c.add(box);
      const bar = (lx, ly, lz, x, y2, z, rz = 0, rx = 0) => {
        const b = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, lz), this.mats.crateDark);
        b.position.set(x, y2, z); b.rotation.z = rz; b.rotation.x = rx;
        c.add(b);
      };
      const e = s / 2 + 0.005, t = 0.06;
      for (const sy of [-1, 1]) for (const sz of [-1, 1]) bar(s + 0.01, t, t, 0, sy * (e - t / 2), sz * (e - t / 2));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar(t, s + 0.01, t, sx * (e - t / 2), 0, sz * (e - t / 2));
      bar(s * 1.3, t * 0.9, 0.02, 0, 0, e, Math.PI / 4);
      bar(s * 1.3, t * 0.9, 0.02, 0, 0, -e, -Math.PI / 4);
      c.position.y = y + s / 2;
      c.rotation.y = rot;
      g.add(c);
    };
    mk(0.66, 0, (rnd() - 0.5) * 0.4);
    if (stack) mk(0.42, 0.66, rnd() * 1.5);
  }

  make_barrel(g, rnd) {
    const n = rnd() < 0.5 ? 1 : 3;
    for (let k = 0; k < n; k++) {
      const b = new THREE.Group();
      const r = n === 1 ? 0.28 : 0.17;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, r * 2.6, 22), this.mats.barrel);
      body.position.y = r * 1.3;
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 0.02, 22), this.mats.barrelTop);
      lid.position.y = r * 2.6 + 0.005;
      b.add(body, lid);
      for (const yy of [0.5, 1.3, 2.1]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.01, 0.018, 6, 24), this.mats.darkSteel);
        ring.rotation.x = Math.PI / 2; ring.position.y = r * yy;
        b.add(ring);
      }
      if (n === 3) { const a = (k / 3) * Math.PI * 2; b.position.set(Math.cos(a) * 0.19, 0, Math.sin(a) * 0.19); }
      g.add(b);
    }
  }

  make_bush(g, rnd) {
    const n = 5 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const b = new THREE.Mesh(this.geo.bush, rnd() < 0.5 ? this.mats.bush : this.mats.bushLight);
      const a = (k / n) * Math.PI * 2 + rnd(), off = k === 0 ? 0 : 0.2 + rnd() * 0.08;
      const s = k === 0 ? 1.4 : 0.8 + rnd() * 0.35;
      b.scale.setScalar(s);
      b.position.set(Math.cos(a) * off, 0.2 * s + (k === 0 ? 0.12 : 0), Math.sin(a) * off);
      g.add(b);
    }
    for (let k = 0; k < 5; k++) {
      const be = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), this.mats.berry);
      const a = rnd() * Math.PI * 2, off = 0.12 + rnd() * 0.18;
      be.position.set(Math.cos(a) * off, 0.3 + rnd() * 0.2, Math.sin(a) * off);
      g.add(be);
    }
  }

  /** A live electric box: hazard floor, humming transformer, insulators that spark, and a warning sign. */
  make_electric(g, rnd) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), this.mats.hazardTile);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.004;
    g.add(floor);
    const box = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.42, 0.36, 2, 0.03), this.mats.transformer);
    box.position.y = 0.21;
    g.add(box);
    for (let k = -2; k <= 2; k++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.32, 0.44), this.mats.transformer);
      fin.position.set(k * 0.07, 0.2, 0);
      g.add(fin);
    }
    const tips = [];
    for (const sx of [-1, 1]) {
      const ins = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), this.mats.insulator);
        disc.position.y = k * 0.045;
        ins.add(disc);
      }
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 8), this.mats.copper);
      rod.position.y = 0.09;
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), this.mats.copper);
      tip.position.y = 0.2;
      ins.add(rod, tip);
      ins.position.set(sx * 0.13, 0.43, 0);
      g.add(ins);
      tips.push(new THREE.Vector3(sx * 0.13, 0.65, 0).add(g.position));
    }
    // Warning sign on a post
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 6), this.mats.darkSteel);
    post.position.set(0.33, 0.25, 0.33);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), this.mats.sign);
    sign.position.set(0.33, 0.5, 0.34);
    sign.rotation.y = rnd() * 0.6 - 0.3;
    g.add(post, sign);
    // Flickering arc glow between the insulators
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: 0x9fd8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.position.set(0, 0.66, 0);
    glow.scale.setScalar(0.5);
    g.add(glow);
    this.hazards.push({ g, glow, tips, next: rand(0.2, 1.5), cell: { x: Math.round(g.position.x + (this.level.w - 1) / 2), y: Math.round(g.position.z + (this.level.h - 1) / 2) } });
  }

  /** Short opaque pipe from tile centre to an edge (local frame), with a flange. */
  stub(dir, mat) {
    const g = new THREE.Group();
    const t = new THREE.Mesh(new THREE.TubeGeometry(new SegCurve(-1, dir), 4, GLASS_R * 0.9, 16, false), mat);
    const f = new THREE.Mesh(this.geo.flange, this.mats.copper);
    f.position.set(DX[dir] * 0.44, PIPE_Y, DY[dir] * 0.44);
    if (dir % 2 === 0) f.rotation.x = Math.PI / 2; else f.rotation.z = Math.PI / 2;
    g.add(t, f);
    return g;
  }

  flowArrow(cell, dir, color, inward) {
    const mat = new THREE.MeshBasicMaterial({ map: this.tex.arrow, color, transparent: true, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), mat);
    const p = this.cellPos(cell.x, cell.y);
    m.position.set(p.x + DX[dir] * 0.72, 0.012, p.z + DY[dir] * 0.72);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -(inward ? opp(dir) : dir) * Math.PI / 2;
    m.renderOrder = 2;
    this.board.add(m);
    this.arrows.push(m);
  }

  /** The pump, built facing north (outlet = N), then turned to its outlet direction. */
  buildPump(src) {
    const outer = new THREE.Group();
    this.cellPos(src.x, src.y, outer.position);
    const g = new THREE.Group();
    g.rotation.y = -src.dir * Math.PI / 2;
    outer.add(g);
    const body = new THREE.Group(); // vibrates while running
    g.add(body);

    const base = new THREE.Mesh(new RoundedBoxGeometry(0.88, 0.07, 0.88, 2, 0.03), this.mats.darkSteel);
    base.position.y = 0.035;
    g.add(base);
    for (const [x, z] of [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]]) {
      const b = new THREE.Mesh(this.geo.bolt, this.mats.bolt);
      b.position.set(x, 0.075, z);
      g.add(b);
    }
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.38, 28), this.mats.pumpHousing);
    housing.position.set(0, 0.26, -0.1);
    const hcap = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 28), this.mats.steel);
    hcap.position.set(0, 0.465, -0.1);
    body.add(housing, hcap);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.34, 20), this.mats.pumpBody);
    motor.rotation.x = Math.PI / 2;
    motor.position.set(0, 0.22, 0.25);
    body.add(motor);
    for (let k = 0; k < 4; k++) {
      const fin = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 6, 20), this.mats.steel);
      fin.position.set(0, 0.22, 0.12 + k * 0.08);
      body.add(fin);
    }
    // Fan guard + spinning fan at the back of the motor
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.015, 6, 24), this.mats.darkSteel);
    guard.position.set(0, 0.22, 0.43);
    const fan = new THREE.Group();
    for (let k = 0; k < 5; k++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.01), this.mats.darkSteel);
      blade.position.y = 0.06;
      const holder = new THREE.Group();
      holder.rotation.z = (k / 5) * Math.PI * 2;
      blade.rotation.y = 0.5;
      holder.add(blade);
      fan.add(holder);
    }
    fan.position.set(0, 0.22, 0.425);
    body.add(guard, fan);
    // Gauge
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 20), [this.mats.chrome, new THREE.MeshBasicMaterial({ map: this.tex.gauge }), this.mats.chrome]);
    gauge.position.set(0.18, 0.44, 0.2);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.1, 8), this.mats.chrome);
    stem.position.set(0.18, 0.37, 0.2);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.01, 0.06), new THREE.MeshBasicMaterial({ color: 0xd32f2f }));
    needle.geometry.translate(0, 0, -0.03);
    needle.position.set(0.18, 0.465, 0.2);
    needle.rotation.y = 2.2;
    body.add(gauge, stem, needle);
    // Hand wheel
    const wheel = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 28), this.mats.red);
    rim.rotation.x = Math.PI / 2;
    wheel.add(rim);
    for (let k = 0; k < 3; k++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.03), this.mats.red);
      sp.rotation.y = (k * Math.PI) / 3;
      wheel.add(sp);
    }
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 12), this.mats.chrome));
    wheel.position.set(0, 0.56, -0.1);
    const wstem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8), this.mats.chrome);
    wstem.position.set(0, 0.51, -0.1);
    body.add(wstem, wheel);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x5a1010, emissive: 0xff2a2a, emissiveIntensity: 0.8, roughness: 0.3 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), lampMat);
    lamp.position.set(-0.18, 0.4, 0.2);
    body.add(lamp);
    g.add(this.stub(0, this.mats.copper));
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.board.add(outer);
    this.pumps.push({ body, wheel, fan, needle, lampMat, speed: 0 });
    this.flowArrow(src, src.dir, 0x2f9bff, false);
  }

  /** A tap: chrome faucet arching over a ceramic basin. Built with the inlet at N. */
  buildTap(dr) {
    const outer = new THREE.Group();
    this.cellPos(dr.x, dr.y, outer.position);
    const g = new THREE.Group();
    g.rotation.y = -dr.dir * Math.PI / 2;
    outer.add(g);
    const pts = [[0, 0.02], [0.24, 0.02], [0.33, 0.12], [0.36, 0.3], [0.38, 0.33], [0.34, 0.34], [0.31, 0.3], [0.27, 0.16], [0.18, 0.1], [0, 0.09]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    const basin = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), this.mats.ceramic);
    basin.position.z = 0.08;
    const plug = new THREE.Mesh(new THREE.CircleGeometry(0.04, 16), this.mats.darkSteel);
    plug.rotation.x = -Math.PI / 2; plug.position.set(0, 0.095, 0.08);
    g.add(basin, plug);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b2, emissive: 0x000000, roughness: 0.4, metalness: 0.3 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.365, 0.022, 8, 40), ringMat);
    ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.345, 0.08);
    g.add(ring);
    const surf = new THREE.Mesh(new THREE.CircleGeometry(1, 32), this.mats.waterSurf);
    surf.rotation.x = -Math.PI / 2;
    surf.position.set(0, 0.1, 0.08);
    surf.scale.setScalar(0.001);
    g.add(surf);
    const fl = new THREE.Mesh(this.geo.flange, this.mats.copper);
    fl.position.set(0, PIPE_Y, -0.44); fl.rotation.x = Math.PI / 2;
    g.add(fl);
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, PIPE_Y, -0.5), new THREE.Vector3(0, PIPE_Y, -0.36), new THREE.Vector3(0, 0.5, -0.33),
      new THREE.Vector3(0, 0.68, -0.27), new THREE.Vector3(0, 0.72, -0.12), new THREE.Vector3(0, 0.66, 0.04), new THREE.Vector3(0, 0.58, 0.07),
    ], false, 'catmullrom', 0.2);
    const faucet = new THREE.Mesh(new THREE.TubeGeometry(path, 40, 0.07, 16, false), this.mats.chrome);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.06, 0.06, 16), this.mats.chrome);
    nozzle.position.set(0, 0.56, 0.075);
    g.add(faucet, nozzle);
    const handle = new THREE.Group();
    for (const [sx, mat] of [[-1, this.mats.red], [1, this.mats.blueKnob]]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 8), this.mats.chrome);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(sx * 0.1, 0, 0);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), mat);
      knob.position.set(sx * 0.19, 0, 0);
      handle.add(arm, knob);
    }
    handle.position.set(0, 0.5, -0.33);
    g.add(handle);
    const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1, 12, 1, true), this.mats.water);
    stream.geometry.translate(0, -0.5, 0);
    stream.position.set(0, 0.54, 0.075);
    stream.scale.set(1, 0.001, 1);
    stream.visible = false;
    g.add(stream);
    g.traverse((o) => { if (o.isMesh && o !== surf && o !== stream) { o.castShadow = true; o.receiveShadow = true; } });
    this.board.add(outer);
    const local = new THREE.Vector3(0, 0, 0.08).applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotation.y).add(outer.position);
    this.taps.push({ group: outer, surf, stream, ringMat, handle, full: false, center: local, rippleT: 0 });
    this.flowArrow(dr, dr.dir, 0x22c55e, true);
  }

  // ---------- pieces ----------
  pieceGeometries(type) {
    if (this.pieceGeoCache.has(type)) return this.pieceGeoCache.get(type);
    const mask = TYPES[type].mask;
    const sides = [0, 1, 2, 3].filter((d) => (mask >> d) & 1);
    const glass = [];
    const tube = (a, b, segs, hump = 0) => new THREE.TubeGeometry(new SegCurve(a, b, hump), segs, GLASS_R, 16, false);
    if (type === 'cross') glass.push(tube(0, 2, 8), tube(3, 1, 24, HUMP));
    else if (sides.length === 2) glass.push(tube(sides[0], sides[1], 20));
    else for (const s of sides) glass.push(tube(s, -1, 6));
    const res = { sides, glass, hub: type === 'tee' || type === 'quad' };
    this.pieceGeoCache.set(type, res);
    return res;
  }

  buildPieceMesh(type, fixed, ghostMat = null, open = true) {
    const g = new THREE.Group();
    const inner = new THREE.Group(); // animated (squash / spin) while the outer group stays on its tile
    g.add(inner);
    const pg = this.pieceGeometries(type);
    const metal = ghostMat || (fixed ? this.mats.steel : this.mats.copper);
    const plate = new THREE.Mesh(this.geo.plate, ghostMat || (fixed ? this.mats.plateFixed : this.mats.plate));
    plate.position.y = 0.025;
    plate.receiveShadow = true;
    inner.add(plate);
    const glassMeshes = [];
    for (const geo of pg.glass) {
      const m = new THREE.Mesh(geo, ghostMat || this.mats.glass);
      m.renderOrder = 1;
      inner.add(m); glassMeshes.push(m);
    }
    if (pg.hub) {
      const hub = new THREE.Mesh(this.geo.hub, metal);
      hub.position.y = PIPE_Y;
      hub.castShadow = !ghostMat;
      const cap = new THREE.Mesh(this.geo.hubCap, ghostMat || this.mats.steel);
      cap.position.y = PIPE_Y + 0.165;
      inner.add(hub, cap);
    }
    for (const s of pg.sides) {
      const f = new THREE.Mesh(this.geo.flange, metal);
      f.position.set(DX[s] * 0.42, PIPE_Y, DY[s] * 0.42);
      if (s % 2 === 0) f.rotation.x = Math.PI / 2; else f.rotation.z = Math.PI / 2;
      f.castShadow = !ghostMat;
      inner.add(f);
    }
    if (type === 'cross') {
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), metal);
        post.position.set(sx * 0.2, 0.2, 0);
        inner.add(post);
      }
    }
    if (type === 'valve') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.21, 20, 14), metal);
      body.scale.set(1, 0.9, 1.15);
      body.position.y = PIPE_Y;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), ghostMat || this.mats.chrome);
      stem.position.y = PIPE_Y + 0.25;
      const wheelMat = ghostMat || new THREE.MeshStandardMaterial({ color: open ? 0x22c55e : 0xe0423a, roughness: 0.4, metalness: 0.3, emissive: open ? 0x0a4020 : 0x400a0a });
      const wheel = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 8, 28), wheelMat);
      rim.rotation.x = Math.PI / 2;
      wheel.add(rim);
      for (let k = 0; k < 2; k++) {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.035), wheelMat);
        sp.rotation.y = k * Math.PI / 2;
        wheel.add(sp);
      }
      wheel.position.y = PIPE_Y + 0.35;
      body.castShadow = rim.castShadow = !ghostMat;
      inner.add(body, stem, wheel);
      g.userData.wheel = wheel;
      g.userData.wheelMat = wheelMat;
    }
    if (fixed && !ghostMat) {
      for (const [x, z] of [[-0.37, -0.37], [0.37, -0.37], [-0.37, 0.37], [0.37, 0.37]]) {
        const b = new THREE.Mesh(this.geo.bolt, this.mats.bolt);
        b.position.set(x, 0.055, z);
        inner.add(b);
      }
    }
    g.userData.glass = glassMeshes;
    g.userData.inner = inner;
    return g;
  }

  addPiece(x, y, type, rot, fixed, animate = true, open = true) {
    const mesh = this.buildPieceMesh(type, fixed, null, open);
    const h = { mesh, type, rot, locked: fixed, x, y, open, angle: type === 'cross' ? 0 : -rot * Math.PI / 2 };
    this.cellPos(x, y, mesh.position);
    mesh.rotation.y = h.angle;
    this.pieceLayer.add(mesh);
    if (animate) this.dropIn(h);
    return h;
  }

  /** Placement animation: drop from above with a spin, squash on landing, dust and sparkles. */
  dropIn(h) {
    const mesh = h.mesh, inner = mesh.userData.inner;
    const a0 = h.angle + Math.PI * 0.5;
    mesh.position.y = 1.4;
    mesh.rotation.y = a0;
    inner.scale.setScalar(0.6);
    this.tween(0.28, (t) => {
      const e = t * t;
      mesh.position.y = 1.4 * (1 - e);
      mesh.rotation.y = lerp(a0, h.angle, easeOut(t));
      inner.scale.setScalar(lerp(0.6, 1, easeOut(t)));
    }, () => {
      mesh.position.y = 0;
      this.dust(mesh.position.x, mesh.position.z);
      this.tween(0.3, (t) => {
        const sq = Math.sin(t * Math.PI) * (1 - t) * 0.45;
        inner.scale.set(1 + sq * 0.5, 1 - sq, 1 + sq * 0.5);
      }, () => inner.scale.setScalar(1));
    });
  }

  dust(x, z) {
    const ringMat = new THREE.MeshBasicMaterial({ map: this.tex.ring, color: 0xfff2c8, transparent: true, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.02, z);
    this.fxLayer.add(ring);
    this.tween(0.5, (t) => { ring.scale.setScalar(0.6 + t * 1.1); ringMat.opacity = 0.9 * (1 - t); }, () => { this.fxLayer.remove(ring); ringMat.dispose(); ring.geometry.dispose(); });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + rand(-0.2, 0.2);
      this.emit(this.geo.dust, this.mats.dust, new THREE.Vector3(x + Math.cos(a) * 0.35, 0.05, z + Math.sin(a) * 0.35),
        new THREE.Vector3(Math.cos(a) * rand(0.6, 1.2), rand(0.6, 1.2), Math.sin(a) * rand(0.6, 1.2)), rand(0.35, 0.55), { gravity: 3, drag: 3, scale: rand(0.8, 1.4) });
    }
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(this.mats.sparkleMat);
      s.position.set(x + rand(-0.4, 0.4), rand(0.3, 0.7), z + rand(-0.4, 0.4));
      this.fxLayer.add(s);
      this.particles.push({ obj: s, v: new THREE.Vector3(0, rand(0.3, 0.8), 0), life: rand(0.4, 0.7), max: 0.7, scale: 0.18, gravity: 0, drag: 0 });
    }
  }

  removePiece(h, animate = true) {
    const mesh = h.mesh;
    if (this.selected === h) this.select(null);
    if (!animate) { this.pieceLayer.remove(mesh); return; }
    const y0 = mesh.position.y, r0 = mesh.rotation.y;
    this.tween(0.28, (t) => {
      const e = easeInOut(t);
      mesh.userData.inner.scale.setScalar(Math.max(0.001, 1 - e));
      mesh.position.y = y0 + Math.sin(t * Math.PI) * 0.5 + t * 0.3;
      mesh.rotation.y = r0 + e * 3;
    }, () => this.pieceLayer.remove(mesh));
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Sprite(this.mats.sparkleMat);
      s.position.set(mesh.position.x + rand(-0.3, 0.3), rand(0.2, 0.5), mesh.position.z + rand(-0.3, 0.3));
      this.fxLayer.add(s);
      this.particles.push({ obj: s, v: new THREE.Vector3(0, rand(0.5, 1), 0), life: 0.5, max: 0.5, scale: 0.14, gravity: 0, drag: 0 });
    }
  }

  rotatePiece(h, rot, dirSign = 1) {
    const from = h.mesh.rotation.y;
    h.angle -= dirSign * Math.PI / 2;
    h.rot = rot;
    const to = h.angle, mesh = h.mesh, inner = mesh.userData.inner;
    this.tween(0.24, (t) => {
      mesh.rotation.y = lerp(from, to, easeOutBack(t));
      inner.position.y = Math.sin(t * Math.PI) * 0.16;
      const s = 1 + Math.sin(t * Math.PI) * 0.06;
      inner.scale.set(s, 1, s);
    }, () => { inner.position.y = 0; inner.scale.setScalar(1); });
  }

  setValve(h, open) {
    h.open = open;
    const w = h.mesh.userData.wheel, mat = h.mesh.userData.wheelMat;
    if (!w) return;
    const r0 = w.rotation.y;
    this.tween(0.45, (t) => {
      w.rotation.y = r0 + (open ? -1 : 1) * Math.PI * 1.5 * easeInOut(t);
      w.position.y = PIPE_Y + 0.35 + (open ? 1 : -1) * 0.03 * easeInOut(t) + (open ? -0.03 : 0.03);
    });
    mat.color.set(open ? 0x22c55e : 0xe0423a);
    mat.emissive.set(open ? 0x0a4020 : 0x400a0a);
  }

  dragPiece(h, point) {
    h.mesh.position.set(point.x, 0.45, point.z);
    h.mesh.userData.inner.rotation.z = Math.sin(performance.now() / 120) * 0.05;
  }

  placePieceAt(h, x, y) {
    h.x = x; h.y = y;
    const mesh = h.mesh;
    mesh.userData.inner.rotation.z = 0;
    const from = mesh.position.clone(), to = this.cellPos(x, y);
    this.tween(0.18, (t) => {
      const e = easeOut(t);
      mesh.position.set(lerp(from.x, to.x, e), lerp(from.y, 0, e), lerp(from.z, to.z, e));
    }, () => this.dust(to.x, to.z));
    if (this.selected === h) this.select(h);
  }

  select(h) {
    this.selected = h;
    if (!h) { this.selMarker.visible = false; return; }
    this.selMarker.visible = true;
    this.cellPos(h.x, h.y, this.selMarker.position);
    this.selMarker.position.y = 0.02;
  }

  setLive(handles, liveKeys) {
    for (const h of handles) {
      const on = liveKeys.has(h.x + ',' + h.y);
      for (const m of h.mesh.userData.glass) m.material = on ? this.mats.glassLive : this.mats.glass;
    }
  }

  setHover(cell, state) {
    if (!cell || !cell.inside || !state) { this.hover.visible = false; return; }
    this.hover.visible = true;
    this.cellPos(cell.x, cell.y, this.hover.position);
    this.hover.position.y = 0.015;
    this.hover.material.color.set(state === 'ok' ? 0xfff27a : state === 'bad' ? 0xff5a5a : 0xffffff);
  }

  setGhost(type, rot, cell) {
    if (!type || !cell || !cell.inside) { if (this.ghost) this.ghost.visible = false; return; }
    if (this.ghostKey !== type) {
      if (this.ghost) this.scene.remove(this.ghost);
      if (!this.ghostMat) this.ghostMat = new THREE.MeshStandardMaterial({ color: 0xfff6b0, transparent: true, opacity: 0.5, depthWrite: false, emissive: 0x665500, emissiveIntensity: 0.4 });
      this.ghost = this.buildPieceMesh(type, false, this.ghostMat);
      this.ghostKey = type;
      this.scene.add(this.ghost);
    }
    this.ghost.visible = true;
    this.cellPos(cell.x, cell.y, this.ghost.position);
    this.ghost.position.y = 0.05 + Math.sin(performance.now() / 200) * 0.03;
    this.ghost.rotation.y = type === 'cross' ? 0 : -rot * Math.PI / 2;
  }

  showHint(x, y, type, rot) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x7affc1, emissive: 0x2acf80, emissiveIntensity: 0.8, transparent: true, opacity: 0.6, depthWrite: false });
    const g = this.buildPieceMesh(type, false, mat);
    this.cellPos(x, y, g.position);
    g.rotation.y = type === 'cross' ? 0 : -rot * Math.PI / 2;
    this.scene.add(g);
    this.tween(2.6, (t) => {
      mat.opacity = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(t * 26)) * (1 - t * 0.6);
      g.position.y = 0.05 + Math.sin(t * 13) * 0.04;
    }, () => { this.scene.remove(g); mat.dispose(); });
  }

  flash(x, y) {
    this.setHover({ x, y, inside: true }, 'bad');
    clearTimeout(this.flashT);
    this.flashT = setTimeout(() => this.setHover(null), 1500);
  }

  shake(amount = 0.35) { this.shakeT = amount; }

  // ---------- generic particles ----------
  emit(geo, mat, pos, v, life, { gravity = 9.8, drag = 0, scale = 1 } = {}) {
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    this.fxLayer.add(m);
    this.particles.push({ obj: m, v, life, max: life, gravity, drag, scale });
  }
  sparkBurst(pos, n = 14, mat = this.mats.spark, power = 1) {
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(mat);
      s.position.copy(pos);
      this.fxLayer.add(s);
      const a = rand(0, Math.PI * 2), sp = rand(0.8, 2.4) * power;
      this.particles.push({ obj: s, v: new THREE.Vector3(Math.cos(a) * sp, rand(0.5, 2.5) * power, Math.sin(a) * sp), life: rand(0.2, 0.5), max: 0.5, gravity: 6, drag: 1, scale: rand(0.06, 0.12) * (power > 1 ? 1.6 : 1) });
    }
  }

  /** A leak hit an electric box. */
  shortCircuit(x, y) {
    const hz = this.hazards.find((h) => h.cell.x === x && h.cell.y === y);
    if (!hz) return;
    for (const t of hz.tips) this.sparkBurst(t, 30, this.mats.sparkBlue, 1.8);
    this.sparkBurst(hz.tips[0], 20, this.mats.spark, 1.5);
    hz.glow.scale.setScalar(2.2);
    hz.overload = 1.5;
    this.shake(0.5);
  }

  // ---------- water ----------
  clearWater(instant = false) {
    const layer = this.waterLayer;
    const kill = () => { while (layer.children.length) { const c = layer.children[0]; layer.remove(c); if (c.geometry && c.userData.own) c.geometry.dispose(); } };
    this.water = null;
    this.setPump(false);
    for (const hd of this.heads) hd.visible = false;
    for (const tp of this.taps) {
      tp.full = false;
      tp.stream.visible = false; tp.stream.scale.y = 0.001;
      tp.surf.scale.setScalar(0.001); tp.surf.position.y = 0.1;
      tp.ringMat.color.set(0x9aa6b2); tp.ringMat.emissive.set(0x000000);
      tp.handle.rotation.y = 0;
    }
    if (instant) { kill(); return; }
    const meshes = layer.children.slice();
    this.tween(0.6, (t) => { for (const m of meshes) if (m.userData.seg) m.scale.setScalar(Math.max(0.001, 1 - easeInOut(t))); }, kill);
  }

  setPump(on) {
    this.pumpOn = on;
    for (const p of this.pumps) {
      p.lampMat.color.set(on ? 0x0f5a1e : 0x5a1010);
      p.lampMat.emissive.set(on ? 0x30ff6a : 0xff2a2a);
    }
  }

  /** Segment meshes for a flow result (shared by the quick run and the slow live flow). */
  _buildSegs(flow, pieces) {
    const l = this.level;
    const segs = [];
    const mk = (x, y, a, b, t0, hump = 0) => {
      const curve = new SegCurve(a, b, hump);
      const geo = new THREE.TubeGeometry(curve, 16, WATER_R, 10, false);
      const m = new THREE.Mesh(geo, this.mats.water);
      m.userData.own = true; m.userData.seg = true;
      this.cellPos(x, y, m.position);
      geo.setDrawRange(0, 0);
      this.waterLayer.add(m);
      segs.push({ mesh: m, curve, t0, per: 60, n: 16 });
    };
    for (const s of l.sources || [l.source]) mk(s.x, s.y, -1, s.dir, -1);
    for (const s of flow.segments) {
      const p = pieces.get(s.x + ',' + s.y);
      const hump = p && p.type === 'cross' && s.inSide % 2 === 1 ? HUMP : 0;
      mk(s.x, s.y, s.inSide, s.outSide, s.t, hump);
    }
    flow.reached.forEach((t, i) => { if (t >= 0) { const d = l.drains[i]; mk(d.x, d.y, d.dir, -1, t); } });
    return segs;
  }

  /**
   * Slow live flow: the water front is at tile depth T and keeps creeping along whatever pipes exist
   * right now. Call again whenever the pipes change (or T moves on); meshes are rebuilt only when the flow changes.
   */
  liveWater(flow, pieces, T) {
    const sig = flow.segments.map((s) => s.x + ',' + s.y + ',' + s.inSide + ',' + s.outSide).join('|') + '#' + flow.reached.join(',');
    if (!this.water || !this.water.live) {
      this.clearWater(true);
      this.water = { live: true, segs: [], events: [], end: 1e9, finished: false, leaked: false, sig: '', T };
      this.setPump(true);
    }
    const w = this.water;
    w.T = T;
    if (w.sig !== sig) {
      const layer = this.waterLayer;
      while (layer.children.length) { const c = layer.children[0]; layer.remove(c); if (c.geometry) c.geometry.dispose(); }
      w.segs = this._buildSegs(flow, pieces);
      w.sig = sig;
    }
  }

  /** Animate water through a flow result. onEvent('leak' | 'reach' | 'tile', info). */
  runWater(flow, pieces, onDone, onEvent = () => {}, { slow = false } = {}) {
    this.clearWater(true);
    const l = this.level;
    const segs = [];
    const mk = (x, y, a, b, t0, hump = 0) => {
      const curve = new SegCurve(a, b, hump);
      const geo = new THREE.TubeGeometry(curve, 16, WATER_R, 10, false);
      const m = new THREE.Mesh(geo, this.mats.water);
      m.userData.own = true; m.userData.seg = true;
      this.cellPos(x, y, m.position);
      geo.setDrawRange(0, 0);
      this.waterLayer.add(m);
      segs.push({ mesh: m, curve, t0, per: 60, n: 16 });
    };
    for (const s of l.sources || [l.source]) mk(s.x, s.y, -1, s.dir, -1);
    for (const s of flow.segments) {
      const p = pieces.get(s.x + ',' + s.y);
      const hump = p && p.type === 'cross' && s.inSide % 2 === 1 ? HUMP : 0;
      mk(s.x, s.y, s.inSide, s.outSide, s.t, hump);
    }
    const events = flow.leaks.map((k) => ({ t: k.t, type: 'leak', leak: k }));
    flow.reached.forEach((t, i) => {
      if (t < 0) return;
      const d = l.drains[i];
      mk(d.x, d.y, d.dir, -1, t);
      events.push({ t: t + 0.6, type: 'reach', idx: i });
    });
    const maxT = Math.max(0, ...flow.reached.map((t) => t + 1), ...flow.leaks.map((k) => k.t), ...flow.segments.map((s) => s.t + 1));
    for (let t = 0; t < maxT; t++) events.push({ t, type: 'tile' });
    events.sort((a, b) => a.t - b.t);
    // Pump spins up first, then water starts moving.
    this.water = { segs, events, start: performance.now() / 1000 + 0.9, end: maxT, onDone, onEvent, finished: false, leaked: false, step: slow ? STEP * 2.6 : STEP };
    this.waterSlow = slow;
    this.setPump(true);
  }

  fillTap(i) {
    const tp = this.taps[i];
    if (!tp || tp.full) return;
    tp.full = true;
    tp.stream.visible = true;
    this.tween(0.4, (t) => { tp.handle.rotation.y = easeOut(t) * Math.PI / 2; });
    this.tween(0.3, (t) => { tp.stream.scale.y = Math.max(0.001, 0.44 * easeOut(t)); });
    this.tween(1.6, (t) => {
      const e = easeOut(t);
      tp.surf.scale.setScalar(0.17 + 0.13 * e);
      tp.surf.position.y = 0.11 + 0.19 * e;
    }, null, 0.2);
    tp.ringMat.color.set(0x22c55e);
    tp.ringMat.emissive.set(0x0f7a35);
    const p = tp.center.clone(); p.y = 0.35;
    for (let k = 0; k < 24; k++) {
      this.emit(this.geo.drop, this.mats.waterDrop, p, new THREE.Vector3(rand(-1, 1), rand(1.5, 3), rand(-1, 1)), rand(0.6, 1), { gravity: 9.8 });
    }
  }

  ripple(tp) {
    const mat = new THREE.MeshBasicMaterial({ map: this.tex.ring, color: 0xffffff, transparent: true, depthWrite: false });
    const r = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    r.rotation.x = -Math.PI / 2;
    r.position.copy(tp.center);
    r.position.y = tp.surf.position.y + 0.005;
    this.fxLayer.add(r);
    this.tween(0.9, (t) => { r.scale.setScalar(0.1 + t * 0.5); mat.opacity = 0.8 * (1 - t); }, () => { this.fxLayer.remove(r); mat.dispose(); r.geometry.dispose(); });
  }

  spawnLeak(k) {
    const p = this.cellPos(k.x, k.y);
    p.x += DX[k.dir] * 0.5; p.z += DY[k.dir] * 0.5; p.y = PIPE_Y;
    const dir = new THREE.Vector3(DX[k.dir], 0, DY[k.dir]);
    this.particles.push({ emitter: { pos: p, dir, life: 2.4, acc: 0 } });
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), this.mats.puddle);
    puddle.userData.own = true;
    puddle.rotation.x = -Math.PI / 2;
    puddle.position.set(p.x + DX[k.dir] * 0.3, 0.012, p.z + DY[k.dir] * 0.3);
    puddle.scale.setScalar(0.01);
    this.waterLayer.add(puddle);
    this.tween(1.6, (t) => puddle.scale.setScalar(0.01 + easeOut(t)));
  }

  confetti() {
    const colors = [0xff5d8f, 0xffd34d, 0x4dd2ff, 0x7aff8a, 0xb38cff];
    const geo = new THREE.PlaneGeometry(0.16, 0.09);
    const mats = colors.map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
    for (let i = 0; i < 140; i++) {
      const m = new THREE.Mesh(geo, mats[i % mats.length]);
      const a = Math.random() * Math.PI * 2, s = rand(2, 5);
      m.position.set(rand(-1, 1), 3, rand(-1, 1));
      this.fxLayer.add(m);
      this.particles.push({ obj: m, v: new THREE.Vector3(Math.cos(a) * s, rand(4, 8), Math.sin(a) * s), life: rand(2.4, 3.4), max: 3.4, gravity: 3.4, drag: 1.2, spin: new THREE.Vector3(rand(0, 10), rand(0, 10), 0), keepScale: true });
    }
  }

  // ---------- animation core ----------
  tween(dur, fn, done, delay = 0) { this.anims.push({ t: -delay, dur, fn, done }); }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const now = performance.now() / 1000;

    this.stepView(dt);

    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i];
      a.t += dt;
      if (a.t < 0) continue;
      const k = clamp01(a.t / a.dur);
      a.fn(k);
      if (k >= 1) { this.anims.splice(i, 1); a.done && a.done(); }
    }

    // Water flowing
    this.mats.water.map.offset.x -= dt * 2.2;
    const w = this.water;
    let headIdx = 0;
    if (w) {
      const tt = w.live ? w.T : (now - w.start) / (w.step || STEP);
      for (const s of w.segs) {
        const f = clamp01(tt - s.t0);
        s.mesh.geometry.setDrawRange(0, Math.floor(f * s.n) * s.per);
        if (f > 0 && f < 1) {
          if (!this.heads[headIdx]) {
            const sp = new THREE.Sprite(this.mats.head);
            sp.scale.setScalar(0.42);
            this.scene.add(sp);
            this.heads[headIdx] = sp;
          }
          const hd = this.heads[headIdx++];
          hd.visible = true;
          s.curve.getPoint(f, hd.position).add(s.mesh.position);
        }
      }
      while (w.events.length && tt >= w.events[0].t) {
        const ev = w.events.shift();
        if (ev.type === 'leak') { this.spawnLeak(ev.leak); w.leaked = true; }
        if (ev.type === 'reach') this.fillTap(ev.idx);
        w.onEvent(ev.type, ev);
      }
      if (!w.finished && tt >= w.end + 0.6 && (!w.leaked || tt >= w.end + 9)) {
        w.finished = true;
        const cb = w.onDone; w.onDone = null;
        cb && cb();
      }
    }
    for (let i = headIdx; i < this.heads.length; i++) this.heads[i].visible = false;

    // Pump: smooth spin-up / spin-down and vibration
    for (const p of this.pumps) {
      p.speed += ((this.pumpOn ? 1 : 0) - p.speed) * Math.min(1, dt * (this.pumpOn ? 2.2 : 1.2));
      p.wheel.rotation.y += dt * 9 * p.speed;
      p.fan.rotation.z += dt * 40 * p.speed;
      p.body.position.set(Math.sin(now * 90) * 0.006 * p.speed, Math.abs(Math.sin(now * 70)) * 0.006 * p.speed, 0);
      const target = lerp(2.2, 0.6 + Math.sin(now * 20) * 0.05, p.speed);
      p.needle.rotation.y += (target - p.needle.rotation.y) * Math.min(1, dt * 5);
    }
    // Animated obstacles
    this.lakeU.uTime.value = now;
    for (const b of this.blockers) {
      if (b.kind === 'spin') b.obj.rotation[b.axis] += dt * b.speed;
      else if (b.kind === 'sway') { b.obj.rotation.z = Math.sin(now * 1.6 + b.ph) * b.amp; b.obj.rotation.x = Math.cos(now * 1.3 + b.ph) * b.amp * 0.7; }
      else if (b.kind === 'pad') { b.obj.position.y = b.base.y + Math.sin(now * 1.8 + b.ph) * 0.008; b.obj.rotation.y += dt * 0.15; }
      else if (b.kind === 'crab') {
        const k = now * b.speed + b.ph;
        b.obj.position.x = Math.sin(k) * 0.26;
        b.obj.rotation.y = (Math.cos(k) > 0 ? 1 : -1) * Math.PI / 2 * 0.9 + Math.sin(k * 3) * 0.08;
      } else if (b.kind === 'claw') b.obj.rotation.y = b.side * (0.18 + Math.max(0, Math.sin(now * 5 + b.ph)) * 0.35);
    }
    for (const tp of this.taps) {
      if (!tp.full) continue;
      tp.stream.scale.x = tp.stream.scale.z = 1 + Math.sin(now * 30) * 0.1;
      tp.rippleT -= dt;
      if (tp.rippleT <= 0) { tp.rippleT = 0.35; this.ripple(tp); }
    }

    // Electric hazards: flicker and random sparks
    for (const hz of this.hazards) {
      const base = hz.overload > 0 ? 1.8 : 0.45 + Math.random() * 0.25;
      hz.glow.material.opacity = hz.overload > 0 ? 1 : 0.35 + Math.random() * 0.4;
      hz.glow.scale.setScalar(lerp(hz.glow.scale.x, base, 0.3));
      if (hz.overload > 0) {
        hz.overload -= dt;
        if (Math.random() < 0.4) this.sparkBurst(hz.tips[Math.random() < 0.5 ? 0 : 1], 4, this.mats.sparkBlue, 1.2);
      }
      hz.next -= dt;
      if (hz.next <= 0) {
        hz.next = rand(0.6, 2.4);
        this.sparkBurst(hz.tips[Math.random() < 0.5 ? 0 : 1], 8 + Math.floor(Math.random() * 8));
        if (this.onSpark) this.onSpark();
      }
    }

    // Environment
    this.seaMat.uniforms.uTime.value = now;
    this.clouds.rotation.y += dt * 0.01;
    for (const s of this.sparkles) {
      s.position.y += s.userData.v * dt;
      s.material.opacity = 0.6;
      const tw = 0.06 + 0.05 * Math.sin(now * 3 + s.userData.ph);
      s.scale.setScalar(tw);
      if (s.position.y > 4) this.resetSparkle(s, false);
    }

    this.updateParticles(dt);

    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const s = Math.max(0, this.shakeT) * 0.25;
      this.scene.position.set((Math.random() - 0.5) * s, 0, (Math.random() - 0.5) * s);
    } else this.scene.position.set(0, 0, 0);

    for (const a of this.arrows) a.material.opacity = 0.55 + Math.sin(now * 4) * 0.35;
    if (this.hover.visible) this.hover.material.opacity = 0.75 + Math.sin(now * 6) * 0.2;
    if (this.selMarker.visible) this.selMarker.material.opacity = 0.7 + Math.sin(now * 5) * 0.3;
    if (this.ghost && this.ghost.visible) this.ghost.position.y = 0.05 + Math.sin(now * 5) * 0.03;
    this.renderer.render(this.scene, this.camera);
  }

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (p.emitter) {
        const e = p.emitter;
        e.life -= dt;
        e.acc += dt * 50;
        while (e.acc > 1 && e.life > 0) {
          e.acc -= 1;
          const v = e.dir.clone().multiplyScalar(rand(1.2, 2.4)).add(new THREE.Vector3(rand(-0.45, 0.45), rand(0.8, 2.2), rand(-0.45, 0.45)));
          this.emit(this.geo.drop, this.mats.waterDrop, e.pos, v, 1.1, { gravity: 9.8 });
        }
        if (e.life <= 0) this.particles.splice(i, 1);
        continue;
      }
      const o = p.obj;
      p.life -= dt;
      p.v.y -= p.gravity * dt;
      if (p.drag) p.v.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      o.position.addScaledVector(p.v, dt);
      if (p.spin) { o.rotation.x += p.spin.x * dt; o.rotation.y += p.spin.y * dt; }
      if (!p.keepScale) o.scale.setScalar(Math.max(0.001, p.scale * clamp01(p.life / p.max * 1.5)));
      if (o.position.y < 0.02 && p.gravity > 5 && !p.keepScale) { o.position.y = 0.02; p.v.set(0, 0, 0); }
      if (p.life <= 0 || o.position.y < -4) {
        this.fxLayer.remove(o);
        this.particles.splice(i, 1);
      }
    }
  }
}
