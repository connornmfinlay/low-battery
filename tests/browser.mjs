// Plays the built game in Chrome with real touches, then again with no internet.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chrome, serve } from '../tools/browser.mjs';

const web = await serve('dist'), c = await chrome();
const step = async (name, f) => { const t = Date.now(); await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); };
let failed = false;
try {
  const p = await c.page({ scale: 1 });
  const url = `${web.url}/play/?debug&q=low`, sim = (e) => p.ev(`lb.sim.${e}`);
  await step('opens on the menu', async () => {
    await p.go(url); await p.until('window.lb && !document.querySelector("#s-menu").hidden');
    assert.equal(await p.ev('document.querySelectorAll("#missions li").length'), 3);
  });
  await step('starts a ride from a tap', async () => { await p.tap('[data-do=play]'); await p.until('!document.querySelector("#s-ride").hidden && lb.sim.s > 3'); });
  await step('dragging steers', async () => {
    const x0 = await sim('x');
    await p.touch('touchStart', [{ x: 150, y: 500 }]);
    for (let i = 1; i <= 8; i++) await p.touch('touchMove', [{ x: 150 + i * 9, y: 500 }]);
    await p.until(`lb.sim.x > ${x0} + 1.2`, 4000);
    for (let i = 8; i >= 0; i--) await p.touch('touchMove', [{ x: 150 + i * 9, y: 500 }]);
    await p.touch('touchEnd', []);
    await p.until(`Math.abs(lb.sim.x - ${x0}) < 0.5`, 4000);
  });
  await step('swiping up hops', async () => {
    await p.ev('lb.sim.entities.length = 0; window.top_ = 0; setInterval(() => { top_ = Math.max(top_, lb.sim.y); }, 4); 0');
    await p.touch('touchStart', [{ x: 150, y: 600 }]);
    await p.touch('touchMove', [{ x: 150, y: 510 }]);
    await p.touch('touchEnd', []);
    await p.until('top_ > 0.4', 4000);
  });
  await step('a swipe still hops when the phone reports it late', async () => {
    await p.until('lb.sim.y === 0', 3000);
    await p.ev('lb.sim.entities.length = 0; top_ = 0; 0');
    await p.touch('touchStart', [{ x: 150, y: 600 }]);
    await p.sleep(400);
    await p.touch('touchMove', [{ x: 150, y: 510 }]);
    await p.touch('touchEnd', []);
    await p.until('top_ > 0.4', 4000);
  });
  await step('brake works while steering with the other thumb', async () => {
    await p.ev('lb.sim.entities.length = 0; lb.sim.v = 14; 0');
    const b = await p.ev('(() => { const r = document.querySelector("#brake").getBoundingClientRect(); return { x: r.x + 40, y: r.y + 40 }; })()');
    await p.touch('touchStart', [{ x: 100, y: 450, id: 1 }, { ...b, id: 2 }]);
    await p.until('lb.sim.braking && lb.sim.v < 9', 4000);
    await p.touch('touchEnd', []);
    await p.until('!lb.sim.braking', 3000);
  });
  await step('music and motor can be heard, and muting works', async () => {
    const level = (node) => p.ev(`(async () => { const a = lb.audio.ctx.createAnalyser(), b = new Float32Array(a.fftSize); lb.audio.${node}.connect(a); let m = 0;
      for (let i = 0; i < 25; i++) { await new Promise((r) => setTimeout(r, 40)); a.getFloatTimeDomainData(b); for (const v of b) m = Math.max(m, Math.abs(v)); } lb.audio.${node}.disconnect(a); return m; })()`);
    for (const n of ['music', 'fx']) { const l = await level(n); assert.ok(l > 0.01 && l < 1.5, `${n} level ${l}`); }
    await p.ev('lb.audio.musicOn = false; lb.audio.apply(); 0'); await p.sleep(100);
    assert.ok(await level('music') < 0.001);
  });
  await step('pause freezes the ride', async () => {
    await p.tap('#pause'); await p.until('!document.querySelector("#s-pause").hidden');
    const a = await sim('s'); await p.sleep(400); assert.equal(await sim('s'), a);
    await p.tap('#s-pause [data-do=settings]'); await p.sleep(300); assert.equal(await sim('s'), a);
    await p.tap('[data-set=leftHanded]'); await p.tap('[data-do=back]'); await p.tap('[data-do=resume]');
    await p.until(`lb.sim.s > ${a} + 1`);
    assert.ok(await p.ev('document.body.classList.contains("left") && document.querySelector("#boost").getBoundingClientRect().x < 100'));
  });
  await step('running out of charge ends the run and saves it', async () => {
    await p.ev('lb.sim.entities.length = 0; lb.sim.coins = 200; lb.sim.battery = 0; lb.sim.v = 1.3; 0');
    await p.until('!document.querySelector("#s-over").hidden');
    assert.match(await p.ev('document.querySelector("#over h2").textContent'), /Out of charge/);
    assert.ok(await p.ev('JSON.parse(localStorage["low-battery"]).coins >= 200'));
  });
  await step('the garage sells things and remembers them', async () => {
    await p.tap('#s-over [data-do=garage]');
    await p.tap('[data-buy="upgrade:battery"]');
    await p.until('JSON.parse(localStorage["low-battery"]).up.battery === 1');
  });
  await step('works with no internet', async () => {
    await p.until('navigator.serviceWorker.controller', 15000);
    web.close();
    await p.offline(true);
    await p.go(url); await p.until('window.lb && document.fonts.check("700 20px \\"Rubik Variable\\"")');
    await p.tap('[data-do=play]'); await p.until('lb.sim.s > 5');
    assert.equal(await p.ev('JSON.parse(localStorage["low-battery"]).up.battery'), 1);
  });
  assert.deepEqual(p.errors, []);
  await step('the single file version runs by itself', async () => {
    const q = await c.page({ scale: 1 });
    await q.offline(true);
    await q.go(`file://${resolve('dist/play/low-battery.html')}?debug&q=low`);
    await q.until('window.lb'); await q.tap('[data-do=play]'); await q.until('lb.sim.s > 5');
    assert.deepEqual(q.errors, []);
  });
} catch (e) { failed = true; console.error('FAIL', e); } finally { await c.close(); try { web.close(); } catch {} }
process.exit(failed ? 1 : 0);
