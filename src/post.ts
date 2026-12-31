import * as THREE from 'three';
import { G } from './materials.ts';
import type { World } from './world.ts';

export type Level = 'low' | 'medium' | 'high';
const LEVELS: Record<Level, { px: number; msaa: number; mips: number; reflect: number; shadow: number; rays: boolean }> = {
  low: { px: 1, msaa: 0, mips: 3, reflect: 0, shadow: 0, rays: false },
  medium: { px: 1.5, msaa: 2, mips: 4, reflect: 0.3, shadow: 1024, rays: true },
  high: { px: 2, msaa: 4, mips: 5, reflect: 0.5, shadow: 2048, rays: true },
};
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (frag: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `varying vec2 vUv;\n${frag}`, uniforms, depthTest: false, depthWrite: false, ...extra });

/** Draws the scene, then adds glow, sun rays, speed blur and colour. */
export class Post {
  level: Level = 'medium';
  scale = 1;
  private main?: THREE.WebGLRenderTarget; private mirror?: THREE.WebGLRenderTarget; private rays?: THREE.WebGLRenderTarget; private mips: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh; private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private stage = new THREE.Scene();
  private sunAt = new THREE.Vector3(); private size = new THREE.Vector2();
  private bright = pass(`uniform sampler2D t; uniform vec2 px; void main() {
      vec3 a = vec3(0.0); float w = 0.0;
      for (int i = 0; i < 4; i++) { vec3 c = min(texture2D(t, vUv + px * (vec2(float(i & 1), float(i >> 1)) * 2.0 - 1.0)).rgb, vec3(20.0)); float k = 1.0 / (1.0 + max(c.r, max(c.g, c.b))); a += c * k; w += k; }
      a /= w; float l = max(a.r, max(a.g, a.b)); gl_FragColor = vec4(a * smoothstep(0.85, 2.2, l), 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
  private down = pass(`uniform sampler2D t; uniform vec2 px; void main() {
      vec3 c = texture2D(t, vUv).rgb * 4.0; c += texture2D(t, vUv + px).rgb + texture2D(t, vUv - px).rgb + texture2D(t, vUv + vec2(px.x, -px.y)).rgb + texture2D(t, vUv - vec2(px.x, -px.y)).rgb;
      gl_FragColor = vec4(c / 8.0, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
  private up = pass(`uniform sampler2D t; uniform vec2 px; void main() {
      vec3 c = vec3(0.0); c += texture2D(t, vUv + vec2(-px.x * 2.0, 0.0)).rgb + texture2D(t, vUv + vec2(px.x * 2.0, 0.0)).rgb + texture2D(t, vUv + vec2(0.0, px.y * 2.0)).rgb + texture2D(t, vUv - vec2(0.0, px.y * 2.0)).rgb;
      c += 2.0 * (texture2D(t, vUv + px).rgb + texture2D(t, vUv - px).rgb + texture2D(t, vUv + vec2(px.x, -px.y)).rgb + texture2D(t, vUv - vec2(px.x, -px.y)).rgb);
      gl_FragColor = vec4(c / 12.0, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
  private ray = pass(`uniform sampler2D t; uniform vec2 sun; void main() {
      vec2 d = (sun - vUv) / 22.0, u = vUv; vec3 c = vec3(0.0); float k = 1.0;
      for (int i = 0; i < 20; i++) { u += d; c += min(texture2D(t, u).rgb, vec3(3.0)) * k; k *= 0.93; }
      gl_FragColor = vec4(c / 20.0, 1.0); }`, { t: { value: null }, sun: { value: new THREE.Vector2() } });
  private final = pass(`uniform sampler2D t, b, r; uniform float speed, time, bloom, rays, hurt, low, fade, blur; uniform vec2 focus;
      vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
      void main() {
        vec2 d = vUv - focus; float m = smoothstep(0.22, 0.75, length(d * vec2(0.9, 1.0))) * speed;
        vec3 c;
        if (blur > 0.5 && m > 0.01) {
          c = vec3(0.0); float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          for (int i = 0; i < 7; i++) { vec2 o = d * m * 0.085 * (float(i) + j) / 7.0; c += vec3(texture2D(t, vUv - o * 1.06).r, texture2D(t, vUv - o).g, texture2D(t, vUv - o * 0.94).b); }
          c /= 7.0;
        } else c = texture2D(t, vUv).rgb;
        c += texture2D(b, vUv).rgb * bloom + texture2D(r, vUv).rgb * rays;
        c = aces(c * 0.82);
        c = pow(c, vec3(1.0 / 2.2));
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
        c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.12 - low * 0.5);
        float v = length(vUv - 0.5);
        c *= 1.0 - smoothstep(0.45, 0.95, v) * 0.45;
        c = mix(c, vec3(0.9, 0.12, 0.08), hurt * smoothstep(0.25, 0.75, v) * 0.7);
        c += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.018;
        gl_FragColor = vec4(c * fade, 1.0);
      }`, {
    t: { value: null }, b: { value: null }, r: { value: null }, speed: { value: 0 }, time: { value: 0 }, bloom: { value: 0.2 }, rays: { value: 0 },
    hurt: { value: 0 }, low: { value: 0 }, fade: { value: 1 }, blur: { value: 1 }, focus: { value: new THREE.Vector2(0.5, 0.45) },
  });
  private renderer: THREE.WebGLRenderer;
  fx = { speed: 0, hurt: 0, low: 0, fade: 1 };

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  resize(w: number, h: number) {
    const L = LEVELS[this.level], r = this.renderer, px = Math.min(devicePixelRatio, L.px) * this.scale;
    r.setPixelRatio(px); r.setSize(w, h, false);
    r.getDrawingBufferSize(this.size);
    const { x, y } = this.size, small = { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type } as const, half = { ...small, depthBuffer: false };   // half the memory traffic of the usual format
    for (const t of [this.main, this.mirror, this.rays, ...this.mips]) t?.dispose();
    this.main = new THREE.WebGLRenderTarget(x, y, { ...small, samples: L.msaa });
    this.mirror = L.reflect ? new THREE.WebGLRenderTarget(Math.ceil(x * L.reflect), Math.ceil(y * L.reflect), small) : undefined;
    this.mips = Array.from({ length: L.mips }, (_, i) => new THREE.WebGLRenderTarget(Math.max(2, x >> (i + 1)), Math.max(2, y >> (i + 1)), half));
    this.rays = L.rays ? new THREE.WebGLRenderTarget(Math.max(2, x >> 2), Math.max(2, y >> 2), half) : undefined;
    G.uRes.value.set(x, y);
    G.uRefl.value = this.mirror?.texture ?? this.mips[0].texture;
  }

  private run(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null, from?: THREE.Texture, px?: [number, number]) {
    if (from) mat.uniforms.t.value = from;
    if (px) mat.uniforms.px.value.set(1 / px[0], 1 / px[1]);
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.flat);
  }

  render(world: World, camera: THREE.PerspectiveCamera, hide: THREE.Object3D[]) {
    const r = this.renderer, L = LEVELS[this.level], { scene } = world;
    r.autoClear = true;
    world.sun.castShadow = L.shadow > 0;
    if (L.shadow && world.sun.shadow.mapSize.x !== L.shadow) { world.sun.shadow.mapSize.setScalar(L.shadow); world.sun.shadow.map?.dispose(); world.sun.shadow.map = null; }

    // The reflection is the whole street drawn upside down, only when the road is wet enough to show it.
    const reflect = !!this.mirror && world.wet > 0.04;
    G.uReflOn.value = 0;
    if (reflect) {
      const off = [world.ground, world.sea, world.sky, ...hide].filter((o) => o.visible);
      for (const o of off) o.visible = false;
      world.sky.visible = true;
      r.shadowMap.autoUpdate = false;
      scene.scale.y = -1;
      r.setRenderTarget(this.mirror!);
      r.render(scene, camera);
      scene.scale.y = 1;
      r.shadowMap.autoUpdate = true;
      for (const o of off) o.visible = true;
      G.uReflOn.value = 1;
    }
    r.setRenderTarget(this.main!);
    r.render(scene, camera);

    const { x, y } = this.size, m = this.mips;
    r.autoClear = false;
    this.run(this.bright, m[0], this.main!.texture, [x, y]);
    for (let i = 1; i < m.length; i++) this.run(this.down, m[i], m[i - 1].texture, [m[i - 1].width, m[i - 1].height]);
    const f = this.final.uniforms;
    f.rays.value = 0;
    if (this.rays) {
      this.sunAt.copy(world.sunDir).multiplyScalar(500).add(camera.position).project(camera);
      const vis = this.sunAt.z < 1 ? Math.max(0, 1 - Math.max(Math.abs(this.sunAt.x), Math.abs(this.sunAt.y)) * 0.55) : 0;
      if (vis > 0) {
        this.ray.uniforms.sun.value.set(this.sunAt.x * 0.5 + 0.5, this.sunAt.y * 0.5 + 0.5);
        this.run(this.ray, this.rays, m[1].texture);
        f.rays.value = vis * 0.4;
      }
      f.r.value = this.rays.texture;
    }
    for (let i = m.length - 1; i > 0; i--) this.run(this.up, m[i - 1], m[i].texture, [m[i].width, m[i].height]);
    f.t.value = this.main!.texture; f.b.value = m[0].texture;
    f.bloom.value = 0.5 / m.length + 0.05;
    f.blur.value = this.level === 'low' ? 0 : 1;
    f.speed.value = this.fx.speed; f.hurt.value = this.fx.hurt; f.low.value = this.fx.low; f.fade.value = this.fx.fade; f.time.value = G.uTime.value % 7;
    this.run(this.final, null);
  }
}
