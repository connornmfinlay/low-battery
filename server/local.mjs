// Runs the real leaderboard code against a database in memory, for tests and for `npm run dev`.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.ts';

export function localBoard() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql) => {
    const make = (v) => ({
      bind: (...n) => make(n), first: async () => db.prepare(sql).get(...v) ?? null, all: async () => ({ results: db.prepare(sql).all(...v) }), run: async () => db.prepare(sql).run(...v),
    });
    return make([]);
  };
  const env = { DB: { prepare, batch: async (list) => { for (const s of list) await s.run(); } } };
  return {
    db, env, call: (path, body, now) => worker.fetch(new Request(`http://localhost${path}`, body === undefined ? {} : { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), env, undefined, now),
    /** For Node's own web server. */
    async handle(q, r) {
      let body = '';
      for await (const c of q) body += c;
      const out = await worker.fetch(new Request(`http://localhost${q.url}`, { method: q.method, body: body || undefined }), env);
      r.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()));
    },
  };
}
