import { EDGE_LEFT, EDGE_RIGHT, FRIENDLY, PICKUPS, PLAYER_HW, type Input, type Sim } from './sim.ts';

/** A simple rider. It plays behind the menu, and the tests use it to check the game can be survived. */
export function bot(sim: Sim): Input {
  const close = sim.entities.filter((e) => !e.gone && e.s - sim.s > -e.hl - 1.2 && e.s - sim.s < (e.kind === 'coin' ? 45 : 75));
  let best = sim.x, bestCost = Infinity;
  for (let x = EDGE_LEFT + 0.3; x <= EDGE_RIGHT - 0.2; x += 0.55) {
    let cost = Math.abs(x - sim.x) * 0.6 + (x < -3.5 ? 5 : x < 0 ? 1 : x > 3 ? 2.5 : 0);
    for (const e of close) {
      const ds = e.s - sim.s;
      const t = Math.max(0, ds - e.hl - 1) / Math.max(2, sim.v - e.v);
      const near = Math.abs(e.x + e.vx * t - x) < e.hw + PLAYER_HW + 0.35;
      // Would the path from here to x cross it?
      const crossing = ds < e.hl + 3 && (e.x - sim.x) * (e.x - x) < 0;
      if (PICKUPS.has(e.kind)) {
        if (near && t < 3) cost -= e.kind === 'coin' ? 0.8 : e.kind === 'battery' ? 14 : 8;
      } else if (FRIENDLY.has(e.kind)) {
        if (near && t < 2 && e.kind !== 'puddle') cost -= 2;
      } else if ((near && t < 3.2) || crossing) {
        cost += (e.kind === 'cat' || e.kind === 'cone' ? 4 : e.kind === 'pothole' ? 12 : e.kind === 'barrier' ? 20 : 60) / (0.35 + t);
      }
    }
    if (cost < bestCost) { bestCost = cost; best = x; }
  }
  const ahead = sim.entities.find((e) => !e.gone && !PICKUPS.has(e.kind) && !FRIENDLY.has(e.kind)
    && e.s > sim.s && e.s - sim.s - e.hl < sim.v * 0.55 && Math.abs(e.x - sim.x) < e.hw + PLAYER_HW + 0.1);
  const low = !!ahead && ahead.h < 0.8;
  return {
    move: Math.max(-0.35, Math.min(0.35, best - sim.targetX)),
    brake: !!ahead && !low && Math.abs(best - sim.x) > 1,
    boost: false,
    hop: low && ahead!.s - sim.s < sim.v * 0.3,
  };
}
