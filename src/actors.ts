import * as THREE from 'three';
import { ball, box, merge, piece, pill, profile, tube, wheel } from './geometry.ts';
import { emissive, G, patch } from './materials.ts';
import type { Entity, Kind, Sim } from './sim.ts';

type Part = { geo: THREE.BufferGeometry; mat: THREE.Material; tint?: string[]; anim?: 'legA' | 'legB' | 'flap' };
const CARS = ['#e9e7e1', '#c9332c', '#2c5aa0', '#23262d', '#e0a526', '#8fa3ad', '#2f7d6b', '#f4f4f4'];
const CLOTHES = ['#ff6b4a', '#2f9c95', '#f2c14e', '#5b6ee1', '#e8e4da', '#d64f7f', '#3b4252'];
const SKIN = '#b57a55', DARK = '#15181f';

function carLights(w: number, front: number, back: number, y: number) {
  const x = w / 2 - 0.28;
  return merge([
    ...[-x, x].map((a) => piece(box(0.36, 0.13, 0.06), '#fff3d8', { at: [a, y, front] })),
    ...[-x, x].map((a) => piece(box(0.4, 0.12, 0.06), '#ff1a10', { at: [a, y + 0.08, back] })),
  ]);
}
const wheels = (r: number, x: number, zs: number[]) => zs.flatMap((z) => [-x, x].flatMap((a) => [
  piece(wheel(r, 0.24), '#0d0e11', { at: [a, r, z] }), piece(wheel(r * 0.55, 0.26, 8), '#8d949c', { at: [a, r, z] })]));

function person(standing: boolean) {
  const lean = standing ? 0.08 : 0;
  return {
    top: merge([
      piece(pill(0.17, 0.36), '#fff', { at: [0, 1.2, 0], rot: [-lean, 0, 0], scale: [1.15, 1, 0.8] }),
      ...[-1, 1].map((d) => piece(pill(0.055, 0.42), '#fff', { at: [d * 0.23, 1.18, standing ? -0.2 : 0], rot: [standing ? 1 : 0.1, 0, d * 0.12] })),
    ]),
    skin: merge([piece(ball(0.125, 10), SKIN, { at: [0, 1.62, -0.02], scale: [0.95, 1.1, 1] }), piece(ball(0.135, 10), '#2a1c14', { at: [0, 1.67, 0.02], scale: [1, 0.9, 1] })]),
  };
}
const leg = (x: number) => merge([piece(pill(0.075, 0.62), '#2b3245', { at: [x, 0.45, 0] }), piece(box(0.11, 0.08, 0.25), '#f1efe8', { at: [x, 0.05, -0.04] })]);

function scooterShape(paint: string) {
  return merge([
    piece(box(0.19, 0.07, 0.82, 0.03), paint, { at: [0, 0.2, 0.02] }),
    piece(box(0.16, 0.012, 0.66), '#0c0d10', { at: [0, 0.242, 0.05] }),
    piece(tube(0.032, 0.038, 1.0, 10), paint, { at: [0, 0.68, -0.5], rot: [0.2, 0, 0] }),
    piece(tube(0.018, 0.018, 0.54, 8).rotateZ(Math.PI / 2), DARK, { at: [0, 1.16, -0.4] }),
    ...[-1, 1].map((d) => piece(tube(0.026, 0.026, 0.13, 8).rotateZ(Math.PI / 2), '#2a2e36', { at: [d * 0.23, 1.16, -0.4] })),
    ...[-0.56, 0.5].flatMap((z) => [
      piece(new THREE.TorusGeometry(0.105, 0.036, 8, 18).rotateY(Math.PI / 2), '#0b0c0f', { at: [0, 0.14, z] }), piece(wheel(0.07, 0.05, 12), '#a9b1ba', { at: [0, 0.14, z] })]),
    piece(box(0.07, 0.02, 0.26, 0.008), paint, { at: [0, 0.3, 0.52], rot: [0.25, 0, 0] }),
    piece(box(0.07, 0.02, 0.24, 0.008), paint, { at: [0, 0.3, -0.58], rot: [-0.15, 0, 0] }),
  ]);
}

/** Every moving thing except the player. Each kind is a few meshes shared by all copies of it. */
export class Actors {
  group = new THREE.Group();
  private fleets = new Map<Kind, { parts: { mesh: THREE.InstancedMesh; tint?: string[]; anim?: string }[]; max: number }>();
  private dummy = new THREE.Object3D(); private color = new THREE.Color(); private m = new THREE.Matrix4();

  constructor() {
    const paint = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.35 }));
    const matte = patch(new THREE.MeshLambertMaterial({ vertexColors: true }));
    const glass = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.7 }));
    const light = emissive(6), glow = emissive(1.5);

    const sedan: Part[] = [
      { geo: piece(profile([[-2, 0.32], [-2.02, 0.62], [-1.8, 0.78], [-0.95, 0.88], [-0.3, 0.92], [1.35, 0.94], [1.98, 0.88], [2.02, 0.36]], 1.8, 0.09), '#fff'), mat: paint, tint: CARS },
      { geo: piece(profile([[-0.85, 0.92], [-0.15, 1.38], [0.85, 1.4], [1.5, 0.96]], 1.5, 0.1), '#0a0f16'), mat: glass },
      { geo: piece(box(1.32, 0.05, 1.05, 0.02), '#fff', { at: [0, 1.5, 0.35] }), mat: paint, tint: CARS },
      { geo: merge([...wheels(0.33, 0.8, [-1.25, 1.25]), piece(box(1.7, 0.2, 3.9), '#14161a', { at: [0, 0.32, 0] }), piece(box(0.5, 0.12, 0.03), '#f0c62e', { at: [0, 0.62, 2.12] })]), mat: matte },
      { geo: carLights(1.8, -2.1, 2.1, 0.68), mat: light },
    ];
    const turned = (parts: Part[]) => parts.map((p) => ({ ...p, geo: p.geo.clone().rotateY(Math.PI) }));
    const van: Part[] = [
      { geo: piece(profile([[-2.5, 0.4], [-2.5, 1], [-2.1, 1.2], [-1.4, 2.15], [2.5, 2.25], [2.5, 0.4]], 1.95, 0.08), '#fff'), mat: paint, tint: ['#f1efe9', '#e8b62c', '#3a7ca5', '#e6e6e6'] },
      { geo: merge([piece(box(1.7, 0.06, 1.05), '#0a0f16', { at: [0, 1.74, -1.86], rot: [0.94, 0, 0] }), piece(box(2, 0.55, 0.9), '#0a0f16', { at: [0, 1.65, -0.95] }), piece(box(1.5, 0.6, 0.05), '#0a0f16', { at: [0, 1.75, 2.58] })]), mat: glass },
      { geo: merge([...wheels(0.36, 0.86, [-1.6, 1.6]), piece(box(1.8, 0.2, 4.9), '#14161a', { at: [0, 0.36, 0] })]), mat: matte },
      { geo: carLights(1.95, -2.6, 2.6, 0.8), mat: light },
    ];
    const bus: Part[] = [
      { geo: piece(box(2.45, 2.65, 11, 0.16), '#fff', { at: [0, 1.7, 0] }), mat: paint, tint: ['#2f9e5b', '#2a86c7', '#3aa66a'] },
      { geo: merge([piece(box(2.5, 0.95, 9.6), '#0b1118', { at: [0, 2.05, 0.2] }), piece(box(2.15, 1.25, 0.06), '#0b1118', { at: [0, 1.95, -5.5] }), piece(box(1.9, 0.8, 0.06), '#0b1118', { at: [0, 2.1, 5.5] })]), mat: glass },
      { geo: merge([...wheels(0.48, 1.08, [-3.6, 3]), piece(box(2.2, 0.3, 10.4), '#14161a', { at: [0, 0.42, 0] }), piece(box(2.46, 0.16, 10.8), '#f3f3ee', { at: [0, 1.25, 0] })]), mat: matte },
      { geo: merge([carLights(2.3, -5.56, 5.56, 0.75), piece(box(1.3, 0.2, 0.05), '#ff9a2a', { at: [0, 2.82, -5.52] }), piece(box(0.6, 0.24, 0.05), '#ff9a2a', { at: [-0.5, 2.75, 5.53] })]), mat: light },
    ];
    const p = person(false), r = person(true);
    const walker: Part[] = [
      { geo: p.top, mat: matte, tint: CLOTHES }, { geo: p.skin, mat: matte },
      { geo: leg(-0.09), mat: matte, anim: 'legA' }, { geo: leg(0.09), mat: matte, anim: 'legB' },
    ];
    const rider: Part[] = [
      { geo: scooterShape('#fff'), mat: paint, tint: ['#3fc06a', '#ff8a2a', '#e8e8e8'] }, { geo: r.top.translate(0, 0.24, 0.05), mat: matte, tint: CLOTHES },
      { geo: merge([r.skin, leg(-0.07).rotateX(0.05), leg(0.07).translate(0, 0, 0.22)]).translate(0, 0.24, 0.05), mat: matte },
      { geo: piece(box(0.08, 0.05, 0.03), '#ff1a10', { at: [0, 0.34, 0.66] }), mat: light },
    ];
    const cat: Part[] = [{
      geo: merge([
        piece(pill(0.09, 0.24).rotateX(Math.PI / 2), '#fff', { at: [0, 0.24, 0] }), piece(ball(0.09, 8), '#fff', { at: [0, 0.34, -0.24] }),
        ...[-1, 1].map((d) => piece(new THREE.ConeGeometry(0.035, 0.08, 4), '#fff', { at: [d * 0.05, 0.44, -0.24] })),
        ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => piece(tube(0.022, 0.022, 0.2, 5), '#fff', { at: [a * 0.05, 0.1, b * 0.14] })),
        piece(tube(0.018, 0.026, 0.34, 5), '#fff', { at: [0, 0.42, 0.24], rot: [0.5, 0, 0] }),
      ]).rotateY(-Math.PI / 2), mat: matte, tint: ['#e08a3c', '#2b2b30', '#d9d4c8', '#8b7a66'],
    }];
    const fallen: Part[] = [
      { geo: scooterShape('#fff').rotateZ(Math.PI / 2 - 0.12).rotateY(1.25).translate(0.3, 0.12, 0.1), mat: paint, tint: ['#3fc06a', '#ff8a2a', '#30c5d8'] },
      { geo: piece(ball(0.05, 6), '#ff3a20', { at: [-0.1, 0.3, 0] }), mat: light },
    ];
    const cone: Part[] = [{ geo: merge([
      piece(new THREE.ConeGeometry(0.17, 0.62, 12), '#ff5a1e', { at: [0, 0.35, 0] }), piece(tube(0.085, 0.12, 0.13, 12), '#fbfbf7', { at: [0, 0.38, 0] }), piece(box(0.42, 0.04, 0.42), '#e24a14', { at: [0, 0.02, 0] })]), mat: matte }];
    const pothole: Part[] = [{ geo: merge([
      piece(new THREE.CircleGeometry(0.72, 9).rotateX(-Math.PI / 2), '#4a4640', { at: [0, 0.012, 0], scale: [1, 1, 0.9] }),
      piece(new THREE.CircleGeometry(0.55, 9).rotateX(-Math.PI / 2), '#060607', { at: [0.03, 0.02, 0], scale: [1, 1, 0.85] })]), mat: matte }];
    const ramp: Part[] = [
      { geo: piece(profile([[1.2, 0.02], [-1.1, 0.62], [-1.1, 0.02]], 1.9, 0.03), '#2d3340'), mat: matte },
      { geo: merge([0, 1, 2].map((i) => piece(new THREE.ConeGeometry(0.42, 0.36, 3).rotateX(-Math.PI / 2 + 0.26), '#38f0ff', { at: [0, 0.2 + i * 0.17, 0.62 - i * 0.62], scale: [1, 0.12, 1] }))), mat: emissive(2.5) },
    ];
    const coin: Part[] = [{ geo: merge([
      piece(tube(0.27, 0.27, 0.06, 16).rotateX(Math.PI / 2), '#ffb21c'), piece(new THREE.TorusGeometry(0.27, 0.035, 4, 16), '#ffe08a'),
      piece(new THREE.CircleGeometry(0.1, 4), '#fff0b8', { at: [0, 0, 0.034] }), piece(new THREE.CircleGeometry(0.1, 4).rotateY(Math.PI), '#fff0b8', { at: [0, 0, -0.034] })]), mat: glow }];
    const battery: Part[] = [
      { geo: merge([piece(tube(0.24, 0.24, 0.18, 14), '#101820', { at: [0, 0.36, 0] }), piece(tube(0.24, 0.24, 0.1, 14), '#101820', { at: [0, -0.4, 0] }), piece(tube(0.1, 0.1, 0.12, 10), '#c8d0d6', { at: [0, 0.5, 0] })]), mat: glass },
      { geo: merge([piece(tube(0.22, 0.22, 0.62, 14), '#2dff7a'), piece(new THREE.TorusGeometry(0.55, 0.018, 6, 32), '#2dff7a')]), mat: emissive(2.2) },
    ];
    const helmet: Part[] = [
      { geo: merge([piece(new THREE.SphereGeometry(0.27, 16, 10, 0, 6.283, 0, 1.75), '#ff5a45'), piece(box(0.07, 0.05, 0.5, 0.02), '#fff4e0', { at: [0, 0.26, 0] })]), mat: paint },
      { geo: piece(new THREE.TorusGeometry(0.5, 0.018, 6, 32), '#ff8a6a'), mat: emissive(3) },
    ];

    const magnet: Part[] = [
      { geo: merge([piece(new THREE.TorusGeometry(0.2, 0.08, 10, 20, Math.PI), '#e8203f', { at: [0, 0.08, 0] }), ...[-1, 1].flatMap((d) => [
        piece(tube(0.08, 0.08, 0.2, 12), '#e8203f', { at: [d * 0.2, -0.02, 0] }), piece(tube(0.082, 0.082, 0.12, 12), '#f2f4f6', { at: [d * 0.2, -0.18, 0] })])]), mat: paint },
      { geo: piece(new THREE.TorusGeometry(0.5, 0.018, 6, 32), '#ff4a6a'), mat: emissive(3) },
    ];
    const barrier: Part[] = [
      { geo: merge([
        ...[0, 1, 2, 3, 4, 5, 6].map((i) => piece(box(0.27, 0.22, 0.05), i % 2 ? '#f6f4ee' : '#e0321f', { at: [(i - 3) * 0.27, 0.45, 0] })),
        ...[-0.75, 0.75].flatMap((x) => [piece(box(0.06, 0.5, 0.06), '#3a3f48', { at: [x, 0.25, 0] }), piece(box(0.08, 0.05, 0.6), '#3a3f48', { at: [x, 0.03, 0] })])]), mat: matte },
      { geo: merge([-0.75, 0.75].map((x) => piece(ball(0.06, 8), '#ffa21a', { at: [x, 0.61, 0] }))), mat: light },
    ];
    const pad: Part[] = [
      { geo: piece(box(1.6, 0.03, 2.4), '#141a26', { at: [0, 0.015, 0] }), mat: matte },
      { geo: merge([0, 1, 2].flatMap((i) => [-1, 1].map((d) => piece(box(0.72, 0.015, 0.2), '#ff7a1e', { at: [d * 0.27, 0.04, 0.7 - i * 0.68], rot: [0, d * -0.65, 0] })))), mat: emissive(2.5) },
    ];
    const puddle: Part[] = [{ geo: merge([[0, 0, 0.85, 1], [0.45, 0.4, 0.5, 0.8], [-0.4, -0.45, 0.45, 1]].map(([x, z, r, k], i) =>
      piece(new THREE.CircleGeometry(r, 18).rotateX(-Math.PI / 2), '#3a4c60', { at: [x, 0.014 + i * 0.002, z], scale: [1, 1, k] }))), mat: glass }];
    const flock = [[0, 0], [0.55, 0.4], [-0.6, 0.3], [0.3, -0.6], [-0.45, -0.5]];
    const gulls: Part[] = [
      { geo: merge(flock.flatMap(([x, z]) => [
        piece(ball(0.12, 8), '#f4f4f0', { at: [x, 0.2, z], scale: [0.8, 0.8, 1.6] }), piece(ball(0.07, 8), '#fbfbf8', { at: [x, 0.33, z - 0.16] }), piece(box(0.025, 0.025, 0.09), '#f0a020', { at: [x, 0.32, z - 0.26] }),
        piece(box(0.17, 0.05, 0.26), '#8c98a4', { at: [x, 0.27, z + 0.05] }), piece(box(0.09, 0.12, 0.02), '#e08a20', { at: [x, 0.06, z] })])), mat: matte },
      { geo: merge(flock.flatMap(([x, z]) => [-1, 1].map((d) => piece(box(0.5, 0.02, 0.16), '#c3ccd4', { at: [x + d * 0.28, 0.12, z], rot: [0, 0, d * 0.42] })))), mat: matte, anim: 'flap' },
    ];

    const add = (kind: Kind, max: number, parts: Part[], shadow = true) => {
      this.fleets.set(kind, { max, parts: parts.map(({ geo, mat, tint, anim }) => {
        const mesh = new THREE.InstancedMesh(geo, mat, max);
        mesh.frustumCulled = false;
        mesh.castShadow = shadow && !(mat instanceof THREE.MeshBasicMaterial);
        mesh.receiveShadow = !(mat instanceof THREE.MeshBasicMaterial);
        mesh.count = 0;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
        return { mesh, tint, anim };
      }) });
    };
    add('car', 16, sedan); add('oncoming', 24, turned(sedan)); add('van', 12, van); add('bus', 10, bus);
    add('walker', 24, walker); add('rider', 16, rider); add('cat', 8, cat); add('fallen', 14, fallen); add('cone', 16, cone);
    add('pothole', 14, pothole, false); add('ramp', 14, ramp); add('coin', 220, coin, false); add('battery', 4, battery); add('helmet', 3, helmet);
    add('magnet', 3, magnet); add('barrier', 14, barrier); add('pad', 14, pad, false); add('puddle', 14, puddle, false); add('gulls', 14, gulls);
  }

  private flipBus = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

  update(list: Entity[], s: number, t: number) {
    for (const f of this.fleets.values()) for (const p of f.parts) p.mesh.count = 0;
    const d = this.dummy;
    for (const e of list) {
      const f = this.fleets.get(e.kind)!, i = f.parts[0].mesh.count;
      if (i >= f.max) continue;
      const pickup = e.kind === 'battery' || e.kind === 'helmet' || e.kind === 'magnet', gone = e.gone;
      d.position.set(e.x, e.y, s - e.s);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(1);
      if (e.kind === 'coin') { d.position.y += 0.75; d.rotation.y = t * 3 + e.s * 0.25; }
      else if (pickup) { d.position.y += 0.95 + Math.sin(t * 2.5 + e.phase) * 0.1; d.rotation.y = t * 1.8; }
      else if (e.kind === 'walker') {
        d.rotation.y = e.v > 0 ? 0 : Math.PI;
        if (gone) { d.position.y += 0.25; d.rotation.z = Math.sign(e.vx) * -0.25; }
      } else if (e.kind === 'cat') { d.rotation.y = e.vx < 0 ? Math.PI : 0; d.position.y += gone ? Math.abs(Math.sin(t * 14)) * 0.35 : 0; }
      else if (e.kind === 'cone' && gone) { d.position.y += 0.3 + Math.abs(Math.sin(t * 9)) * 0.7; d.rotation.set(t * 11, t * 7, 0); }
      else if (e.kind === 'fallen') d.rotation.y = e.phase * 0.12;
      else if (e.v && (e.kind === 'car' || e.kind === 'van' || e.kind === 'oncoming')) d.position.y += Math.sin(t * 9 + e.phase) * 0.012;
      d.updateMatrix();
      if (e.kind === 'bus' && e.v < 0) d.matrix.multiply(this.m.makeRotationFromQuaternion(this.flipBus));
      for (const p of f.parts) {
        if (p.anim === 'flap') {   // folded on the ground, beating in the air
          this.m.makeScale(gone ? 1 : 0, gone ? Math.sin(t * 22 + e.phase) : 0, gone ? 1 : 0).setPosition(0, 0.2, 0);
          p.mesh.setMatrixAt(i, this.m.premultiply(d.matrix));
        } else if (p.anim) {
          const swing = Math.sin(t * 8 + e.phase + (p.anim === 'legA' ? 0 : Math.PI)) * (gone ? 0.9 : 0.5);
          this.m.makeRotationX(swing).setPosition(0, 0.85 - Math.cos(swing) * 0.85, -Math.sin(swing) * 0.85);
          p.mesh.setMatrixAt(i, this.m.premultiply(d.matrix));
        } else p.mesh.setMatrixAt(i, d.matrix);
        if (p.tint) p.mesh.setColorAt(i, this.color.set(p.tint[Math.floor(e.tint * p.tint.length)]));
        p.mesh.count = i + 1;
      }
    }
    for (const f of this.fleets.values()) for (const p of f.parts) {
      p.mesh.visible = p.mesh.count > 0;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
  }
}

/** The player: a scooter that leans and steers, and a rider who moves with it. */
export class Player {
  root = new THREE.Group();
  private lean = new THREE.Group(); private front = new THREE.Group(); private body = new THREE.Group();
  private helmet: THREE.Mesh; private hair: THREE.Mesh;
  private paint: THREE.MeshStandardMaterial; private strip: THREE.MeshBasicMaterial; private pool: THREE.MeshBasicMaterial; private tail: THREE.MeshBasicMaterial;
  private wheels: THREE.Mesh[] = []; private roll = 0; private yaw = 0; private crouch = 0;
  private glow = new THREE.Color('#19d8ff');

  constructor() {
    const std = (rough: number, metal: number) => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal }));
    this.paint = std(0.25, 0.5);
    const dark = std(0.55, 0.2), metal = std(0.3, 0.9), cloth = patch(new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.strip = emissive(1); this.tail = emissive(3);
    const add = (to: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = !(mat instanceof THREE.MeshBasicMaterial); m.receiveShadow = m.castShadow; m.frustumCulled = false;
      to.add(m);
      return m;
    };
    const spin = (to: THREE.Group, z: number) => {
      const spokes = [0, 1, 2, 3, 4].map((i) => piece(box(0.05, 0.1, 0.018), '#c4ccd4', { rot: [(i / 5) * Math.PI, 0, 0] }));
      const m = add(to, merge([piece(new THREE.TorusGeometry(0.112, 0.038, 10, 24).rotateY(Math.PI / 2), '#0b0c0f'), piece(wheel(0.045, 0.075, 12), '#c4ccd4'), ...spokes]), metal);
      m.position.set(0, 0.15, z);
      this.wheels.push(m);
    };
    // Deck
    add(this.lean, merge([
      piece(box(0.21, 0.085, 0.8, 0.035), '#fff', { at: [0, 0.215, 0.04] }), piece(box(0.075, 0.075, 0.24, 0.02), '#fff', { at: [0, 0.26, -0.42], rot: [0.5, 0, 0] }),
      piece(box(0.09, 0.022, 0.3, 0.01), '#fff', { at: [0, 0.325, 0.56], rot: [0.3, 0, 0] })]), this.paint);
    add(this.lean, merge([piece(box(0.17, 0.014, 0.68), '#0e1013', { at: [0, 0.264, 0.06] }), ...[-3, -2, -1, 0, 1, 2, 3].map((i) => piece(box(0.15, 0.006, 0.02), '#2a2e35', { at: [0, 0.273, 0.06 + i * 0.09] }))]), dark);
    add(this.lean, merge([-1, 1].map((d) => piece(box(0.012, 0.022, 0.7), '#fff', { at: [d * 0.108, 0.2, 0.04] }))), this.strip);
    add(this.lean, piece(box(0.1, 0.045, 0.02), '#ff1810', { at: [0, 0.335, 0.72] }), this.tail);
    spin(this.lean, 0.53);
    // Steering column: turns about the front wheel
    this.front.position.set(0, 0, -0.56);
    add(this.front, merge([
      piece(tube(0.03, 0.036, 0.98, 12), '#fff', { at: [0, 0.72, 0.1], rot: [0.2, 0, 0] }), piece(box(0.13, 0.03, 0.26, 0.012), '#fff', { at: [0, 0.3, -0.02], rot: [-0.1, 0, 0] })]), this.paint);
    add(this.front, merge([
      piece(tube(0.017, 0.017, 0.56, 10).rotateZ(Math.PI / 2), '#22262d', { at: [0, 1.2, 0.2] }), ...[-1, 1].map((d) => piece(tube(0.025, 0.025, 0.13, 10).rotateZ(Math.PI / 2), '#08090b', { at: [d * 0.235, 1.2, 0.2] })),
      piece(box(0.1, 0.05, 0.07, 0.015), '#08090b', { at: [0, 1.23, 0.19] }), ...[-1, 1].map((d) => piece(box(0.012, 0.1, 0.03), '#30353d', { at: [d * 0.055, 0.2, 0] }))]), dark);
    add(this.front, piece(ball(0.045, 10), '#eef6ff', { at: [0, 1.08, 0.11] }), emissive(9));
    spin(this.front, 0);
    this.lean.add(this.front);
    // Rider: weight back, one foot behind the other
    const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number, col: string) => {
      const dir = b.clone().sub(a), g = pill(r, Math.max(0.01, dir.length() - r * 0.6));
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      return piece(g, col);
    };
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const jeans = '#33415e', jacket = '#f2ede2', sleeve = '#e9583f';
    const parts: THREE.BufferGeometry[] = [];
    for (const [d, z] of [[-1, -0.12], [1, 0.22]] as const) {
      const hip = v(d * 0.09, 0.98, 0.12), knee = v(d * 0.12, 0.64, z - 0.12), foot = v(d * 0.055, 0.35, z);
      parts.push(limb(hip, knee, 0.082, jeans), limb(knee, foot, 0.062, jeans), piece(box(0.1, 0.09, 0.27, 0.03), '#f7f7f4', { at: [d * 0.055, 0.31, z - 0.04] }), piece(box(0.104, 0.03, 0.275), '#ff5a45', { at: [d * 0.055, 0.275, z - 0.04] }));
      const sh = v(d * 0.2, 1.42, 0.02), el = v(d * 0.265, 1.17, -0.1), hand = v(d * 0.24, 1.215, -0.35);
      parts.push(limb(sh, el, 0.06, sleeve), limb(el, hand, 0.047, sleeve), piece(ball(0.045, 8), SKIN, { at: [hand.x, hand.y, hand.z] }));
    }
    parts.push(
      piece(pill(0.165, 0.32), jacket, { at: [0, 1.24, 0.07], rot: [-0.14, 0, 0], scale: [1.12, 1, 0.8] }), piece(box(0.3, 0.1, 0.22, 0.04), jeans, { at: [0, 0.99, 0.11] }),
      piece(box(0.3, 0.4, 0.17, 0.05), '#1d7f78', { at: [0, 1.27, 0.27], rot: [-0.14, 0, 0] }), piece(box(0.24, 0.14, 0.05, 0.02), '#17625d', { at: [0, 1.19, 0.365], rot: [-0.14, 0, 0] }),
      piece(tube(0.05, 0.055, 0.1, 8), SKIN, { at: [0, 1.53, 0.02] }), piece(ball(0.12, 14), SKIN, { at: [0, 1.67, -0.02], scale: [0.92, 1.1, 1] }));
    add(this.body, merge(parts), cloth);
    add(this.body, piece(box(0.12, 0.018, 0.01), '#d9ff4a', { at: [0, 1.36, 0.372], rot: [-0.14, 0, 0], scale: [2, 1, 1] }), this.strip);
    this.helmet = add(this.body, merge([
      piece(new THREE.SphereGeometry(0.157, 20, 12, 0, 6.283, 0, 1.7), '#ff5a45', { at: [0, 1.705, 0], scale: [0.95, 1, 1.12] }),
      ...[-1, 0, 1].map((i) => piece(box(0.022, 0.012, 0.2), '#241f2b', { at: [i * 0.055, 1.86 - Math.abs(i) * 0.012, 0.01] })),
      piece(box(0.2, 0.05, 0.02, 0.008), '#10131a', { at: [0, 1.69, -0.15] })]), this.paintless());
    this.hair = add(this.body, merge([piece(ball(0.132, 12), '#2b1b12', { at: [0, 1.715, 0.02], scale: [0.98, 0.95, 1.05] }), piece(ball(0.06, 8), '#2b1b12', { at: [0, 1.82, 0.06] })]), cloth);
    this.lean.add(this.body);
    this.root.add(this.lean);
    // Light thrown on the ground by the strips
    this.pool = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, map: softDot() });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.3).rotateX(-Math.PI / 2).translate(0, 0.02, 0), this.pool);
    this.root.add(pool);
  }
  private paintless() { return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.1 })); }

  style(paint: string, glow: string) {
    this.paint.color.set(paint);
    this.paint.metalness = paint === '#d8a23a' ? 0.95 : 0.4;
    this.glow.set(glow);
  }

  update(sim: Sim, dt: number, t: number) {
    const k = Math.min(1, dt * 10), shake = sim.wobble * Math.sin(t * 38) * 0.16;
    this.roll += (-sim.vx * 0.062 - this.roll) * k;
    this.yaw += (-sim.vx * 0.055 - this.yaw) * k;
    this.crouch += ((sim.boosting ? 1 : sim.braking ? -0.6 : 0) - this.crouch) * Math.min(1, dt * 7);
    this.root.position.set(sim.x, sim.y, 0);
    this.root.rotation.set(sim.y > 0 ? THREE.MathUtils.clamp(sim.vy * 0.045, -0.3, 0.4) : 0, this.yaw * 0.6, 0);
    this.lean.rotation.z = this.roll + shake;
    this.front.rotation.y = this.yaw * 0.9 + shake;
    this.body.rotation.x = -this.crouch * 0.16;
    this.body.position.set(-this.roll * 0.12, -Math.abs(this.crouch) * 0.05 + Math.sin(t * 11) * 0.004 * Math.min(1, sim.v / 10) - (sim.y > 0 ? 0.06 : 0), this.crouch * 0.06);
    for (const w of this.wheels) w.rotation.x -= (sim.v * dt) / 0.15;
    this.helmet.visible = sim.helmet; this.hair.visible = !sim.helmet;
    this.lean.visible = sim.safe <= 0 || Math.sin(t * 28) > -0.35;
    const charge = sim.battery / sim.cap, flicker = charge < 0.2 ? 0.45 + 0.55 * Math.sin(t * 9) ** 2 : 1;
    this.strip.color.copy(this.glow).multiplyScalar((1.6 + G.uNight.value * 3 + (sim.boosting ? 4 : 0)) * flicker);
    this.pool.color.copy(this.glow).multiplyScalar((0.05 + G.uNight.value * 0.4 + (sim.boosting ? 0.8 : 0)) * flicker);
    this.tail.color.setScalar(sim.braking ? 14 : 2.5);
    G.uHead.value.x = sim.x + this.yaw * -1.2;
  }
}

function softDot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, '#fff'); r.addColorStop(0.4, '#666'); r.addColorStop(1, '#000');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Short-lived sparks and dust. */
export class Sparks {
  points: THREE.Points;
  private pos = new Float32Array(160 * 3); private col = new Float32Array(160 * 3); private vel = new Float32Array(160 * 3); private life = new Float32Array(160); private base = new Float32Array(160 * 3);
  private next = 0; private c = new THREE.Color();
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.16, map: softDot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false;
  }
  burst(x: number, y: number, z: number, n: number, color: string, power: number, spread = 4) {
    this.c.set(color).multiplyScalar(power);
    for (let k = 0; k < n; k++) {
      const i = this.next = (this.next + 1) % 160;
      this.pos.set([x, y, z], i * 3);
      this.vel.set([(Math.random() - 0.5) * spread, Math.random() * spread * 0.8, (Math.random() - 0.3) * spread], i * 3);
      this.c.toArray(this.base, i * 3);
      this.life[i] = 1;
    }
  }
  update(dt: number, speed: number) {
    for (let i = 0; i < 160; i++) {
      this.life[i] = Math.max(0, this.life[i] - dt * 1.9);
      this.vel[i * 3 + 1] -= 9 * dt;
      for (let a = 0; a < 3; a++) { this.pos[i * 3 + a] += this.vel[i * 3 + a] * dt; this.col[i * 3 + a] = this.base[i * 3 + a] * this.life[i] ** 2; }
      this.pos[i * 3 + 2] += speed * dt * 0.6;
      if (this.pos[i * 3 + 1] < 0.03) { this.pos[i * 3 + 1] = 0.03; this.vel[i * 3 + 1] *= -0.4; }
    }
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true;
  }
}
