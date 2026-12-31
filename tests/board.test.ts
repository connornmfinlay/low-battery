import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localBoard } from '../server/local.mjs';
import { cleanName, isRude, possible } from '../server/rules.ts';
import { weekOf } from '../server/worker.ts';
import { bot } from '../src/bot.ts';
import { Sim } from '../src/sim.ts';

const id = (n: number) => n.toString(16).padStart(32, '0');
const run = (score: number) => ({ score, dist: 1000, time: 90, nears: 10, coins: 30 });
const NOW = Date.UTC(2027, 0, 6, 12), WEEK = 7 * 864e5;

test('every real ride is accepted, and made-up ones are not', () => {
  for (let seed = 0; seed < 16; seed++) {
    const s = new Sim(seed, seed % 2 ? { battery: 5, motor: 5, brakes: 5 } : { battery: 0, motor: 0, brakes: 0 });
    while (!s.over && s.time < 200) s.step(1 / 60, { ...bot(s), boost: seed % 4 > 1 });
    const r = { score: Math.floor(s.score), dist: Math.floor(s.s), time: Math.ceil(s.time), nears: s.nears, coins: s.coins };
    assert.ok(possible(r), JSON.stringify(r));
  }
  for (const bad of [null, {}, { ...run(100), score: 999999 }, { ...run(100), dist: 90000 }, { ...run(100), nears: 5000 }, { ...run(100), score: 1.5 }, { ...run(100), score: '9' }, { ...run(0) }, { ...run(100), coins: -1 }]) assert.ok(!possible(bad), JSON.stringify(bad));
});

test('names are tidied and rude ones refused', () => {
  assert.equal(cleanName('  <i>Dan</i>   99 '), 'iDani 99');
  assert.equal(cleanName('דנה'), 'דנה');
  assert.equal(cleanName('x'.repeat(50)).length, 14);
  for (const n of ['Fuck', 'f u c k', 'FuuuCK', 'sh1t', 'Shìt']) assert.ok(isRude(n), n);
  for (const n of ['Dana', 'Scooter Sam', 'Cassie', 'Speedy 7', 'יוסי']) assert.ok(!isRude(n), n);
});

test('the server ranks each player once, by week and for all time', async () => {
  const b = localBoard(), send = async (n: number, name: string, score: number, now = NOW) => (await b.call('/scores', { id: id(n), name, run: run(score) }, now)).json();
  await send(1, 'Ann', 500); await send(2, 'Ben', 900); await send(3, 'Cat', 700);
  await send(1, 'Ann', 300);     // a worse ride changes nothing
  const ann = await send(1, 'Annie', 800);
  assert.equal(ann.week.rank, 2); assert.equal(ann.week.score, 800);
  const list = async (q: string, now = NOW) => (await b.call(`/scores?${q}`, undefined, now)).json();
  const d = await list(`period=week&me=${ann.tag}`);
  assert.deepEqual(d.top.map((r: any) => [r.rank, r.name, r.me]), [[1, 'Ben', false], [2, 'Annie', true], [3, 'Cat', false]]);
  assert.ok(!JSON.stringify(d).includes(ann.tag) && !JSON.stringify(d).includes(id(1)));
  // Next week starts empty, but the best ever stays.
  assert.equal((await list('period=week', NOW + WEEK)).top.length, 0);
  assert.equal((await list('period=all', NOW + WEEK)).top.length, 3);
  assert.equal(weekOf(Date.UTC(2027, 0, 4)), weekOf(Date.UTC(2027, 0, 10, 23)));
  assert.notEqual(weekOf(Date.UTC(2027, 0, 3, 23)), weekOf(Date.UTC(2027, 0, 4)));
  await b.call('/remove', { id: id(1) }, NOW);
  assert.equal((await list('period=all')).top.length, 2);
});

test('the server refuses bad requests', async () => {
  const b = localBoard();
  for (const [body, status] of [['{nope', 400], [{ id: 'short', name: 'Ann', run: run(5) }, 400], [{ id: id(1), name: 'a', run: run(5) }, 422], [{ id: id(1), name: 'Sh1t', run: run(5) }, 422],
    [{ id: id(1), name: 'Ann', run: { ...run(5), score: 1e6 } }, 422], ['x'.repeat(5000), 400]] as const) assert.equal((await b.call('/scores', body)).status, status, JSON.stringify(body).slice(0, 80));
  assert.equal((await b.call('/other')).status, 404);
  (b.env as any).LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await b.call('/scores', { id: id(1), name: 'Ann', run: run(5) })).status, 429);
  assert.equal((b.db.prepare('SELECT COUNT(*) AS n FROM scores').get() as any).n, 0);
});
