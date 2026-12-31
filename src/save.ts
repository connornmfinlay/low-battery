import { cleanName, possible, type Run } from '../server/rules.ts';
import type { Sim, Upgrades } from './sim.ts';

export type Settings = { quality: 'auto' | 'low' | 'medium' | 'high'; sound: boolean; music: boolean; haptics: boolean; leftHanded: boolean };
export type Mission = { stat: Stat; goal: number; reward: number };
export type Save = {
  coins: number; best: number; bestDistance: number; runs: number; up: Upgrades;
  owned: string[]; paint: string; glow: string; missions: Mission[]; done: number; settings: Settings;
  /** Leaderboard: a random code made on this phone, the chosen nickname, and the public form of the code. */
  player: { id: string; name: string; tag: string } | null;
  /** The best ride not yet on the leaderboard. */
  unsent: Run | null;
};
export type Stat = 'distance' | 'coins' | 'nears' | 'combo' | 'ramps' | 'packs' | 'boost' | 'score';

export const COSTS = [120, 300, 650, 1300, 2500];
export const UPGRADES: { id: keyof Upgrades; name: string; text: string }[] = [
  { id: 'battery', name: 'Battery', text: 'Hold more charge' },
  { id: 'motor', name: 'Motor', text: 'Higher top speed' },
  { id: 'brakes', name: 'Brakes', text: 'Stop faster, recover more charge' },
];
export const PAINTS: { id: string; name: string; color: string; cost: number }[] = [
  { id: 'ink', name: 'Ink', color: '#1b2030', cost: 0 },
  { id: 'coral', name: 'Coral', color: '#ff5a45', cost: 200 },
  { id: 'mint', name: 'Mint', color: '#4fd6a8', cost: 200 },
  { id: 'sun', name: 'Sun', color: '#ffc02e', cost: 350 },
  { id: 'chalk', name: 'Chalk', color: '#f1eee6', cost: 350 },
  { id: 'gold', name: 'Gold', color: '#d8a23a', cost: 1500 },
];
export const GLOWS: { id: string; name: string; color: string; cost: number }[] = [
  { id: 'cyan', name: 'Cyan', color: '#19d8ff', cost: 0 },
  { id: 'lime', name: 'Lime', color: '#9dff3c', cost: 150 },
  { id: 'pink', name: 'Pink', color: '#ff3ea5', cost: 150 },
  { id: 'amber', name: 'Amber', color: '#ff9a1f', cost: 300 },
  { id: 'violet', name: 'Violet', color: '#8d5bff', cost: 300 },
];

const TEXT: Record<Stat, (n: number) => string> = {
  distance: (n) => `Ride ${n} m in one run`, coins: (n) => `Collect ${n} coins in one run`,
  nears: (n) => `Make ${n} close passes in one run`, combo: (n) => `Reach a ${n}× streak`,
  ramps: (n) => `Hit ${n} ramp${n > 1 ? 's' : ''} in one run`, packs: (n) => `Pick up ${n} batteries in one run`,
  boost: (n) => `Boost for ${n} seconds in one run`, score: (n) => `Score ${n} in one run`,
};
const START: Record<Stat, [number, number]> = {
  distance: [600, 400], coins: [25, 15], nears: [5, 4], combo: [3, 1], ramps: [1, 1], packs: [2, 1], boost: [6, 4], score: [2000, 1500],
};
export const missionText = (m: Mission) => TEXT[m.stat](m.goal);
export const statsOf = (r: Sim): Record<Stat, number> => ({
  distance: r.s, coins: r.coins, nears: r.nears, combo: r.bestCombo, ramps: r.ramps, packs: r.packs, boost: r.boostTime, score: r.score,
});

function newMission(level: number, not: Stat[], rand: () => number): Mission {
  const pool = (Object.keys(START) as Stat[]).filter((k) => !not.includes(k));
  const stat = pool[Math.floor(rand() * pool.length)], tier = Math.min(8, Math.floor(level / 3));
  return { stat, goal: START[stat][0] + START[stat][1] * tier, reward: 40 + tier * 20 };
}

/** Adds a finished run to the save. Returns the missions it completed. */
export function bank(save: Save, run: Sim, rand: () => number = Math.random): Mission[] {
  const stats = statsOf(run);
  save.runs++;
  save.coins += run.coins;
  save.best = Math.max(save.best, Math.floor(run.score));
  save.bestDistance = Math.max(save.bestDistance, Math.floor(run.s));
  const finished = save.missions.filter((m) => stats[m.stat] >= m.goal);
  for (const m of finished) {
    save.coins += m.reward;
    save.done++;
    const others = save.missions.filter((o) => o !== m);
    save.missions[save.missions.indexOf(m)] = newMission(save.done, [...others.map((o) => o.stat), m.stat], rand);
  }
  return finished;
}

export function fresh(): Save {
  return {
    coins: 0, best: 0, bestDistance: 0, runs: 0, up: { battery: 0, motor: 0, brakes: 0 }, owned: ['ink', 'cyan'], paint: 'ink', glow: 'cyan',
    missions: [{ stat: 'distance', goal: 600, reward: 40 }, { stat: 'nears', goal: 5, reward: 40 }, { stat: 'coins', goal: 25, reward: 40 }],
    done: 0, settings: { quality: 'auto', sound: true, music: true, haptics: true, leftHanded: false },
    player: null, unsent: null,
  };
}

/** Reads a save, ignoring anything damaged or out of range. */
export function parse(text: string | null): Save {
  const s = fresh();
  let d: any;
  try { d = JSON.parse(text || 'null'); } catch { return s; }
  if (!d || typeof d !== 'object') return s;
  const num = (v: unknown, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.floor(v))) : 0);
  for (const k of ['coins', 'best', 'bestDistance', 'runs', 'done'] as const) s[k] = num(d[k]);
  for (const k of ['battery', 'motor', 'brakes'] as const) s.up[k] = num(d.up?.[k], COSTS.length);
  const ids = [...PAINTS, ...GLOWS].map((p) => p.id);
  if (Array.isArray(d.owned)) s.owned = [...new Set([...s.owned, ...d.owned.filter((o: unknown) => ids.includes(o as string))])];
  if (PAINTS.some((p) => p.id === d.paint) && s.owned.includes(d.paint)) s.paint = d.paint;
  if (GLOWS.some((p) => p.id === d.glow) && s.owned.includes(d.glow)) s.glow = d.glow;
  if (Array.isArray(d.missions) && d.missions.length === 3 && d.missions.every((m: any) => m && Object.hasOwn(TEXT, m.stat) && num(m.goal) > 0)) {
    s.missions = d.missions.map((m: any) => ({ stat: m.stat, goal: num(m.goal), reward: num(m.reward, 1000) }));
  }
  for (const k of ['sound', 'music', 'haptics', 'leftHanded'] as const) if (typeof d.settings?.[k] === 'boolean') s.settings[k] = d.settings[k];
  if (['auto', 'low', 'medium', 'high'].includes(d.settings?.quality)) s.settings.quality = d.settings.quality;
  const hex = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
  if (hex(d.player?.id) && cleanName(d.player.name).length > 1) s.player = { id: d.player.id, name: cleanName(d.player.name), tag: hex(d.player.tag) ? d.player.tag : '' };
  if (possible(d.unsent)) s.unsent = { score: d.unsent.score, dist: d.unsent.dist, time: d.unsent.time, nears: d.unsent.nears, coins: d.unsent.coins };
  return s;
}

const KEY = 'low-battery';
export const load = () => { try { return parse(localStorage.getItem(KEY)); } catch { return fresh(); } };
export const store = (s: Save) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: play without saving */ } };
