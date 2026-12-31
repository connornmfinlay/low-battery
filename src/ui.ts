import type { Board, Place, Sent } from './board.ts';
import { COSTS, GLOWS, missionText, PAINTS, UPGRADES, type Mission, type Save, type Settings } from './save.ts';
import type { Sim } from './sim.ts';
import { zoneOf, ZONE_MULT } from './sim.ts';

const num = (n: number) => Math.floor(n).toLocaleString('en');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nth = (n: number) => `${num(n)}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const coin = '<i class="coin" aria-hidden="true"></i>';
const el = (id: string) => document.getElementById(id)!;

export type Hooks = {
  play(): void; pause(): void; resume(): void; menu(): void; garage(): void; board(): void; settings(change: Partial<Settings>): void;
  buy(kind: 'upgrade' | 'paint' | 'glow', id: string): void; tap(): void;
};
export type Screen = 'menu' | 'ride' | 'pause' | 'over' | 'garage' | 'settings' | 'board';

const ICON = {
  brake: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-5-5m5 5 5-5M5 20h14"/></svg>',
  boost: '<svg viewBox="0 0 24 24"><path d="M13 2 5 14h6l-1 8 9-13h-6z" fill="currentColor"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M4 7h9m5 0h2M4 17h2m5 0h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M8 5v14M16 5v14"/></svg>',
};

export class UI {
  private save: Save; private h: Hooks; private last: Record<string, string> = {};
  from: Screen = 'menu';
  screen: Screen = 'menu';

  private board: Board; private period: 'week' | 'all' = 'week'; private naming = false; private asked = 0;

  constructor(save: Save, board: Board, hooks: Hooks) {
    this.save = save; this.board = board; this.h = hooks;
    el('ui').innerHTML = `
      <section id="s-menu" class="screen">
        <h1 class="logo"><span>Low</span><span>Battery</span><i></i></h1>
        <div class="foot">
          <ul id="missions" class="missions" aria-label="Goals"></ul>
          <button class="go" data-do="play">Ride</button>
          <div class="row"><button data-do="garage">Garage <span class="purse">${coin}<b class="coins"></b></span></button><button data-do="board">Leaderboard</button><button class="icon" data-do="settings" aria-label="Settings">${ICON.gear}</button></div>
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
      <section id="s-settings" class="screen dim" hidden><div class="panel" id="settings"></div></section>
      <section id="s-board" class="screen dim" hidden><div class="panel" id="board"></div></section>`;
    el('ui').addEventListener('submit', (e) => { e.preventDefault(); this.join(e.target as HTMLFormElement); });
    el('ui').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do],[data-buy],[data-set],[data-period],[data-board],#pause');
      if (!b) return;
      this.h.tap();
      if (b.id === 'pause') return this.h.pause();
      if (b.dataset.buy) { const [kind, id] = b.dataset.buy.split(':'); this.h.buy(kind as 'paint', id); return this.drawGarage(); }
      if (b.dataset.set) {
        const k = b.dataset.set as keyof Settings, v = b.dataset.value;
        this.h.settings({ [k]: v ?? !this.save.settings[k] } as Partial<Settings>);
        return this.drawSettings();
      }
      if (b.dataset.period) { this.period = b.dataset.period as 'week'; return void this.drawBoard(); }
      if (b.dataset.board === 'rename') { this.naming = true; return void this.drawBoard(); }
      if (b.dataset.board === 'leave') return void this.leave();
      const d = b.dataset.do!;
      if (d === 'join') return;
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
    if (s === 'board') { this.naming = false; void this.drawBoard(); }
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
      <div id="rank"></div>
      <button class="go" data-do="play">Ride again</button><div class="row"><button data-do="garage">Garage</button><button data-do="board">Leaderboard</button><button data-do="menu">Menu</button></div>`;
    this.show('over');
    if (this.save.player) void this.sendRun();
    else el('rank').innerHTML = this.nameForm('Put your score on the leaderboard');
  }

  // ---- leaderboard ----
  private nameForm(title: string) {
    return `<form class="name"><label for="nick">${title}</label><div><input id="nick" maxlength="14" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="Nickname" value="${esc(this.save.player?.name ?? '')}"><button data-do="join" type="submit">${this.save.player ? 'Save' : 'Join'}</button></div>
      <small role="status">No account needed. Everyone can see your nickname and score, so do not use your full name.</small></form>`;
  }
  private join(form: HTMLFormElement) {
    const problem = this.board.rename(form.querySelector('input')!.value);
    if (problem) { const s = form.querySelector('small')!; s.textContent = problem; s.className = 'bad'; return; }
    (document.activeElement as HTMLElement | null)?.blur();
    this.naming = false;
    if (this.screen === 'over') void this.sendRun(); else void this.drawBoard();
  }
  /** Sends the waiting ride and says where it came. */
  private async sendRun() {
    const box = el('rank'), say = (t: string) => { box.innerHTML = `<p class="note" role="status">${t}</p>`; };
    say('Sending your score');
    let sent: Sent;
    try { sent = await this.board.send(); } catch (e) {
      const why = (e as Error).message;
      if (why === 'name') box.innerHTML = this.nameForm('Please pick another name');
      else say(why === 'run' ? 'This ride could not be added' : 'Your score is saved. It will be sent when you are online.');
      return;
    }
    say(sent.week ? `You are ${nth(sent.week.rank)} this week${sent.all ? ` and ${nth(sent.all.rank)} of all time` : ''}` : 'This ride does not count for the leaderboard');
  }
  private async leave() {
    try { await this.board.leave(); } catch { el('board-note').textContent = 'You need internet to do that. Try again later.'; return; }
    void this.drawBoard();
  }
  private async drawBoard() {
    const p = this.save.player, turn = ++this.asked;
    const tab = (id: 'week' | 'all', t: string) => `<button data-period="${id}" aria-pressed="${this.period === id}">${t}</button>`;
    el('board').innerHTML = `<header><h2>Leaderboard</h2></header><div class="seg wide">${tab('week', 'This week')}${tab('all', 'All time')}</div>
      <ol id="ranks" class="ranks"></ol><p id="board-note" class="note" role="status">Loading</p>
      ${!p || this.naming ? this.nameForm(p ? 'Change your nickname' : 'Pick a nickname to join') : `<p class="who"><b>${esc(p.name)}</b><button data-board="rename">Change</button><button data-board="leave">Remove me</button></p>`}
      <button class="go" data-do="menu">Done</button>`;
    const line = (r: Place, me: boolean) => `<li class="${me ? 'me' : ''}"><span>${num(r.rank)}</span><b>${esc(r.name)}</b><em>${num(r.score)}</em></li>`;
    let note = '';
    try {
      if (p && !this.naming) await this.board.send().catch((e) => { if (e.message === 'name') note = 'Please pick another name'; });
      const d = await this.board.top(this.period);
      if (turn !== this.asked) return;
      el('ranks').innerHTML = d.top.map((r) => line(r, !!r.me)).join('') + (d.me && !d.top.some((r) => r.me) ? line(d.me, true) : '');
      // Show this player's own row, without moving the rest of the page.
      const own = el('ranks').querySelector<HTMLElement>('.me');
      if (own) el('ranks').scrollTop = own.offsetTop - el('ranks').offsetTop - el('ranks').clientHeight / 2 + own.clientHeight / 2;
      if (!d.top.length) note ||= this.period === 'week' ? 'No scores yet this week. Be the first.' : 'No scores yet. Be the first.';
    } catch { note = this.save.unsent && p ? 'No connection. Your best ride will be sent when you are online.' : 'No connection. Try again when you are online.'; }
    if (turn === this.asked) el('board-note').textContent = note;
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
