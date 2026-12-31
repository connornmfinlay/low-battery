// Records the pictures and video on the website from the real game, played by its own robot rider.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chrome, serve } from './browser.mjs';
const web = await serve('dist'), c = await chrome(), tmp = mkdtempSync(join(tmpdir(), 'film-'));
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
async function open(size, from, look = 0) {
  const p = await c.page(size);
  await p.go(`${web.url}/play/?debug&bot&q=high&s=${from}&look=${look}`); await p.until('window.lb');
  await p.ev('localStorage.clear(); lb.save.runs = 9; document.querySelector("[data-do=play]").click(); window.requestAnimationFrame = () => 0; 0'); await p.sleep(200);
  return p;
}
const run = (p, secs) => p.ev(`for (let i = 0; i < ${secs * 30}; i++) { lb.sim.safe = 0; lb.frame(1 / 30); } 0`);
const only = process.argv[2];
if (!only || only === 'stills') await Promise.all([['sunset', 40, 0, 4], ['night', 1500, 0, 4], ['city', 560, 0, 5], ['day', 3000, 200, 4]].map(async ([name, s, look, secs]) => {
  const p = await open({ width: 390, height: 780, scale: 2 }, s, look); await run(p, secs);
  writeFileSync(join(tmp, `${name}.png`), await p.shot()); ff('-i', join(tmp, `${name}.png`), '-q:v', '3', `public/media/${name}.jpg`);
}));
if (!only || only === 'wide') {
  const p = await open({ width: 1440, height: 810, scale: 1, touch: false }, 30); await run(p, 5);
  await p.ev('document.querySelector("#ui").style.display = "none"; lb.frame(1 / 30); 0');
  writeFileSync(join(tmp, 'w.png'), await p.shot()); ff('-i', join(tmp, 'w.png'), '-q:v', '3', 'public/media/wide.jpg');
}
if (!only || only === 'video') {
  const p = await open({ width: 390, height: 780, scale: 1.25 }, 1130), N = 270; await run(p, 3);
  for (let i = 0; i < N; i++) { await p.ev('lb.frame(1 / 30); 0'); writeFileSync(join(tmp, `v${String(i).padStart(4, '0')}.jpg`), await p.shot('jpeg', 92)); }
  ff('-framerate', '30', '-i', join(tmp, 'v%04d.jpg'), '-vf', 'scale=432:-2', '-c:v', 'libx264', '-crf', '27', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', 'public/media/ride.mp4');
  ff('-i', join(tmp, 'v0000.jpg'), '-vf', 'scale=432:-2', 'public/media/ride.jpg');
}
await c.close(); web.close(); rmSync(tmp, { recursive: true });
