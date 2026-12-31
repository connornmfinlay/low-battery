// Drives a real Chrome as if it were a phone. Used by the browser test and to take screenshots.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4' };
export function serve(root = 'dist', api) {
  const server = createServer((q, r) => {
    if (api && q.url.startsWith('/api/')) return void api(q, r);
    let p = join(resolve(root), decodeURIComponent(new URL(q.url, 'http://x').pathname));
    try { if (statSync(p).isDirectory()) p = join(p, 'index.html'); const b = readFileSync(p); r.writeHead(200, { 'content-type': TYPES[extname(p)] || 'text/plain' }).end(b); } catch { r.writeHead(404).end('not found'); }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ url: `http://localhost:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } })));
}

export async function chrome() {
  const dir = mkdtempSync(join(tmpdir(), 'lb-'));
  const p = spawn(process.env.CHROME || 'google-chrome-stable', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    ...(process.env.SOFT ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl', '--ignore-gpu-blocklist']), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((ok, no) => { let t = ''; p.stderr.on('data', (d) => { t += d; const m = t.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); p.on('exit', () => no(new Error(t))); });
  const sock = new WebSocket(ws), wait = new Map(), subs = new Map();
  await new Promise((ok) => { sock.onopen = ok; });
  let id = 0;
  sock.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w[1](new Error(d.error.message)) : w[0](d.result); } else subs.get(d.sessionId)?.(d.method, d.params); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { wait.set(++id, [ok, no]); sock.send(JSON.stringify({ id, method, params, sessionId })); });

  async function page({ width = 390, height = 844, scale = 2, touch = true } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, a) => send(m, a, sessionId), errors = [];
    subs.set(sessionId, (m, a) => {
      if (m === 'Runtime.exceptionThrown') errors.push(a.exceptionDetails.exception?.description || a.exceptionDetails.text);
      if (m === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(a.type)) errors.push(`${a.type}: ${a.args.map((x) => x.value ?? x.description).join(' ').slice(0, 1500)}`);
      if (m === 'Log.entryAdded' && a.entry.level === 'error') errors.push(`${a.entry.text} ${a.entry.url || ''}`);
    });
    for (const d of ['Page', 'Runtime', 'Log', 'Network']) await s(`${d}.enable`);
    await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: touch });
    if (touch) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const ev = async (expression) => { const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    return {
      errors, ev, sleep, send: s,
      async go(url) { await s('Page.navigate', { url }); await this.until('document.readyState === "complete"'); },
      async until(expr, ms = 15000) { const end = Date.now() + ms * (process.env.SOFT ? 8 : 1); while (Date.now() < end) { if (await ev(`!!(${expr})`).catch(() => false)) return; await sleep(60); } throw new Error(`timed out waiting for ${expr}\n${errors.join('\n')}`); },
      touch: (type, points) => s('Input.dispatchTouchEvent', { type, touchPoints: points }),
      async tap(sel) { const b = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`); await s('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [b] }); await s('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); },
      offline: (on) => s('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
      async shot(format = 'png', quality) { return Buffer.from((await s('Page.captureScreenshot', { format, quality })).data, 'base64'); },
    };
  }
  return { page, async close() { const gone = new Promise((r) => p.once('exit', r)); p.kill(); await gone; rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}
