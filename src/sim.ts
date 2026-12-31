/** The rules of the game. No graphics or browser code in here, so it can be tested on its own. */

export type Kind =
  | 'car' | 'van' | 'bus' | 'oncoming' | 'rider' | 'walker' | 'cat'
  | 'pothole' | 'fallen' | 'cone' | 'ramp' | 'coin' | 'battery' | 'helmet'
  | 'barrier' | 'pad' | 'puddle' | 'gulls' | 'magnet';

export type Entity = {
  id: number; kind: Kind; s: number; x: number; y: number; v: number; vx: number;
  /** Half width, half length and height, in metres. */
  hw: number; hl: number; h: number;
  tint: number; phase: number; done: boolean; gone: boolean;
  /** Part of a jump's coins: how long after take-off it is reached, measured from a point on the street. */
  arc?: { from: number; t: number; lead: number };
};

export type Input = { move: number; brake: boolean; boost: boolean; hop: boolean };
export type Upgrades = { battery: number; motor: number; brakes: number };
export type GameEvent =
  | { type: 'coin' | 'battery' | 'helmet' | 'crash' | 'pothole' | 'ramp' | 'land' | 'hop' | 'cat' | 'cone' | 'walker' | 'low' | 'empty' | 'pad' | 'puddle' | 'gulls' | 'magnet' }
  | { type: 'near'; combo: number; points: number }
  | { type: 'over'; reason: 'crash' | 'battery' };

/** Lane centres: oncoming traffic, your side of the road, bike path, promenade. */
export const LANES = [-5.25, -1.75, 1.5, 5.4];
export const EDGE_LEFT = -6.6, EDGE_RIGHT = 7.3;
export const PLAYER_HW = 0.3, PLAYER_HL = 0.6;
export const VIEW = 230;

const SIZE: Record<Kind, [number, number, number]> = {
  car: [0.92, 2.1, 1.5], van: [1, 2.6, 2.3], bus: [1.25, 5.6, 3.1], oncoming: [0.92, 2.1, 1.5],
  rider: [0.35, 0.65, 1.8], walker: [0.3, 0.3, 1.7], cat: [0.3, 0.3, 0.4],
  pothole: [0.6, 0.6, 0.1], fallen: [0.7, 0.4, 0.55], cone: [0.22, 0.22, 0.7], ramp: [1, 1.2, 0.5],
  coin: [0.55, 0.5, 1.6], battery: [0.75, 0.6, 1.9], helmet: [0.75, 0.6, 1.9], magnet: [0.75, 0.6, 1.9],
  barrier: [0.95, 0.15, 0.6], pad: [0.8, 1.2, 0.2], puddle: [0.85, 0.8, 0.1], gulls: [1, 0.9, 0.6],
};
const SOLID = new Set<Kind>(['car', 'van', 'bus', 'oncoming', 'rider', 'fallen', 'barrier']);
const DODGE = new Set<Kind>(['car', 'van', 'bus', 'oncoming', 'rider', 'walker']);
export const PICKUPS = new Set<Kind>(['coin', 'battery', 'helmet', 'magnet']);
/** Fine, or even good, to ride over. */
export const FRIENDLY = new Set<Kind>(['ramp', 'pad', 'puddle', 'gulls']);

const GRAVITY = 15, HOP = 5.2, LAUNCH = 8.6;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Riding closer to traffic scores more. */
export const zoneOf = (x: number) => (x < -3.5 ? 0 : x < 0 ? 1 : x < 3 ? 2 : 3);
export const ZONE_MULT = [4, 2, 1, 1];

export class Sim {
  s = 0; x = LANES[2]; targetX = LANES[2]; vx = 0; y = 0; vy = 0; v = 6;
  cap: number; battery: number;
  helmet = true; safe = 0; wobble = 0;
  boosting = false; braking = false;
  score = 0; coins = 0; combo = 0; comboLeft = 0; nears = 0; bestCombo = 0; ramps = 0; boostTime = 0; packs = 0; time = 0;
  over: null | 'crash' | 'battery' = null;
  entities: Entity[] = [];
  events: GameEvent[] = [];
  up: Upgrades;
  private rand: () => number;
  magnet = 0; surge = 0; slip = 0;
  private nextRow = 45; private nextCoins = 25; private nextPack = 190; private nextHelmet = 1100; private nextExtra = 60; private nextMagnet = 320;
  /** Where each lane is free again after a ramp, so you never land on something. */
  private landing = [0, 0, 0, 0];
  private id = 1; private lowSaid = false;

  constructor(seed: number, up: Upgrades) {
    this.rand = rng(seed);
    this.up = up;
    this.cap = 100 + up.battery * 18;
    this.battery = this.cap;
    this.spawn();
  }

  topSpeed() {
    const base = 13 + this.up.motor * 0.9 + Math.min(7, this.s / 700);
    if (zoneOf(this.x) === 3 && this.y < 0.1) return Math.min(base, 10);   // pedestrian slow zone
    return this.boosting || this.surge > 0 ? base + 8 : base;
  }

  step(dt: number, inp: Input) {
    if (this.over) return;
    this.time += dt;
    this.braking = inp.brake;
    this.boosting = inp.boost && !inp.brake && this.battery > 0;
    if (this.boosting) this.boostTime += dt;
    this.magnet = Math.max(0, this.magnet - dt); this.surge = Math.max(0, this.surge - dt); this.slip = Math.max(0, this.slip - dt);

    // Speed and battery. Accelerating costs charge; braking gives some of it back.
    const top = this.topSpeed(), before = this.v;
    if (inp.brake) {
      this.v = Math.max(3.5, this.v - (13 + this.up.brakes) * dt);
      this.battery += Math.max(0, before - this.v) * (0.32 + this.up.brakes * 0.05);
    } else if (this.battery <= 0) {
      this.v -= 2.6 * dt;
    } else if (this.v < top) {
      this.v = Math.min(top, this.v + (this.boosting || this.surge > 0 ? 13 : 5.5) * dt);
      if (this.surge <= 0) this.battery -= (this.v - before) * 0.4;   // boost pads are free
    } else {
      this.v = Math.max(top, this.v - 9 * dt);
    }
    this.battery -= (0.45 + 1.15 * (this.v / 14) ** 2 + (this.boosting ? 4.5 : 0)) * dt;
    this.battery = clamp(this.battery, 0, this.cap);
    if (this.battery < this.cap * 0.2 && !this.lowSaid) { this.lowSaid = true; this.events.push({ type: 'low' }); }
    if (this.battery > this.cap * 0.3) this.lowSaid = false;

    // Steering: follow the finger, limited by how fast a scooter can cut across.
    this.targetX = clamp(this.targetX + inp.move, EDGE_LEFT, EDGE_RIGHT);
    const want = clamp((this.targetX - this.x) * 9, -9.5, 9.5);
    this.vx += (want - this.vx) * Math.min(1, dt * (this.y > 0.05 ? 5 : this.slip > 0 ? 3.5 : 16));
    this.x = clamp(this.x + this.vx * dt, EDGE_LEFT, EDGE_RIGHT);

    // Hopping
    if (inp.hop && this.y <= 0.001) { this.vy = HOP; this.events.push({ type: 'hop' }); }
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.vy = 0; this.events.push({ type: 'land' }); }
    }

    this.s += this.v * dt;
    this.score += this.v * dt * ZONE_MULT[zoneOf(this.x)];
    this.safe = Math.max(0, this.safe - dt);
    this.wobble = Math.max(0, this.wobble - dt * 1.6);
    if (this.combo && (this.comboLeft -= dt) <= 0) this.combo = 0;

    for (const e of this.entities) {
      e.s += e.v * dt;
      e.x += e.vx * dt;
      if (e.arc) {
        // A faster scooter flies further, so stretch the coins to fit until the jump begins.
        const v = Math.max(9, this.v);
        if (this.s < e.arc.from - v * e.arc.lead) e.s = e.arc.from + v * (e.arc.t - e.arc.lead);
      }
      if (e.kind === 'gulls' && e.gone) e.y += 5 * dt;
      if (e.kind === 'coin' && this.magnet > 0 && e.s - this.s < 13) {
        const pull = Math.min(1, dt * 9);
        e.arc = undefined; e.x += (this.x - e.x) * pull; e.y += (this.y - e.y) * pull;
      }
      if (e.vx && !e.gone && (e.x < 3.4 || e.x > 7.4)) e.vx = -e.vx;
      if (!e.gone) this.touch(e, dt);
    }
    this.entities = this.entities.filter((e) => e.s > this.s - 14 && !(e.gone && PICKUPS.has(e.kind)));
    this.spawn();
    if (this.battery <= 0 && this.v < 1.2) this.end('battery');
  }

  /** Start part-way along the street. */
  skipTo(s: number) {
    this.s = s;
    this.nextRow = s + 45; this.nextCoins = s + 25; this.nextPack = s + 190; this.nextHelmet = s + 900; this.nextExtra = s + 60; this.nextMagnet = s + 320; this.landing = [0, 0, 0, 0];
    this.entities = [];
    this.spawn();
  }

  private end(reason: 'crash' | 'battery') {
    this.over = reason;
    this.v = 0;
    this.events.push({ type: 'over', reason });
  }

  private touch(e: Entity, dt: number) {
    const ds = e.s - this.s, dx = Math.abs(e.x - this.x);
    // Count the distance closed in this step too, so nothing is skipped at high speed.
    const reach = e.hl + PLAYER_HL + Math.abs(this.v - e.v) * dt * 0.5;
    const overlap = Math.abs(ds) < reach && dx < e.hw + PLAYER_HW;

    if (overlap && this.y < e.y + e.h && !(e.kind === 'coin' && this.y + 1.8 < e.y)) return this.hit(e);

    if (!e.done && ds < -reach && DODGE.has(e.kind)) {
      e.done = true;
      const gap = dx - e.hw - PLAYER_HW;
      if (gap < 0.95 && this.v > 7) {
        this.combo++; this.comboLeft = 4.5; this.nears++;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        const points = 40 * Math.min(this.combo, 10);
        this.score += points;
        this.battery = Math.min(this.cap, this.battery + 1.6);
        this.events.push({ type: 'near', combo: this.combo, points });
      }
    }
  }

  private hit(e: Entity) {
    switch (e.kind) {
      case 'coin': e.gone = true; this.coins++; this.score += 10; this.events.push({ type: 'coin' }); return;
      case 'battery':
        e.gone = true; this.packs++; this.battery = Math.min(this.cap, this.battery + 40); this.events.push({ type: 'battery' }); return;
      case 'helmet': e.gone = true; this.helmet = true; this.score += 150; this.events.push({ type: 'helmet' }); return;
      case 'magnet': e.gone = true; this.magnet = 9; this.events.push({ type: 'magnet' }); return;
      case 'pad': e.gone = true; this.surge = 1.3; this.score += 50; this.events.push({ type: 'pad' }); return;
      case 'puddle': e.gone = true; this.slip = 0.7; this.events.push({ type: 'puddle' }); return;
      case 'gulls':   // they always get away too
        e.gone = true; e.v = this.v + 4; e.vx = 2; this.score += 60; this.events.push({ type: 'gulls' }); return;
      case 'ramp':
        e.gone = true; this.vy = LAUNCH; this.y = Math.max(this.y, 0.05); this.ramps++; this.score += 120; this.events.push({ type: 'ramp' }); return;
      case 'cat':   // cats always get away
        e.gone = true; e.vx = 9; e.v = 3; this.wobble = 0.5; this.events.push({ type: 'cat' }); return;
      case 'walker':   // people jump clear; you lose speed, your streak and some coins
        e.gone = true; e.vx = e.x < this.x ? -4 : 4; this.v *= 0.5; this.combo = 0; this.wobble = 1;
        this.coins = Math.max(0, this.coins - 5); this.events.push({ type: 'walker' }); return;
      case 'pothole': e.gone = true; this.v *= 0.72; this.wobble = 1; this.battery = Math.max(0, this.battery - 3); this.events.push({ type: 'pothole' }); return;
      case 'cone': e.gone = true; e.v = this.v + 5; this.v *= 0.85; this.wobble = 0.6; this.events.push({ type: 'cone' }); return;
    }
    if (!SOLID.has(e.kind) || this.safe > 0) return;
    this.combo = 0;
    this.wobble = 1;
    this.events.push({ type: 'crash' });
    if (!this.helmet) return this.end('crash');
    this.helmet = false;
    this.safe = 2.4;
    this.v *= 0.4;
  }

  private add(kind: Kind, s: number, x: number, extra: Partial<Entity> = {}) {
    const [hw, hl, h] = SIZE[kind];
    this.entities.push({
      id: this.id++, kind, s, x, y: 0, v: 0, vx: 0, hw, hl, h, tint: this.rand(), phase: this.rand() * 6.28, done: false, gone: false, ...extra,
    });
  }

  private clear(s: number, x: number, len: number) {
    return !this.entities.some((e) => Math.abs(e.x - x) < 1.6 && Math.abs(e.s - s) < len + e.hl);
  }

  /** Coins along the path the scooter flies. `lead` is how long before `from` it takes off. */
  private arc(from: number, x: number, up: number, lead: number, n: number) {
    const air = (2 * up) / GRAVITY;
    for (let i = 0; i < n; i++) {
      const t = air * (0.1 + (0.8 * i) / (n - 1));
      this.add('coin', from + 13 * (t - lead), x, { y: up * t - (GRAVITY / 2) * t * t, arc: { from, t, lead } });
    }
  }

  private ramp(lane: number, s: number) {
    this.add('ramp', s, LANES[lane]);
    this.arc(s - SIZE.ramp[1] - PLAYER_HL, LANES[lane], LAUNCH, 0, 14);
    this.landing[lane] = s + 38;
  }

  /** Smaller things between the main rows. None of them can block the way. */
  private extra(s: number) {
    const r = this.rand(), lane = r < 0.22 ? 1 : this.rand() < 0.5 ? 2 : 3, x = LANES[lane];
    if (s < this.landing[lane] || !this.clear(s, x, 6)) return;
    if (r < 0.1 || (r >= 0.22 && r < 0.34)) this.add('pad', s, x);
    else if (r < 0.46) this.add('puddle', s, x + (this.rand() - 0.5));
    else if (r < 0.68) { this.add('barrier', s, x); this.arc(s, x, HOP, HOP / GRAVITY, 8); }
    else if (r < 0.86) this.add('gulls', s, x);
    else this.ramp(lane, s);
  }

  private spawn() {
    const horizon = this.s + VIEW, r = this.rand;
    while (this.nextRow < horizon) {
      const s = this.nextRow, hard = clamp(s / 4500, 0, 1);
      this.nextRow += (23 - 8 * hard) * (0.8 + r() * 0.4);
      // Always leave at least one lane free, and never block both safe lanes at once.
      const lanes = [0, 1, 2, 3].sort(() => r() - 0.5).slice(0, 1 + Math.floor(r() * (1.4 + 1.6 * hard)));
      const blocked = lanes.includes(2) && lanes.includes(3) ? lanes.filter((l) => l !== (r() < 0.5 ? 2 : 3)) : lanes;
      for (const l of blocked) if (s > this.landing[l]) this.fill(l, s);
    }
    while (this.nextExtra < horizon) {
      this.extra(this.nextExtra);
      this.nextExtra += 17 + r() * 12;
    }
    while (this.nextCoins < horizon) {
      const s = this.nextCoins, x = LANES[Math.floor(r() * 4)], n = 6 + Math.floor(r() * 5);
      if (this.clear(s + n * 0.8, x, n * 0.8)) for (let i = 0; i < n; i++) this.add('coin', s + i * 1.6, x);
      this.nextCoins += 34 + r() * 26;
    }
    while (this.nextPack < horizon) {
      this.add('battery', this.nextPack, LANES[Math.floor(r() * 4)]);
      this.nextPack += 250 + Math.min(170, this.nextPack / 28) + r() * 60;
    }
    while (this.nextMagnet < horizon) {
      this.add('magnet', this.nextMagnet, LANES[1 + Math.floor(r() * 3)]);
      this.nextMagnet += 480 + r() * 300;
    }
    while (this.nextHelmet < horizon) {
      this.add('helmet', this.nextHelmet, LANES[r() < 0.6 ? 1 : 0]);
      this.nextHelmet += 1300 + r() * 500;
    }
  }

  private fill(lane: number, s: number) {
    const r = this.rand(), x = LANES[lane];
    if (lane === 0) {
      const bus = r < 0.18;
      if (this.clear(s, x, bus ? 13 : 9)) this.add(bus ? 'bus' : 'oncoming', s, x, { v: -10 });
    } else if (lane === 1) {
      if (r < 0.16) { this.add('pothole', s, x + (r < 0.08 ? -0.6 : 0.6)); return; }
      const kind = r < 0.28 ? 'bus' : r < 0.48 ? 'van' : 'car';
      if (this.clear(s, x, kind === 'bus' ? 14 : 10)) this.add(kind, s, x, { v: 7.5 });
    } else if (lane === 2) {
      // Other riders keep right on the path; things left lying about are on the left.
      if (r < 0.42) this.add('rider', s, 2.25, { v: 5 });
      else if (r < 0.62) this.add('fallen', s, 0.85);
      else if (r < 0.74) this.add('pothole', s, 0.9);
      else if (r < 0.87) { this.add('cone', s, 0.6); this.add('cone', s + 1.4, 1.2); }
      else this.ramp(2, s);
    } else if (r < 0.7) {
      this.add('walker', s, 4 + r * 4, { v: r < 0.35 ? 1.2 : -1.2, vx: r < 0.15 ? 0.8 : 0 });
      if (r > 0.5) this.add('walker', s + 0.5, 4 + r * 4 - 0.9, { v: -1.2 });
    } else if (r < 0.85) this.add('cat', s, x, { vx: 0.6 });
    else this.add('fallen', s, x);
  }
}
