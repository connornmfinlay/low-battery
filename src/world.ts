import * as THREE from 'three';
import { ball, box, merge, piece, tube } from './geometry.ts';
import { BEND, BEND_PARS, emissive, G, patch, WRAP } from './materials.ts';
import { rng } from './sim.ts';

export const CHUNK = 60;
const CHUNKS = 6;
const WALLS = ['#f3ece0', '#efe3cf', '#f7f3ea', '#e8d9c4', '#e6c9ae', '#dfe3df', '#f0d9c2'];
const ACCENTS = ['#e8583f', '#2f9c95', '#f2b134', '#3a6ea5', '#f5f0e6', '#8c4a5e'];
/** The street alternates between open seafront and city blocks on both sides. */
export const isCity = (s: number) => Math.floor(s / 480) % 2 === 1;

const SIGNS: [string, string][] = [
  ['פלאפל', '#ff5a45'], ['CAFE', '#ffd23e'], ['מכולת', '#3dffc0'], ['BAR', '#ff3ea5'], ['גלידה', '#8fe8ff'],
  ['24/7', '#ff9a1f'], ['חומוס', '#b6ff4a'], ['SURF', '#4fb8ff'],
];

function signTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 1024;
  const g = c.getContext('2d')!;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  SIGNS.forEach(([t, col], i) => {
    const y = i * 128;
    g.fillStyle = '#0b0d16'; g.fillRect(0, y, 512, 128);
    g.strokeStyle = col; g.lineWidth = 7; g.strokeRect(12, y + 12, 488, 104);
    g.font = '700 78px "Rubik Variable", sans-serif';
    g.fillStyle = col; g.fillText(t, 256, y + 68);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function palm() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) parts.push(piece(tube(0.13 - i * 0.008, 0.17 - i * 0.008, 1.12, 7), i % 2 ? '#8a6b4c' : '#7a5d42', { at: [Math.sin(i * 0.25) * 0.12, 0.55 + i * 1.08, 0] }));
  for (let i = 0; i < 11; i++) {
    const f = new THREE.PlaneGeometry(0.62, 2.9, 2, 5), p = f.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const t = (p.getY(k) + 1.45) / 2.9;                                    // 0 at the trunk, 1 at the tip
      p.setXYZ(k, p.getX(k) * Math.sin(Math.PI * (0.12 + t * 0.86)), 0.55 * t - 1.75 * t * t - Math.abs(p.getX(k)) * 0.5, t * 2.7);
    }
    f.computeVertexNormals();
    parts.push(piece(f, i % 3 ? '#3f7a3a' : '#5c9145', { at: [0.1, 6.6, 0], rot: [0, (i / 11) * 6.283, 0], scale: [1, i % 2 ? 1 : 0.6, 1] }));
  }
  return merge(parts);
}
const ficus = () => merge([
  piece(tube(0.16, 0.24, 2.4, 7), '#6d5a48', { at: [0, 1.2, 0] }),
  piece(new THREE.IcosahedronGeometry(1.5, 1), '#2f6135', { at: [0, 3.5, 0], scale: [1, 0.8, 1.1] }),
  piece(new THREE.IcosahedronGeometry(1.1, 1), '#3d7540', { at: [0.8, 4, 0.5] }),
  piece(new THREE.IcosahedronGeometry(1, 1), '#356c3a', { at: [-0.7, 3.9, -0.7] }),
]);
const lampPost = () => merge([
  piece(tube(0.05, 0.09, 5.6, 7), '#39414d', { at: [0, 2.8, 0] }),
  piece(box(2.6, 0.07, 0.09), '#39414d', { at: [-1.25, 5.58, 0] }),
  piece(box(0.55, 0.09, 0.2), '#39414d', { at: [-2.4, 5.52, 0] }),
]);
const umbrella = () => {
  const parts = [piece(tube(0.035, 0.035, 2.3, 5), '#e8e0d0', { at: [0, 1.1, 0] })];
  for (let i = 0; i < 8; i++) parts.push(piece(new THREE.ConeGeometry(1.45, 0.55, 2, 1, true, (i / 8) * 6.283, 6.283 / 8), i % 2 ? '#fff6e6' : '#ffffff', { at: [0, 2.3, 0] }));
  parts.push(piece(box(0.7, 0.1, 1.9), '#f4efe4', { at: [1.3, 0.35, 0] }));
  return merge(parts);
};

type Slot = { mesh: THREE.InstancedMesh; n: number };
const DUMMY = new THREE.Object3D(), COL = new THREE.Color();

class Chunk {
  group = new THREE.Group();
  index = -1;
  private slots: Record<string, Slot> = {};
  constructor(lib: Record<string, [THREE.BufferGeometry, THREE.Material, number, boolean]>) {
    for (const [k, [geo, mat, max, shadow]] of Object.entries(lib)) {
      const mesh = new THREE.InstancedMesh(k === 'sign' ? geo.clone() : geo, mat, max);
      mesh.frustumCulled = false;       // the bend moves things, so three.js would cull the wrong ones
      mesh.castShadow = shadow;
      mesh.receiveShadow = k === 'box' || k === 'facade';
      if (k === 'sign') mesh.geometry.setAttribute('aSign', new THREE.InstancedBufferAttribute(new Float32Array(max), 1));
      this.slots[k] = { mesh, n: 0 };
      this.group.add(mesh);
    }
  }
  put(k: string, x: number, y: number, s: number, o: { size?: [number, number, number]; ry?: number; rz?: number; color?: string; sign?: number } = {}) {
    const slot = this.slots[k];
    if (slot.n >= slot.mesh.instanceMatrix.count) return;
    DUMMY.position.set(x, y, -s);
    DUMMY.rotation.set(0, o.ry || 0, o.rz || 0);
    DUMMY.scale.set(...(o.size || [1, 1, 1] as [number, number, number]));
    DUMMY.updateMatrix();
    slot.mesh.setMatrixAt(slot.n, DUMMY.matrix);
    slot.mesh.setColorAt(slot.n, COL.set(o.color || '#ffffff'));
    if (o.sign !== undefined) (slot.mesh.geometry.attributes.aSign as THREE.InstancedBufferAttribute).setX(slot.n, o.sign);
    slot.n++;
  }
  fill(index: number) {
    this.index = index;
    for (const s of Object.values(this.slots)) s.n = 0;
    const r = rng(index * 7919 + 13), start = index * CHUNK, city = isCity(start);
    const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];

    const row = (dir: 1 | -1, face: number) => {       // buildings along one side; `face` is the x of their front wall
      for (let s = 0; s < CHUNK - 4;) {
        const w = 11 + r() * 8, floors = 3 + Math.floor(r() * 4), h = floors * 3.2 + 1, d = 13;
        const c = s + w / 2, wall = pick(WALLS), accent = pick(ACCENTS);
        this.put('facade', face + dir * d / 2, h / 2, c, { size: [d, h, w - 0.8], color: wall });
        this.put('box', face + dir * d / 2, h + 0.25, c, { size: [d + 0.3, 0.5, w - 0.5], color: wall });
        const long = r() < 0.6;
        for (let f = 1; f < floors; f++) {
          // Rounded white balconies are what the old city is known for.
          const y = f * 3.2, bw = long ? w - 2.4 : w * 0.36, off = long ? 0 : (f % 2 ? 1 : -1) * w * 0.2;
          this.put('slab', face - dir * 0.6, y + 0.5, c + off, { size: [1.35, 1.05, bw], color: r() < 0.15 ? accent : wall });
          if (r() < 0.3) this.put('box', face - dir * 0.25, y + 1.5, c + off + bw * 0.55 + 0.6, { size: [0.45, 0.6, 0.9], color: '#d9dcdc' });
        }
        this.put('box', face - dir * 0.9, 3, c, { size: [1.9, 0.12, w - 2], rz: dir * 0.16, color: accent });
        if (r() < 0.8) this.put('sign', face - dir * 0.75, 4.3, c + (r() - 0.5) * 3, { size: [1, 1.15, 4.4], ry: dir > 0 ? Math.PI : 0, sign: Math.floor(r() * SIGNS.length) });
        for (let i = 0; i < 2; i++) this.put('tank', face + dir * (2 + r() * 5), h + 1.1, c + (r() - 0.5) * (w - 5));
        s += w;
      }
    };
    row(-1, -10.4);
    // The skyline behind
    for (let i = 0; i < 2; i++) {
      const h = 34 + r() * 50;
      this.put('facade', -46 - r() * 45, h / 2, r() * CHUNK, { size: [13 + r() * 7, h, 13 + r() * 7], color: pick(['#8fa0ad', '#b9b2a6', '#74838f', '#c9c2b6']) });
    }
    for (let s = 0; s < CHUNK; s += 12) if (s % 24) this.put('ficus', -8.6, 0, s + r() * 2, { ry: r() * 6, size: [0.8, 0.8 + r() * 0.25, 0.8] });
    for (let s = (24 - (start % 24)) % 24; s < CHUNK; s += 24) {
      this.put('lamp', 7.8, 0, s); this.put('bulb', 5.4, 5.45, s);
      this.put('lamp', -7.7, 0, s, { ry: Math.PI }); this.put('bulb', -5.3, 5.45, s);
    }
    if (city) {
      this.put('box', 25, -0.1, CHUNK / 2, { size: [34, 0.22, CHUNK], color: '#8d857a' });
      row(1, 11.6);
      for (let s = 6; s < CHUNK; s += 15) this.put(r() < 0.5 ? 'palm' : 'ficus', 9.3, 0, s, { ry: r() * 6 });
    } else {
      this.put('box', 8.15, 0.3, CHUNK / 2, { size: [0.4, 0.62, CHUNK], color: '#e9e0d0' });
      for (let s = 5; s < CHUNK; s += 10 + r() * 5) this.put('palm', 7.75 + r() * 2.4, -0.1, s, { ry: r() * 6, size: [1, 0.85 + r() * 0.35, 1] });
      for (let i = 0; i < 9; i++) this.put('umbrella', 13 + r() * 15, -0.35, r() * CHUNK, { ry: r() * 3, color: pick(ACCENTS) });
      if (r() < 0.5) {      // lifeguard hut
        const s = 15 + r() * 30;
        this.put('box', 21, 2.6, s, { size: [3, 2, 3], color: pick(ACCENTS) });
        this.put('box', 21, 3.75, s, { size: [3.8, 0.2, 3.8], color: '#f5f0e6' });
        for (const [a, b] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) this.put('box', 21 + a, 0.7, s + b, { size: [0.16, 2.4, 0.16], color: '#d8cdb8' });
      }
    }
    for (let i = 0; i < 2; i++) {      // benches
      const s = r() * CHUNK, x = city ? 8.6 : 7.82;
      this.put('box', x, 0.45, s, { size: [0.45, 0.08, 1.8], color: '#9a6b3f' });
      this.put('box', x, 0.2, s, { size: [0.3, 0.4, 1.3], color: '#4a4f57' });
    }
    for (const s of Object.values(this.slots)) {
      s.mesh.count = s.n;
      s.mesh.instanceMatrix.needsUpdate = true;
      if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
      if (s.mesh.geometry.attributes.aSign) s.mesh.geometry.attributes.aSign.needsUpdate = true;
    }
  }
}

const SKY = /* glsl */ `
  uniform vec3 uTop, uMid, uLow, uSunCol, uSunDir; uniform float uTime, uNight, uCloud; varying vec3 vDir;
  float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec3 d = normalize(vDir); float y = abs(d.y);
    vec3 c = mix(uLow, uMid, smoothstep(0.0, 0.2, y)); c = mix(c, uTop, smoothstep(0.12, 0.65, y));
    float s = max(0.0, dot(vec3(d.x, y, d.z), uSunDir));
    c += uSunCol * (pow(s, 6.0) * 0.12 + pow(s, 60.0) * 0.4) + uSunCol * smoothstep(0.9982, 0.9988, s) * mix(9.0, 1.5, uNight);
    vec2 p = d.xz / (y + 0.09) * 0.9 + uTime * 0.008;
    float cl = n(p * vec2(0.7, 1.7)) * 0.55 + n(p * vec2(1.7, 3.9)) * 0.3 + n(p * vec2(4.1, 8.3)) * 0.15;
    cl = smoothstep(0.62 - uCloud * 0.35, 0.95 - uCloud * 0.3, cl) * smoothstep(0.02, 0.14, y);
    c = mix(c, mix(uMid * 0.9, uLow + uSunCol * pow(s, 3.0) * 0.35, 0.65), cl * 0.8);
    vec2 q = d.xz / (y + 0.25) * 60.0, g = floor(q); float star = smoothstep(0.16, 0.0, length(fract(q) - 0.3 - 0.4 * vec2(h(g + 1.0), h(g + 2.0))));
    c += star * step(0.975, h(g)) * 2.0 * uNight * (1.0 - cl) * smoothstep(0.1, 0.4, y) * (0.5 + 0.5 * sin(uTime * 2.0 + h(g + 3.0) * 40.0));
    gl_FragColor = vec4(c, 1.0);
  }`;

const SEA = /* glsl */ `
  uniform vec3 uTop, uMid, uLow, uSunCol, uSunDir, fogColor; uniform float uTime, uScroll, uNight, fogDensity; varying vec3 vW;
  float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
  void main() {
    vec2 p = vec2(vW.x, uScroll - vW.z);
    float dist = length(vW - cameraPosition), shore = 33.0 + sin(p.y * 0.05) * 2.0 + sin(uTime * 0.5 + p.y * 0.07) * 1.2;
    vec3 light = uLow * 0.55 + uMid * 0.35 + uSunCol * 0.18 + 0.02;
    vec3 sand = vec3(0.78, 0.62, 0.42) * light * (0.85 + 0.25 * n(p * 2.5));
    sand *= mix(1.0, 0.55, smoothstep(shore - 4.0, shore, p.x));
    vec2 w = p * vec2(0.35, 0.16);
    float a = n(w + uTime * vec2(-0.35, 0.1)), b = n(w * 2.7 - uTime * vec2(0.3, 0.2)), c = n(w * 7.0 + uTime * 0.5);
    float fade = exp(-dist * 0.006);
    vec3 nor = normalize(vec3((a - 0.5) * 0.5 + (b - 0.5) * 0.35 + (c - 0.5) * 0.3 * fade, 1.0, (b - 0.5) * 0.45 + (c - 0.5) * 0.3 * fade));
    vec3 v = normalize(cameraPosition - vW), r = reflect(-v, nor); r.y = abs(r.y);
    float fres = 0.03 + 0.97 * pow(1.0 - max(0.0, dot(v, nor)), 4.0);
    vec3 sky = mix(uLow, mix(uMid, uTop, smoothstep(0.1, 0.6, r.y)), smoothstep(0.0, 0.25, r.y));
    vec3 sea = mix(vec3(0.01, 0.10, 0.13) * (light + 0.1) * 1.6, sky, fres * 0.85);
    float s = max(0.0, dot(r, uSunDir));
    sea += uSunCol * (pow(s, 180.0) * 5.0 + pow(s, 18.0) * 0.28);
    float foam = smoothstep(3.0, 0.0, abs(p.x - shore - 1.0)) * n(p * 1.7 + uTime * 0.3)
      + smoothstep(0.80, 0.95, sin((p.x - uTime * 1.6) * 0.42 + n(p * 0.12) * 5.0)) * smoothstep(75.0, 38.0, p.x) * n(p * 0.8);
    sea = mix(sea, light * 1.5, clamp(foam, 0.0, 0.85));
    vec3 col = mix(sand, sea, smoothstep(shore - 0.4, shore + 0.4, p.x));
    gl_FragColor = vec4(mix(col, fogColor, 1.0 - exp(-fogDensity * fogDensity * dist * dist)), 1.0);
  }`;

type Phase = { top: string; mid: string; low: string; sun: string; power: number; amb: number; elev: number; night: number };
const PHASES: Phase[] = [
  { top: '#2a3f7e', mid: '#ec7a66', low: '#ffb888', sun: '#ffb066', power: 3.4, amb: 1.25, elev: 0.17, night: 0.12 },   // sunset
  { top: '#141a4a', mid: '#7b3f86', low: '#ff6f5e', sun: '#ff7a55', power: 1.7, amb: 0.85, elev: 0.07, night: 0.65 },   // dusk
  { top: '#04061a', mid: '#0e1640', low: '#2b2a5c', sun: '#9fb8ff', power: 0.75, amb: 0.5, elev: 0.5, night: 1 },       // night
  { top: '#04061a', mid: '#10163c', low: '#3a2a5e', sun: '#9fb8ff', power: 0.75, amb: 0.5, elev: 0.45, night: 1 },
  { top: '#3a5b9c', mid: '#e9a08f', low: '#ffd7a0', sun: '#ffd0a0', power: 2.6, amb: 1.2, elev: 0.14, night: 0.25 },    // dawn
  { top: '#1f6fc4', mid: '#7cc0ea', low: '#d6eef5', sun: '#fff1d6', power: 3.8, amb: 1.6, elev: 0.75, night: 0 },       // day
];
const PHASE_LEN = 620;

export class World {
  scene = new THREE.Scene();
  sun = new THREE.DirectionalLight('#fff', 3);
  sunDir = new THREE.Vector3();
  sunColor = new THREE.Color();
  ground: THREE.Mesh; sea: THREE.Mesh; sky: THREE.Mesh;
  night = 0; wet = 0; raining = 0;
  private amb = new THREE.HemisphereLight('#fff', '#8a7b6c', 1);
  private chunks: Chunk[] = [];
  private bulbs = emissive(1, { color: '#ffb467' });
  private sky_ = {
    uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uLow: { value: new THREE.Color() },
    uSunCol: { value: new THREE.Color() }, uSunDir: { value: this.sunDir }, uCloud: { value: 0 }, uTime: G.uTime, uNight: G.uNight,
  };
  private fog = new THREE.FogExp2('#fff', 0.006);
  private pmrem: THREE.PMREMGenerator; private env?: THREE.WebGLRenderTarget; private envAt = -1e9;
  private skyOnly = new THREE.Scene();
  private rain: THREE.LineSegments;

  constructor(renderer: THREE.WebGLRenderer) {
    const { scene, sun } = this;
    scene.fog = this.fog;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 26, bottom: -10, near: 1, far: 90 });
    sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.04;
    sun.target.position.set(0, 0, -8);
    scene.add(sun, sun.target, this.amb);

    const strip = new THREE.PlaneGeometry(22, 300, 1, 75).rotateX(-Math.PI / 2).translate(-1.5, 0, -138);
    this.ground = new THREE.Mesh(strip, patch(new THREE.MeshLambertMaterial(), { ground: true }));
    this.ground.receiveShadow = true;
    const wide = new THREE.PlaneGeometry(900, 330, 45, 60).rotateX(-Math.PI / 2).translate(457, -0.32, -150);
    this.sea = new THREE.Mesh(wide, new THREE.ShaderMaterial({
      uniforms: { ...this.sky_, uScroll: G.uScroll, uBend: G.uBend, fogColor: { value: this.fog.color }, fogDensity: { value: 0.004 } },
      vertexShader: `${BEND_PARS} void main() { vec3 transformed = position; ${BEND} }`, fragmentShader: SEA,
    }));
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(700, 32, 20), new THREE.ShaderMaterial({
      uniforms: this.sky_, side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: SKY,
    }));
    for (const m of [this.ground, this.sea, this.sky]) m.frustumCulled = false;
    this.sky.renderOrder = -1;
    scene.add(this.ground, this.sea, this.sky);
    this.skyOnly.add(new THREE.Mesh(this.sky.geometry, this.sky.material));

    const lambert = (o: Parameters<typeof patch>[1] = {}, p: THREE.MeshLambertMaterialParameters = {}) => patch(new THREE.MeshLambertMaterial({ vertexColors: true, ...p }), o);
    const sign = emissive(1.6, { map: signTexture(), vertexColors: false, side: THREE.DoubleSide });
    const inner = sign.onBeforeCompile;
    sign.onBeforeCompile = (sh, r) => {
      inner.call(sign, sh, r);
      sh.vertexShader = `attribute float aSign;\n${sh.vertexShader}`.replace('#include <uv_vertex>', '#include <uv_vertex>\n vMapUv.y = (vMapUv.y + 7.0 - aSign) / 8.0;');
    };
    sign.customProgramCacheKey = () => 'sign';
    const plain = lambert(), signGeo = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2);
    const lib: ConstructorParameters<typeof Chunk>[0] = {
      facade: [piece(box(1, 1, 1), '#fff'), lambert({ facade: true }), 16, true],
      box: [piece(box(1, 1, 1), '#fff'), plain, 110, false],
      slab: [piece(box(1, 1, 1, 0.12), '#fff'), plain, 70, false],
      tank: [merge([piece(tube(0.32, 0.32, 1.3, 10).rotateX(Math.PI / 2), '#f4f4f2', { at: [0, 0.4, 0] }), piece(box(1.3, 0.06, 1.2), '#1d2b44', { at: [0.95, -0.1, 0], rot: [0, 0, -0.6] })]), plain, 24, false],
      sign: [signGeo, sign, 12, false],
      palm: [palm(), lambert({ sway: true }, { side: THREE.DoubleSide }), 10, true],
      ficus: [ficus(), lambert({ sway: true }), 10, true],
      lamp: [lampPost(), plain, 8, true],
      bulb: [piece(ball(0.17, 8), '#ffffff', { scale: [1.5, 0.45, 0.6] }), this.bulbs, 8, false],
      umbrella: [umbrella(), plain, 10, false],
    };
    for (let i = 0; i < CHUNKS; i++) { const c = new Chunk(lib); this.chunks.push(c); scene.add(c.group); }

    const N = 900, a = new Float32Array(N * 6), e = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 26 - 13, y = Math.random() * 14, z = -Math.random() * 40 + 5;
      a.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('end', new THREE.BufferAttribute(e, 1));
    this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: G.uTime, uScroll: G.uScroll, uAmt: { value: 0 }, uSunCol: this.sky_.uMid },
      vertexShader: `attribute float end; uniform float uTime, uScroll; varying float vA; void main() { vec3 p = position;
        p.y = mod(p.y - uTime * 17.0, 14.0); p.z = mod(p.z + uScroll * 1.0 + 40.0, 45.0) - 40.0; p.y += end * 0.6; p.z -= end * 0.45; vA = 1.0 - end * 0.8;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: 'uniform float uAmt; uniform vec3 uSunCol; varying float vA; void main() { gl_FragColor = vec4((uSunCol + 0.35) * vA * uAmt * 0.33, 1.0); }',
    }));
    this.rain.frustumCulled = false;
    scene.add(this.rain);
  }

  /** `s` is how far the player has ridden, `look` shifts the time of day for the menu. */
  update(s: number, dt: number, look = 0) {
    G.uTime.value = (G.uTime.value + dt) % 1000;
    G.uScroll.value = s % WRAP;
    G.uBend.value.set(Math.sin(s / 210) * 0.0011 + Math.sin(s / 87) * 0.0004, Math.sin(s / 260 + 1) * 0.00035 - 0.00028);

    const first = Math.max(0, Math.floor((s - 14) / CHUNK));
    for (let i = first; i < first + CHUNKS; i++) {
      const c = this.chunks[i % CHUNKS];
      if (c.index !== i) c.fill(i);
      c.group.position.z = s - i * CHUNK;
    }

    // Time of day
    const t = (s + look) / PHASE_LEN, i = Math.floor(t), f = THREE.MathUtils.smoothstep(t - i, 0.35, 1);
    const a = PHASES[i % PHASES.length], b = PHASES[(i + 1) % PHASES.length], k = this.sky_;
    k.uTop.value.set(a.top).lerp(COL.set(b.top), f);
    k.uMid.value.set(a.mid).lerp(COL.set(b.mid), f);
    k.uLow.value.set(a.low).lerp(COL.set(b.low), f);
    this.sunColor.set(a.sun).lerp(COL.set(b.sun), f);
    const mix = THREE.MathUtils.lerp, elev = mix(a.elev, b.elev, f);
    this.night = mix(a.night, b.night, f);
    const target = THREE.MathUtils.smoothstep(Math.sin((s + look) / 330 - 2.2), 0.35, 0.75);
    this.raining = target;
    this.wet += (Math.max(target, 0) - this.wet) * Math.min(1, dt * 0.35);
    k.uCloud.value = target;
    for (const c of [k.uTop.value, k.uMid.value, k.uLow.value]) c.lerp(COL.setScalar((c.r + c.g + c.b) / 3), target * 0.45).multiplyScalar(1 - target * 0.3);
    k.uSunCol.value.copy(this.sunColor).multiplyScalar(1 - target * 0.75);
    this.sunDir.set(0.25, elev, -0.95).normalize();
    this.sun.position.copy(this.sunDir).setX(0.5).setY(Math.max(0.3, this.sunDir.y)).multiplyScalar(45).add(this.sun.target.position);
    this.sun.color.copy(this.sunColor);
    this.sun.intensity = mix(a.power, b.power, f) * (1 - target * 0.65);
    this.amb.color.copy(k.uMid.value).lerp(COL.set('#ffffff'), 0.35);
    this.amb.intensity = mix(a.amb, b.amb, f) * 1.5;
    this.fog.color.copy(k.uLow.value).lerp(k.uMid.value, 0.35);
    this.fog.density = 0.0052 + target * 0.0045;
    G.uNight.value = this.night;
    G.uWet.value = this.wet;
    G.uHead.value.y = 0.3 + this.night * 1.9;
    G.uSky.value.copy(k.uLow.value).lerp(k.uMid.value, 0.5);
    this.bulbs.color.set('#ffb467').multiplyScalar(0.4 + this.night * 7);
    this.rain.visible = target > 0.02;
    ((this.rain.material as THREE.ShaderMaterial).uniforms.uAmt).value = target;

    if (Math.abs(s + look - this.envAt) > 60) {      // what shiny paint reflects
      this.envAt = s + look;
      const old = this.env;
      this.env = this.pmrem.fromScene(this.skyOnly, 0, 1, 900, { size: 64 });
      this.scene.environment = this.env.texture;
      this.scene.environmentIntensity = 0.8;
      old?.dispose();
    }
  }
}
