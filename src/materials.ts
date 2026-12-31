import * as THREE from 'three';

/** Values shared by every material. The player is always at z = 0 and the world slides past. */
export const G = {
  uBend: { value: new THREE.Vector2() },      // how much the street curves and rises with distance
  uScroll: { value: 0 },                      // metres ridden, wrapped so numbers stay small
  uTime: { value: 0 },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uHead: { value: new THREE.Vector2(0, 0) },  // headlight x and strength
  uRefl: { value: null as THREE.Texture | null },
  uReflOn: { value: 0 },
  uRes: { value: new THREE.Vector2(1, 1) },
  uSky: { value: new THREE.Color() },
};
export const WRAP = 960;   // a multiple of every repeating distance used in the shaders

export const BEND_PARS = 'uniform vec2 uBend; varying vec3 vW;';
export const BEND = /* glsl */ `
  vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  mvPosition = modelMatrix * mvPosition;
  vW = mvPosition.xyz;
  float bd = max(0.0, -mvPosition.z - 4.0);
  mvPosition.xy += uBend * bd * bd;
  mvPosition = viewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`;

/** Street lamps and the scooter headlight, worked out per pixel so they cost no real lights. */
const LIGHTS = /* glsl */ `
  uniform float uScroll, uNight, uWet, uTime, uReflOn; uniform vec2 uHead, uRes; uniform vec3 uSky; uniform sampler2D uRefl;
  varying vec3 vW;
  float lamp(vec3 p, float x) { vec3 d = vec3(p.x - x, abs(p.y) - 5.2, mod(uScroll - p.z + 12.0, 24.0) - 12.0); return 1.0 / (1.0 + dot(d, d) * 0.085); }
  vec3 cityLight(vec3 p) {
    vec3 l = vec3(1.0, 0.62, 0.3) * (lamp(p, 5.2) + lamp(p, -5.2)) * 3.8 * uNight * exp(-abs(p.y) * 0.16);
    float d = -p.z, q = abs(p.x - uHead.x) / (max(d, 0.0) + 1.4);
    float c = smoothstep(0.5, 5.0, d) * exp(-d * 0.04) * smoothstep(0.5, 0.0, q) * exp(-abs(p.y) * 0.5);
    return l + vec3(0.9, 0.96, 1.0) * c * uHead.y;
  }
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;

const GROUND = /* glsl */ `
  float gs = uScroll - vW.z, gx = vW.x;                    // metres along and across the street
  float far = smoothstep(20.0, 90.0, -vW.z);
  float grain = mix(noise(vec2(gx, gs) * 9.0) * 0.6 + noise(vec2(gx, gs) * 1.3) * 0.4, 0.5, far);
  float aa = fwidth(gx) + 0.01, as = fwidth(gs) + 0.01;
  #define BAND(v, c, w, e) (1.0 - smoothstep((w) - (e), (w) + (e), abs((v) - (c))))
  float road = step(-7.0, gx) * step(gx, 0.0), path = step(0.0, gx) * step(gx, 3.0);
  vec3 col = vec3(0.33, 0.30, 0.27) * (0.8 + 0.35 * grain);                             // paving
  vec2 tile = abs(fract(vec2(gx * 0.8, gs * 0.8 + floor(gx * 0.8) * 0.5)) - 0.5);
  col *= 1.0 - 0.22 * (1.0 - far) * smoothstep(0.455, 0.49, max(tile.x, tile.y));
  // wave pattern along the promenade
  col = mix(col, vec3(0.52, 0.47, 0.40), 0.55 * step(3.0, gx) * BAND(gx, 6.0 + sin(gs * 0.5236) * 0.7, 0.22, aa));
  col = mix(col, vec3(0.052, 0.055, 0.066) * (0.7 + 0.6 * grain), road);
  col = mix(col, vec3(0.115, 0.05, 0.043) * (0.8 + 0.4 * grain), path);
  float dash = 1.0 - smoothstep(1.4 - as, 1.4 + as, abs(mod(gs, 6.0) - 3.0));
  float white = BAND(gx, -3.5, 0.07, aa) * dash + BAND(gx, -0.16, 0.05, aa) + BAND(gx, -6.85, 0.05, aa)
    + BAND(gx, 1.75, 0.035, aa) * (1.0 - smoothstep(0.5 - as, 0.5 + as, abs(mod(gs, 3.0) - 1.5)));
  float cross = mod(gs, 160.0);                                                          // zebra crossing
  white += road * step(150.0, cross) * step(cross, 153.5) * smoothstep(0.0, aa * 2.0, abs(fract(gx * 0.9) - 0.5) - 0.22);
  col = mix(col, vec3(0.62), clamp(white, 0.0, 1.0) * (0.75 + 0.25 * grain));
  col = mix(col, vec3(0.42, 0.40, 0.37), BAND(gx, 3.08, 0.09, aa) + BAND(gx, -7.1, 0.1, aa));  // kerbs
  col *= 1.0 - 0.6 * BAND(gx, 0.04, 0.04, aa);
  float puddle = smoothstep(0.45, 0.7, noise(vec2(gx * 0.55, gs * 0.22)));
  float wet = uWet * (0.45 + 0.55 * puddle);
  col *= 1.0 - 0.45 * wet;
  diffuseColor.rgb = col;`;

const GROUND_REFLECT = /* glsl */ `
  {
    vec3 toEye = normalize(cameraPosition - vW);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(toEye.y, 0.0, 1.0), 4.0);
    vec2 ripple = (vec2(noise(vec2(gx, gs) * 5.0 + uTime * 2.0), noise(vec2(gs, gx) * 5.0 - uTime * 2.0)) - 0.5) * (1.0 - 0.6 * puddle);
    vec2 uv = gl_FragCoord.xy / uRes + ripple * vec2(0.012, 0.035);
    vec3 r = mix(uSky, texture2D(uRefl, uv).rgb, uReflOn);
    float shine = smoothstep(0.0, 1.0, wet) * 0.95 + road * 0.10;
    outgoingLight += min(r, vec3(6.0)) * clamp(fres * 1.5, 0.0, 0.85) * shine;
  }`;

const FACADE = /* glsl */ `
  float glow = 0.0; vec3 glowCol = vec3(1.0);
  if (abs(vN.y) < 0.5) {
    vec2 f = vec2(abs(vN.x) > 0.5 ? vL.z : vL.x, vL.y);
    float side = step(0.5, abs(vN.x));
    float fy = fract(f.y / 3.2), floorN = floor(f.y / 3.2);
    float bay = 2.6 + floor(vSeed * 3.0) * 0.6, fx = fract(f.x / bay), bayN = floor(f.x / bay);
    float e = clamp(fwidth(f.x) + fwidth(f.y), 0.0, 0.4);
    float rnd = hash(vec2(bayN + vSeed * 91.0, floorN + vSeed * 37.0));
    float shop = step(floorN, 0.5) * side;
    float win = smoothstep(0.16 - e, 0.16 + e, fx) * smoothstep(0.84 + e, 0.84 - e, fx) * smoothstep(0.36 - e, 0.36 + e, fy) * smoothstep(0.88 + e, 0.88 - e, fy);
    win = mix(win, smoothstep(0.05, 0.08, fx) * smoothstep(0.95, 0.92, fx) * smoothstep(0.08, 0.12, fy) * smoothstep(0.80, 0.77, fy), shop);
    float mull = smoothstep(0.02, 0.035, abs(fx - 0.5));
    diffuseColor.rgb *= 0.86 + 0.14 * smoothstep(0.0, 0.05, abs(fy - 0.985));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.05, 0.065) + uSky * 0.18, win * mull);
    float on = step(0.6, rnd) * uNight + shop * (0.25 + 0.75 * uNight) * step(0.25, rnd);
    glowCol = mix(vec3(1.0, 0.55, 0.2), rnd > 0.9 ? vec3(0.45, 0.75, 1.0) : vec3(1.0, 0.74, 0.42), fract(rnd * 7.0));
    glow = win * mull * min(on, 1.0) * (0.55 + 0.75 * fract(rnd * 13.0)) * (0.7 + 0.3 * fy);
  }`;

type Options = { ground?: boolean; facade?: boolean; sway?: boolean };

/** Adds the street bend, street lights and any special surface to a standard three.js material. */
export function patch<T extends THREE.Material>(mat: T, o: Options = {}): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, G);
    sh.vertexShader = `${BEND_PARS} uniform float uTime, uWet;\n${o.facade ? 'varying vec3 vL; varying vec3 vN; varying float vSeed;' : ''}\n${sh.vertexShader}`
      .replace('#include <project_vertex>', BEND);
    if (o.facade) {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vN = normal;
        vL = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vSeed = fract(instanceMatrix[3].z * 0.137 + instanceMatrix[0].x * 0.31 + instanceMatrix[1].y * 0.17);`);
    }
    if (o.sway) {
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { float sw = max(0.0, position.y - 2.0) * 0.022 * (1.0 + uWet); float ph = instanceMatrix[3].z * 0.7;
          transformed.x += sin(uTime * 1.3 + ph + position.y * 0.2) * sw; transformed.z += cos(uTime * 1.7 + ph) * sw * 0.7;
          transformed.y += sin(uTime * 3.1 + ph + position.x * 2.0) * 0.05 * smoothstep(0.4, 1.6, length(position.xz)); }`);
    }
    sh.fragmentShader = `${LIGHTS}\n${o.facade ? 'varying vec3 vL; varying vec3 vN; varying float vSeed;' : ''}\n${sh.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>\n${o.ground ? GROUND : ''}${o.facade ? FACADE : ''}`)
      .replace('#include <opaque_fragment>', `
        outgoingLight += diffuseColor.rgb * cityLight(vW);
        ${o.facade ? 'outgoingLight += glowCol * glow * 1.05;' : ''}
        ${o.ground ? GROUND_REFLECT : ''}
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => JSON.stringify(o);
  return mat;
}

/** A light source: brighter than white, so the glow effect picks it up. */
export function emissive(strength: number, extra: THREE.MeshBasicMaterialParameters = {}) {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, ...extra });
  m.color.multiplyScalar(strength);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBend = G.uBend;
    sh.vertexShader = `${BEND_PARS}\n${sh.vertexShader}`.replace('#include <project_vertex>', BEND);
  };
  return m;
}
