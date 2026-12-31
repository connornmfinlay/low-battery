import { cleanName, isRude, possible, type Run } from '../server/rules.ts';
import { store, type Save } from './save.ts';
import type { Sim } from './sim.ts';

const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const SERVER = LOCAL ? '/api' : 'https://low-battery-scores.low-battery-game.workers.dev';

export type Place = { rank: number; name: string; score: number; dist: number; me?: boolean };
export type Top = { top: Place[]; me: Place | null };
export type Sent = { week: Place | null; all: Place | null };

/** The online leaderboard. A ride that cannot be sent is kept on the phone until it can. */
export class Board {
  private save: Save;
  constructor(save: Save) { this.save = save; }

  private async ask(path: string, body?: unknown) {
    if (!navigator.onLine) throw new Error('offline');
    const r = await fetch(SERVER + path, { signal: AbortSignal.timeout(8000), ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    return d;
  }

  /** Remember the best ride that has not been sent yet. */
  keep(sim: Sim) {
    const run: Run = { score: Math.floor(sim.score), dist: Math.floor(sim.s), time: Math.ceil(sim.time), nears: sim.nears, coins: sim.coins };
    if (!possible(run) || run.score <= (this.save.unsent?.score ?? 0)) return;
    this.save.unsent = run;
    store(this.save);
  }

  /** Returns why the name cannot be used, or nothing if it was taken. */
  rename(raw: string): string | undefined {
    const name = cleanName(raw);
    if (name.length < 2) return 'Use 2 to 14 letters or numbers';
    if (isRude(name)) return 'Please pick another name';
    this.save.player ??= { id: [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''), name, tag: '' };
    this.save.player.name = name;
    store(this.save);
    return undefined;
  }

  async send(): Promise<Sent> {
    const p = this.save.player, run = this.save.unsent;
    if (!p) throw new Error('no name');
    try {
      const d = await this.ask('/scores', { id: p.id, name: p.name, run });
      p.tag = d.tag;
      if (this.save.unsent === run) this.save.unsent = null;
      store(this.save);
      return d;
    } catch (e) {
      // The server will never accept this ride, so do not keep trying.
      if ((e as Error).message === 'run' && this.save.unsent === run) { this.save.unsent = null; store(this.save); }
      throw e;
    }
  }

  top(period: 'week' | 'all'): Promise<Top> { return this.ask(`/scores?period=${period}${this.save.player?.tag ? `&me=${this.save.player.tag}` : ''}`); }

  async leave() {
    if (this.save.player) await this.ask('/remove', { id: this.save.player.id });
    this.save.player = null;
    store(this.save);
  }
}
