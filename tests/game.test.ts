import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bot } from '../src/bot.ts';
import { bank, fresh, parse } from '../src/save.ts';
import { EDGE_LEFT, EDGE_RIGHT, LANES, Sim, type Entity, type Input } from '../src/sim.ts';

const UP = { battery: 0, motor: 0, brakes: 0 };
const idle: Input = { move: 0, brake: false, boost: false, hop: false };
const empty = () => { const s = new Sim(1, UP); s.entities = []; (s as any).spawn = () => {}; return s; };
const put = (s: Sim, e: Partial<Entity>) => s.entities.push({ id: 1, kind: 'car', s: 12, x: s.x, y: 0, v: 0, vx: 0, hw: 0.9, hl: 2, h: 1.5, tint: 0, phase: 0, done: false, gone: false, ...e });
const ride = (s: Sim, secs: number, inp: Partial<Input> = {}) => { for (let t = 0; t < secs && !s.over; t += 1 / 60) s.step(1 / 60, { ...idle, ...inp }); };

test('the battery runs out and ends the run', () => {
  const s = empty();
  ride(s, 300);
  assert.equal(s.over, 'battery');
  assert.ok(s.time > 35 && s.time < 120, `lasted ${s.time}`);
});

test('braking gives back charge, but less than speeding up costs', () => {
  const s = empty();
  ride(s, 5);
  const before = s.battery;
  ride(s, 0.5, { brake: true });
  assert.ok(s.battery > before);
  const cycle = empty();
  for (let i = 0; i < 40; i++) { ride(cycle, 1); ride(cycle, 0.6, { brake: true }); }
  assert.ok(cycle.battery < cycle.cap * 0.75);
});

test('a helmet saves you once', () => {
  const s = empty();
  put(s, {});
  ride(s, 2);
  assert.equal(s.helmet, false);
  assert.equal(s.over, null);
  ride(s, 3);
  put(s, { s: s.s + 12 });
  ride(s, 3);
  assert.equal(s.over, 'crash');
});

test('hopping clears low things but not cars', () => {
  for (const [kind, h, ok] of [['fallen', 0.55, true], ['car', 1.5, false]] as const) {
    const s = empty();
    s.v = 13;
    put(s, { kind, h, hl: 0.4, s: 5 });
    s.step(1 / 60, { ...idle, hop: true });
    ride(s, 1);
    assert.equal(s.helmet, ok, kind);
  }
});

test('close passes build a streak; wide ones do not', () => {
  const s = empty();
  ride(s, 1);
  put(s, { s: s.s + 12, x: s.x + 1.7 });
  put(s, { s: s.s + 24, x: s.x - 1.7 });
  put(s, { s: s.s + 36, x: s.x + 4 });
  ride(s, 5);
  assert.equal(s.nears, 2);
  assert.equal(s.bestCombo, 2);
});

test('jump coins sit close together on the path really flown, at any speed', () => {
  for (const v of [8, 13, 20, 28]) for (const kind of ['ramp', 'barrier'] as const) {
    const s = empty(), n = kind === 'ramp' ? 14 : 8;
    s.topSpeed = () => v; s.v = v;
    if (kind === 'ramp') (s as any).ramp(2, 60);
    else { put(s, { kind, s: 60, x: LANES[2], hw: 0.95, hl: 0.15, h: 0.6 }); (s as any).arc(60, LANES[2], 5.2, 5.2 / 15, n); }
    let gap = 0;
    while (s.s < 110) {
      const coins = s.entities.filter((e) => e.kind === 'coin').map((e) => e.s).sort((a, b) => a - b);
      if (coins.length === n) gap = Math.max(...coins.slice(1).map((c, i) => c - coins[i]));
      s.battery = s.cap;
      s.step(1 / 60, { ...idle, hop: kind === 'barrier' && s.y === 0 && s.s < 60 && s.s >= 60 - v * 0.347 });
    }
    assert.equal(s.coins, n, `${kind} at ${v} m/s`);
    assert.equal(s.helmet, true);
    assert.ok(gap <= Math.max(9, v) * 0.08, `${kind} at ${v} m/s: ${gap} m apart`);
  }
});

test('a boost pad is free speed, a magnet pulls coins in, and gulls and puddles never hurt', () => {
  const s = empty();
  ride(s, 3);
  const v = s.v;
  for (const kind of ['pad', 'gulls', 'puddle', 'magnet'] as const) put(s, { kind, s: s.s + 3, h: 0.5 });
  ride(s, 0.9);
  assert.ok(s.v > v + 4 && s.magnet > 0 && s.helmet);
  for (let i = 0; i < 5; i++) put(s, { kind: 'coin', s: s.s + 20 + i, x: s.x + 4, hw: 0.55, hl: 0.5, h: 1.6 });
  ride(s, 3);
  assert.equal(s.coins, 5);
});

test('nothing is skipped at top speed on a slow phone', () => {
  for (let i = 0; i < 40; i++) {
    const s = empty();
    s.v = 30;
    put(s, { kind: 'coin', hw: 0.55, hl: 0.5, s: 10 + i * 0.03 });
    for (let k = 0; k < 40; k++) s.step(1 / 30, { ...idle, boost: true });
    assert.equal(s.coins, 1);
  }
});

test('the bot can survive, and state stays sane over 60 long rides', () => {
  const dist: number[] = [], ends: Record<string, number> = {};
  for (let seed = 0; seed < 60; seed++) {
    const s = new Sim(seed, UP);
    while (!s.over && s.time < 600) {
      s.step(1 / 60, bot(s));
      s.events.length = 0;
      assert.ok(Number.isFinite(s.s + s.x + s.y + s.v + s.battery + s.score));
      assert.ok(s.x >= EDGE_LEFT && s.x <= EDGE_RIGHT && s.battery >= 0 && s.battery <= s.cap && s.y >= 0);
      assert.ok(s.entities.length < 420);
    }
    dist.push(s.s);
    ends[s.over ?? 'time'] = (ends[s.over ?? 'time'] || 0) + 1;
  }
  dist.sort((a, b) => a - b);
  console.log('bot metres: worst', dist[0] | 0, 'median', dist[30] | 0, 'best', dist[59] | 0, ends);
  assert.ok(dist[30] > 800);
});

test('there is always a battery coming up, at the start and late in a ride', () => {
  for (const from of [0, 2000, 8000]) for (let seed = 0; seed < 20; seed++) {
    const s = new Sim(seed, UP), at = new Set<number>();
    if (from) s.skipTo(from);
    for (; s.s < from + 1500; s.s += 20) { (s as any).spawn(); for (const e of s.entities) if (e.kind === 'battery') at.add(e.s); s.entities = s.entities.filter((e) => e.s > s.s); }
    const all = [from, ...at].sort((a, b) => a - b);
    for (let i = 1; i < all.length; i++) assert.ok(all[i] - all[i - 1] <= 270);
  }
});

test('vehicles in a lane never overlap when they appear', () => {
  for (let seed = 0; seed < 30; seed++) {
    const s = new Sim(seed, UP);
    s.s = 5000; (s as any).spawn();
    const cars = s.entities.filter((e) => ['car', 'van', 'bus', 'oncoming'].includes(e.kind));
    for (const a of cars) for (const b of cars) if (a !== b && a.x === b.x) assert.ok(Math.abs(a.s - b.s) > a.hl + b.hl);
  }
});

test('saves survive damage, and missions pay out', () => {
  assert.deepEqual(parse('{broken'), fresh());
  assert.deepEqual(parse('[]'), fresh());
  const s = parse(JSON.stringify({ coins: -5, up: { battery: 99 }, paint: 'gold', missions: [1], settings: { quality: 'x' } }));
  assert.equal(s.coins, 0); assert.equal(s.up.battery, 5); assert.equal(s.paint, 'ink'); assert.equal(s.missions.length, 3);
  const run = empty(); run.s = 700; run.coins = 30;
  const save = fresh();
  assert.equal(bank(save, run, () => 0.5).length, 2);
  assert.equal(save.coins, 110);
  assert.equal(new Set(save.missions.map((m) => m.stat)).size, 3);
  assert.deepEqual(parse(JSON.stringify(save)), save);
});
