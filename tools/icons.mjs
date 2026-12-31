// Draws the app icons from tools/icon.html. Run it again after changing the drawing.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chrome } from './browser.mjs';
const c = await chrome();
for (const [name, size, pad] of [['icon-192', 192, 1], ['icon-512', 512, 1], ['icon-maskable', 512, 0.86]]) {
  const p = await c.page({ width: 512, height: 512, scale: size / 512, touch: false });
  await p.go(`file://${resolve('tools/icon.html')}`);
  if (pad < 1) await p.ev(`document.querySelector('g').parentNode.style.cssText = 'transform:scale(${pad});overflow:visible'; document.querySelectorAll('path')[0].setAttribute('d','M-100 352h712v300H-100z'); document.querySelectorAll('path')[1].setAttribute('d','M-100 352h712v10H-100z')`);
  writeFileSync(`public/play/${name}.png`, await p.shot());
}
await c.close();
