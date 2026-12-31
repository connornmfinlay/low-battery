import { COSTS, GLOWS, missionText, PAINTS, UPGRADES, type Mission, type Save, type Settings } from './save.ts';
import type { Sim } from './sim.ts';
import { zoneOf, ZONE_MULT } from './sim.ts';

const num = (n: number) => Math.floor(n).toLocaleString('en');
const coin = '<i class="coin" aria-hidden="true"></i>';
const el = (id: string) => document.getElementById(id)!;

export type Hooks = {
  play(): void; pause(): void; resume(): void; menu(): void; garage(): void; settings(change: Partial<Settings>): void;
  buy(kind: 'upgrade' | 'paint' | 'glow', id: string): void; tap(): void;
};
export type Screen = 'menu' | 'ride' | 'pause' | 'over' | 'garage' | 'settings';

const ICON = {
  brake: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-5-5m5 5 5-5M5 20h14"/></svg>',
  boost: '<svg viewBox="0 0 24 24"><path d="M13 2 5 14h6l-1 8 9-13h-6z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>',
};

export class UI {
  private save: Save; private h: Hooks; private last: Record<string, string> = {};
  from: Screen = 'menu';
  screen: Screen = 'menu';

  constructor(save: Save, hooks: Hooks) {
    this.save = save; this.h = hooks;
    el('ui').innerHTML = `
      <section id="s-menu" class="screen">
        <h1 class="logo"><span>Low</span><span>Battery</span><i></i></h1>
        <div class="foot">
          <ul id="missions" class="missions" aria-label="Goals"></ul>
          <button class="go" data-do="play">Ride</button>
          <div class="row"><button data-do="garage">Garage <span class="purse">${coin}<b class="coins"></b></span></button><button data-do="settings">Settings</button></div>
          <p class="best" id="best"></p>
        </div>
      </section>
      <section id="s-ride" class="screen" hidden>
        <div class="top">
          <div class="cell" id="cell" role="img"><div id="charge"></div><b id="pct"></b></div>
          <div class="score"><b id="score">0</b><span id="mult"></span></div>
          <button class="round" id="pause" aria-label="Pause">${ICON.pause}</button>
        </div>
        <div class="sub"><span>${coin}<b id="run-coins">0</b></span><span id="dist"></span><span id="helmet"></span><span id="magnet"></span></div>
        <div id="streak" class="streak"></div>
        <div id="toast" class="toast" aria-live="polite"></div>
        <div id="speed" class="speed"><b></b><span>km/h</span></div>
        <div class="pads"><button id="brake" class="pad" aria-label="Brake and recharge">${ICON.brake}<span>Brake</span></button><button id="boost" class="pad hot" aria-label="Boost">${ICON.boost}<span>Boost</span></button></div>
      </section>
      <section id="s-pause" class="screen dim" hidden><div class="panel"><h2>Paused</h2>
        <button class="go" data-do="resume">Keep riding</button><div class="row"><button data-do="settings">Settings</button><button data-do="menu">End ride</button></div></div></section>
      <section id="s-over" class="screen dim" hidden><div class="panel" id="over"></div></section>
      <section id="s-garage" class="screen low" hidden><div class="panel wide" id="garage"></div></section>
      <section id="s-settings" class="screen dim" hidden><div class="panel" id="settings"></div></section>`;
    el('ui').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do],[data-buy],[data-set],#pause');
      if (!b) return;
      this.h.tap();
      if (b.id === 'pause') return this.h.pause();
      if (b.dataset.buy) { const [kind, id] = b.dataset.buy.split(':'); this.h.buy(kind as 'paint', id); return this.drawGarage(); }
      if (b.dataset.set) {
        const k = b.dataset.set as keyof Settings, v = b.dataset.value;
        this.h.settings({ [k]: v ?? !this.save.settings[k] } as Partial<Settings>);
        return this.drawSettings();
      }
      const d = b.dataset.do!;
      if (d === 'settings') { this.from = this.screen; this.show('settings'); }
      else if (d === 'back') this.show(this.from);
      else (this.h as unknown as Record<string, () => void>)[d]();
    });
  }

  show(s: Screen) {
    this.screen = s;
    for (const x of document.querySelectorAll<HTMLElement>('.screen')) x.hidden = x.id !== `s-${s}`;
    document.body.classList.toggle('left', this.save.settings.leftHanded);
    if (s === 'menu') this.drawMenu();
    if (s === 'garage') this.drawGarage();
    if (s === 'settings') this.drawSettings();
    if (s !== 'ride') document.querySelector<HTMLElement>(`#s-${s} .go`)?.focus({ preventScroll: true });
  }
  private drawMenu() {
    el('missions').innerHTML = this.save.missions.map((m) => `<li>${missionText(m)}<span>${coin}${m.reward}</span></li>`).join('');
    for (const c of document.querySelectorAll('.coins')) c.textContent = num(this.save.coins);
    el('best').textContent = this.save.best ? `Best score ${num(this.save.best)}. Longest ride ${num(this.save.bestDistance)} m.` : '';
  }
  drawGarage() {
    const s = this.save;
    const buy = (cost: number, key: string, label: string) => `<button data-buy="${key}" ${s.coins < cost ? 'disabled' : ''} aria-label="${label} for ${cost} coins">${coin}${cost}</button>`;
    const swatches = (list: typeof PAINTS, kind: 'paint' | 'glow') => `<div class="swatches">${list.map((p) => {
      const have = s.owned.includes(p.id), on = s[kind] === p.id;
      return `<button data-buy="${kind}:${p.id}" class="swatch ${on ? 'on' : ''}" ${!have && s.coins < p.cost ? 'disabled' : ''} aria-pressed="${on}" aria-label="${p.name}${have ? '' : `, ${p.cost} coins`}" style="--c:${p.color}"><i></i><span>${have ? p.name : `${coin}${p.cost}`}</span></button>`;
    }).join('')}</div>`;
    const top = el('garage').scrollTop;
    el('garage').innerHTML = `<header><h2>Garage</h2><span class="purse">${coin}<b>${num(s.coins)}</b></span></header>
      ${UPGRADES.map((u) => { const lvl = s.up[u.id]; return `<div class="up"><div><b>${u.name}</b><small>${u.text}</small><span class="pips" aria-label="Level ${lvl} of ${COSTS.length}">${COSTS.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</span></div>${lvl < COSTS.length ? buy(COSTS[lvl], `upgrade:${u.id}`, `Upgrade ${u.name}`) : '<em>Full</em>'}</div>`; }).join('')}
      <h3>Paint</h3>${swatches(PAINTS, 'paint')}<h3>Lights</h3>${swatches(GLOWS, 'glow')}
      <button class="go" data-do="menu">Done</button>`;
    el('garage').scrollTop = top;
  }
  private drawSettings() {
    const s = this.save.settings;
    const toggle = (k: keyof Settings, label: string) => `<button class="opt" data-set="${k}" role="switch" aria-checked="${s[k]}">${label}<i></i></button>`;
    el('settings').innerHTML = `<h2>Settings</h2>${toggle('sound', 'Sound')}${toggle('music', 'Music')}${toggle('haptics', 'Vibration')}${toggle('leftHanded', 'Buttons on the left')}
      <div class="opt still">Graphics<div class="seg">${(['auto', 'low', 'medium', 'high'] as const).map((q) => `<button data-set="quality" data-value="${q}" aria-pressed="${s.quality === q}">${q[0].toUpperCase() + q.slice(1)}</button>`).join('')}</div></div>
      <button class="go" data-do="back">Done</button>`;
  }
  over(sim: Sim, done: Mission[], record: boolean) {
    el('over').innerHTML = `<h2>${sim.over === 'battery' ? 'Out of charge' : 'You crashed'}</h2>
      <p class="big">${num(sim.score)}</p><p class="note">${record ? 'New best score' : `Best ${num(this.save.best)}`}</p>
      <dl><div><dt>Distance</dt><dd>${num(sim.s)} m</dd></div><div><dt>Close passes</dt><dd>${sim.nears}</dd></div><div><dt>Coins</dt><dd>${coin}${sim.coins}</dd></div></dl>
      ${done.map((m) => `<p class="won">${missionText(m)}<span>${coin}${m.reward}</span></p>`).join('')}
      <button class="go" data-do="play">Ride again</button><div class="row"><button data-do="garage">Garage</button><button data-do="menu">Menu</button></div>`;
    this.show('over');
  }

  private text(id: string, v: string) { if (this.last[id] !== v) { this.last[id] = v; el(id).textContent = v; } }
  hud(sim: Sim) {
    const c = sim.battery / sim.cap, pct = Math.ceil(c * 100);
    if (this.last.charge !== String(pct)) {
      this.last.charge = String(pct);
      el('charge').style.transform = `scaleX(${c})`;
      el('cell').dataset.level = c < 0.2 ? 'low' : c < 0.45 ? 'mid' : 'ok';
      el('cell').setAttribute('aria-label', `Battery ${pct}%`);
      this.text('pct', `${pct}%`);
    }
    this.text('score', num(sim.score));
    const z = zoneOf(sim.x), m = ZONE_MULT[z];
    this.text('mult', z === 0 ? `×${m} wrong way` : z === 1 ? `×${m} in traffic` : z === 3 ? 'Slow zone' : 'Bike path');
    this.text('run-coins', num(sim.coins));
    this.text('dist', `${num(sim.s)} m`);
    this.text('helmet', sim.helmet ? 'Helmet on' : 'No helmet');
    this.text('magnet', sim.magnet > 0 ? `Magnet ${Math.ceil(sim.magnet)}` : '');
    el('helmet').classList.toggle('bad', !sim.helmet);
    const kmh = String(Math.round(sim.v * 3.6));
    if (this.last.kmh !== kmh) { this.last.kmh = kmh; el('speed').firstElementChild!.textContent = kmh; }
    const st = sim.combo > 1 ? `${sim.combo}×` : '';
    if (this.last.st !== st) { this.last.st = st; el('streak').textContent = st; el('streak').classList.toggle('on', !!st); }
    el('streak').style.opacity = String(Math.min(1, sim.comboLeft));
  }
  toast(text: string, kind = '') {
    const t = el('toast');
    t.textContent = text; t.className = `toast ${kind}`;
    void t.offsetWidth;      // restart the animation
    t.classList.add('pop');
  }
}
