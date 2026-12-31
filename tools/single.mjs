// Packs the built game into one HTML file that can be copied to a phone and opened with no internet.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const A = 'dist/assets/', files = readdirSync(A);
const read = (re) => readFileSync(A + files.find((f) => re.test(f)), 'utf8');
const b64 = (f) => readFileSync(f).toString('base64');
const css = read(/^game-.*\.css$/).replace(/@font-face\{[^}]*\}/g, (rule) => (/cyrillic|arabic|latin-ext|extra/.test(rule) ? '' : rule))
  .replace(/url\((?:\.\/)?([^)]+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${b64(A + f.replace(/^.*\//, ''))})`);
const js = read(/^game-.*\.js$/).replace(/<\/script/gi, '<\\/script');
let html = readFileSync('dist/play/index.html', 'utf8')
  .replace(/\s*<link rel="(manifest|apple-touch-icon|stylesheet|modulepreload)"[^>]*>/g, '').replace(/\s*<script type="module"[^>]*><\/script>/g, '')
  .replace('./icon-192.png', () => `data:image/png;base64,${b64('dist/play/icon-192.png')}`)
  .replace('</head>', () => `<style>${css}</style>\n</head>`).replace('</body>', () => `<script type="module">${js}</script>\n</body>`);
if (/(src|href)="\.{0,2}\/|url\((?!data:)/.test(html.replace(js, ''))) throw new Error('the single file still points at another file');
writeFileSync('dist/play/low-battery.html', html);
console.log(`dist/play/low-battery.html ${(html.length / 1024).toFixed(0)} KB`);
