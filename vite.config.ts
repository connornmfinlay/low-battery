import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Writes the service worker last, listing every file the game needs so it all works with no internet. */
const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  closeBundle() {
    const dist = resolve(import.meta.dirname, 'dist');
    let all: string[];
    try { all = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => relative(dist, join(f.parentPath, f.name))); } catch { return; }
    // The website's own files are not part of the game.
    const need = all.filter((f) => (f.startsWith('play/') && !/sw\.js|low-battery\.html/.test(f)) || (/^assets\//.test(f) && !/^assets\/site/.test(f))).sort();
    const hash = createHash('sha256');
    for (const f of need) hash.update(f).update(readFileSync(join(dist, f)));
    const files = ['./', ...need.filter((f) => f !== 'play/index.html').map((f) => (f.startsWith('play/') ? `./${f.slice(5)}` : `../${f}`))];
    writeFileSync(join(dist, 'play/sw.js'), readFileSync(resolve(import.meta.dirname, 'tools/sw.js'), 'utf8')
      .replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(files)));
  },
});

/** `npm run dev` gets a leaderboard of its own that forgets everything when it stops. */
const scores = (): Plugin => ({
  name: 'scores',
  apply: 'serve',
  async configureServer(server) {
    const { localBoard } = await import('./server/local.mjs');
    const board = localBoard();
    server.middlewares.use((q, r, next) => (q.url?.startsWith('/api/') ? void board.handle(q, r) : next()));
  },
});

export default defineConfig({
  base: './',
  plugins: [offline(), scores()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
    rollupOptions: { input: { game: resolve(import.meta.dirname, 'play/index.html'), site: resolve(import.meta.dirname, 'index.html') } },
  },
});
