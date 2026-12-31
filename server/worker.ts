// The leaderboard. A Cloudflare Worker with a small D1 database. There are no accounts: each phone makes
// its own random code, and only a hash of it is kept. No addresses or other personal details are stored.
import { cleanName, isRude, possible } from './rules.ts';

type Statement = { bind(...v: unknown[]): Statement; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }>; run(): Promise<unknown> };
type Env = {
  DB: { prepare(sql: string): Statement; batch(s: Statement[]): Promise<unknown> };
  LIMIT?: { limit(o: { key: string }): Promise<{ success: boolean }> };
};
type Row = { player: string; name: string; score: number; dist: number };

const HEAD = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: HEAD });
/** Weeks start on Monday, UTC. Week 0 holds everyone's best ever. */
export const weekOf = (ms: number) => Math.floor((ms / 864e5 + 3) / 7);
const hash = async (id: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

async function place(env: Env, player: string, week: number) {
  const mine = await env.DB.prepare('SELECT name, score, dist FROM scores WHERE player = ? AND week = ?').bind(player, week).first<Row>();
  if (!mine) return null;
  const above = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE week = ? AND score > ?').bind(week, mine.score).first<{ n: number }>();
  return { ...mine, rank: above!.n + 1 };
}

export default {
  async fetch(req: Request, env: Env, _ctx?: unknown, now = Date.now()): Promise<Response> {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEAD });
    const url = new URL(req.url), path = url.pathname.replace(/^\/api/, ''), week = weekOf(now);
    try {
      if (req.method === 'GET' && path === '/scores') {
        const which = url.searchParams.get('period') === 'all' ? 0 : week, tag = url.searchParams.get('me') || '';
        const { results } = await env.DB.prepare('SELECT player, name, score, dist FROM scores WHERE week = ? ORDER BY score DESC, at LIMIT 25').bind(which).all<Row>();
        let last = -1, rank = 0;
        const top = results.map((r, i) => { if (r.score !== last) { rank = i + 1; last = r.score; } return { rank, name: r.name, score: r.score, dist: r.dist, me: r.player === tag }; });
        return reply({ top, me: /^[0-9a-f]{32}$/.test(tag) ? await place(env, tag, which) : null });
      }
      if (req.method !== 'POST' || !['/scores', '/remove'].includes(path)) return reply({ error: 'not found' }, 404);

      // The address is only used to slow down floods. It is never stored.
      const from = req.headers.get('cf-connecting-ip') || 'local';
      if (env.LIMIT && !(await env.LIMIT.limit({ key: from })).success) return reply({ error: 'slow down' }, 429);
      const text = await req.text();
      let b: any = null;
      if (text.length < 1000) try { b = JSON.parse(text); } catch { /* handled below */ }
      if (typeof b?.id !== 'string' || !/^[0-9a-f]{32}$/.test(b.id)) return reply({ error: 'bad request' }, 400);
      const player = await hash(b.id);
      if (path === '/remove') {
        await env.DB.prepare('DELETE FROM scores WHERE player = ?').bind(player).run();
        return reply({ ok: true });
      }

      const name = cleanName(b.name);
      if (name.length < 2 || isRude(name)) return reply({ error: 'name' }, 422);
      if (b.run && !possible(b.run)) return reply({ error: 'run' }, 422);
      const todo = [env.DB.prepare('UPDATE scores SET name = ? WHERE player = ?').bind(name, player)];
      if (b.run) {
        const save = env.DB.prepare(`INSERT INTO scores (player, week, name, score, dist, at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (player, week) DO UPDATE SET score = excluded.score, dist = excluded.dist, at = excluded.at WHERE excluded.score > scores.score`);
        for (const w of [0, week]) todo.push(save.bind(player, w, name, b.run.score, b.run.dist, now));
        todo.push(env.DB.prepare('DELETE FROM scores WHERE week > 0 AND week < ?').bind(week - 4));
      }
      await env.DB.batch(todo);
      return reply({ tag: player, week: await place(env, player, week), all: await place(env, player, 0) });
    } catch (e) {
      console.error(e);
      return reply({ error: 'server' }, 500);
    }
  },
};
