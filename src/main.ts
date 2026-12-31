import './style.css';
import * as THREE from 'three';
import { Actors, Player, Sparks } from './actors.ts';
import { Audio } from './audio.ts';
import { Board } from './board.ts';
import { bot } from './bot.ts';
import { Controls } from './input.ts';
import { Post, type Level } from './post.ts';
import { bank, COSTS, GLOWS, load, PAINTS, store } from './save.ts';
import { Sim } from './sim.ts';
import { UI } from './ui.ts';
import { World } from './world.ts';

const query = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const save = load();

async function boot() {
  // The shop signs are drawn with the game font, so wait for it (but never for long).
  await Promise.race([Promise.all(['700 78px "Rubik Variable"'].map((f) => document.fonts.load(f, 'CAFE פלאפל'))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  const world = new World(renderer), camera = new THREE.PerspectiveCamera(65, 1, 0.1, 1600);
  const actors = new Actors(), player = new Player(), sparks = new Sparks(), post = new Post(renderer), audio = new Audio(), controls = new Controls(canvas);
  world.scene.add(actors.group, player.root, sparks.points);

  let seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  let sim = new Sim(seed, { battery: 0, motor: 0, brakes: 0 });
  let riding = false, auto = query.has('bot'), clock = 0, shake = 0, hurt = 0, lowFx = 0, endAt = 0, slow = 1, look = Number(query.get('look')) || 0;
  let hints: [number, string][] = [];
  const honked = new WeakSet<object>();
  const buzz = (p: number | number[]) => { if (save.settings.haptics && riding) navigator.vibrate?.(p); };
  const paint = () => player.style(PAINTS.find((p) => p.id === save.paint)!.color, GLOWS.find((g) => g.id === save.glow)!.color);
  paint();

  // ---- quality ----
  const touch = matchMedia('(pointer: coarse)').matches;
  const wanted = (): Level => { const q = (query.get('q') as Level) || save.settings.quality; return q === ('auto' as string) || !['low', 'medium', 'high'].includes(q) ? (touch ? 'medium' : 'high') : q as Level; };
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    post.resize(innerWidth, innerHeight);
  };
  const setQuality = () => { post.level = wanted(); post.scale = 1; resize(); };
  setQuality();
  addEventListener('resize', resize);
  let sum = 0, count = 0, before = 0, useless = 0;
  /** On "auto", trade sharpness and then effects for a steady frame rate. */
  let adapting = true;
  const adapt = (ms: number) => {
    if (!adapting || save.settings.quality !== 'auto' || query.has('q') || ms > 250) return;
    sum += ms; count++;
    if (count < 90) return;
    const avg = sum / count;
    sum = count = 0;
    if (avg < 21) { before = 0; return; }
    // Some phones cap the frame rate to save power. If lowering the quality changes nothing, put it back and stop.
    if (before && avg > before * 0.93 && ++useless >= 2) { useless = -1e9; adapting = false; setQuality(); return; }
    before = avg;
    if (post.scale > 0.7) post.scale *= 0.85;
    else if (post.level !== 'low') { post.level = post.level === 'high' ? 'medium' : 'low'; post.scale = 1; }
    else if (post.scale > 0.5) post.scale *= 0.85;
    else return;
    resize();
  };

  // ---- game flow ----
  let lock: { release(): Promise<void> } | null = null;
  const awake = async (on: boolean) => {
    try { if (on) lock = await (navigator as any).wakeLock?.request('screen'); else { await lock?.release(); lock = null; } } catch { /* not supported */ }
  };
  const setRiding = (on: boolean) => { riding = on; controls.active = on; controls.clear(); void awake(on); };
  const idle = () => { setRiding(false); sim = new Sim(++seed, { battery: 0, motor: 0, brakes: 0 }); endAt = 0; slow = 1; hurt = 0; };
  const pause = () => { if (!riding || sim.over) return; setRiding(false); ui.show('pause'); audio.suspend(); };
  const board = new Board(save);
  // Rides started part-way, or ridden by the robot, do not count.
  const counts = !query.has('s') && !query.has('bot') && (!query.has('debug') || location.hostname === 'localhost');
  const ui: UI = new UI(save, board, {
    play() {
      audio.start(); audio.resume();
      if (touch && !document.fullscreenElement && !matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
      sim = new Sim(++seed, { ...save.up });
      const from = Number(query.get('s'));      // start further along, to look at other parts of the street
      if (from > 0) { sim = new Sim(seed, { ...save.up }); sim.skipTo(from); }
      endAt = 0; slow = 1; hurt = 0;
      hints = save.runs < 2 ? [[8, touch ? 'Drag anywhere to steer' : 'Steer with the arrow keys'], [70, touch ? 'Swipe up to hop' : 'Press space to hop'], [135, 'Grab green batteries to keep going'], [210, 'Braking wins back some charge'], [290, 'Pass traffic closely for points']] : [];
      setRiding(true); ui.show('ride');
    },
    pause, resume() { audio.resume(); setRiding(true); ui.show('ride'); },
    menu() { audio.resume(); idle(); ui.show('menu'); },
    garage() { idle(); ui.show('garage'); },
    board() { idle(); ui.show('board'); },
    settings(c) { Object.assign(save.settings, c); store(save); audio.sound = save.settings.sound; audio.musicOn = save.settings.music; audio.apply(); if (c.quality) setQuality(); document.body.classList.toggle('left', save.settings.leftHanded); },
    buy(kind, id) {
      if (kind === 'upgrade') {
        const k = id as keyof typeof save.up, cost = COSTS[save.up[k]];
        if (cost === undefined || save.coins < cost) return;
        save.coins -= cost; save.up[k]++;
      } else {
        const item = (kind === 'paint' ? PAINTS : GLOWS).find((p) => p.id === id)!;
        if (!save.owned.includes(id)) { if (save.coins < item.cost) return; save.coins -= item.cost; save.owned.push(id); audio.play('buy'); }
        save[kind] = id; paint();
      }
      if (kind === 'upgrade') audio.play('buy');
      store(save);
    },
    tap() { audio.start(); audio.play('tap'); },
  });
  audio.sound = save.settings.sound; audio.musicOn = save.settings.music;
  controls.onPause = pause;
  controls.hold(document.getElementById('brake')!, 'brake'); controls.hold(document.getElementById('boost')!, 'boost');
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); audio.suspend(); } else if (ui.screen !== 'pause') audio.resume(); });
  ui.show('menu');
  const catchUp = () => { if (save.player && save.unsent) board.send().catch(() => { /* next time */ }); };
  addEventListener('online', catchUp);
  catchUp();

  const events = () => {
    for (const e of sim.events) {
      if (!riding && e.type !== 'over') continue;
      audio.play(e.type, e.type === 'near' ? e.combo : 1);
      switch (e.type) {
        case 'coin': sparks.burst(sim.x, 1, -0.4, 5, '#ffc04a', 2, 3); break;
        case 'battery': sparks.burst(sim.x, 1, -0.4, 26, '#2dff7a', 4, 6); ui.toast('Charged', 'good'); buzz(25); break;
        case 'helmet': ui.toast('Helmet on', 'good'); buzz(25); break;
        case 'near': ui.toast(e.combo > 1 ? `Close! +${e.points}` : `Close pass +${e.points}`); sparks.burst(sim.x, 0.3, 0, 8, '#8fe8ff', 3, 4); buzz(12); break;
        case 'crash': shake = 1; hurt = 1; slow = 0.25; sparks.burst(sim.x, 0.5, -0.5, 60, '#ffb060', 6, 9); buzz([60, 40, 90]); if (!sim.over) ui.toast('Your helmet took the hit', 'bad'); break;
        case 'pothole': shake = 0.5; sparks.burst(sim.x, 0.1, 0, 12, '#ffb060', 3, 4); ui.toast('Pothole'); buzz(40); break;
        case 'cone': shake = 0.3; buzz(20); break;
        case 'walker': shake = 0.3; ui.toast('Watch it! −5 coins', 'bad'); buzz(40); break;
        case 'cat': ui.toast('The cat is fine'); break;
        case 'ramp': ui.toast('Air time', 'good'); buzz(20); break;
        case 'pad': ui.toast('Speed boost', 'good'); sparks.burst(sim.x, 0.2, 0.3, 24, '#ff7a1e', 4, 5); buzz(20); break;
        case 'magnet': ui.toast('Coin magnet', 'good'); sparks.burst(sim.x, 1, -0.4, 22, '#ff4a6a', 4, 6); buzz(25); break;
        case 'puddle': ui.toast('Slippery'); sparks.burst(sim.x, 0.1, 0, 26, '#9fd0ff', 1.4, 6); buzz(15); break;
        case 'gulls': ui.toast('Gulls +60'); sparks.burst(sim.x, 0.6, -1, 10, '#ffffff', 1, 4); break;
        case 'land': sparks.burst(sim.x, 0.05, 0.3, 10, '#ffd9a0', 2, 3); break;
        case 'low': ui.toast('Low battery', 'bad'); buzz([30, 60, 30]); break;
        case 'over': endAt = clock + (e.reason === 'crash' ? 1.3 : 0.9); audio.play('over'); break;
      }
    }
    sim.events.length = 0;
  };

  const eye = new THREE.Vector3(0, 3, 7), at = new THREE.Vector3(), wantEye = new THREE.Vector3(), wantAt = new THREE.Vector3();
  let fov = 65, tilt = 0;
  const film = (dt: number) => {
    const tall = innerHeight > innerWidth, k = (n: number) => 1 - Math.exp(-dt * n);
    let f = tall ? 74 : 58;
    if (ui.screen === 'menu' || ui.screen === 'garage') {
      const a = Math.sin(clock * 0.16) * 0.5, close = ui.screen === 'garage' ? 0.72 : 1;
      wantEye.set(sim.x + (1.5 + a) * close, 1.25, 3.3 * close + 0.4);
      wantAt.set(sim.x + (tall ? 0 : ui.screen === 'garage' ? 0.9 : -0.3), tall ? (ui.screen === 'garage' ? 0.15 : 1.15) : 0.95, -1.2);
      f = tall ? 62 : 48;
    } else {
      const s = Math.min(1, sim.v / 26);
      wantEye.set(sim.x * 0.86, (tall ? 2.95 : 2.35) + sim.y * 0.4 - s * 0.25, (tall ? 5.6 : 4.9) - s * 0.6);
      wantAt.set(sim.x * 0.93, 1.15 + sim.y * 0.5, -9);
      f += s * 13 + (sim.boosting || sim.surge > 0 ? 9 : 0);
    }
    eye.lerp(wantEye, k(ui.screen === 'ride' ? 9 : 3)); at.lerp(wantAt, k(ui.screen === 'ride' ? 11 : 3));
    fov += (f - fov) * k(4); tilt += (sim.vx * 0.006 - tilt) * k(6);
    shake = Math.max(0, shake - dt * 1.8);
    const j = shake * shake * 0.22;
    camera.position.set(eye.x + (Math.random() - 0.5) * j, eye.y + (Math.random() - 0.5) * j, eye.z);
    camera.up.set(Math.sin(tilt), Math.cos(tilt), 0);
    camera.lookAt(at);
    camera.fov = fov; camera.updateProjectionMatrix();
  };

  const frame = (raw: number) => {
    const paused = ui.screen === 'pause' || (ui.screen === 'settings' && ui.from === 'pause');
    const dt = Math.max(0, Math.min(raw, 0.05));   // the first frame can report a time just before the start
    if (!paused) {
      clock += dt;
      slow += (1 - slow) * Math.min(1, dt * 1.6);
      const step = dt * (sim.over ? 0.5 : slow), n = Math.max(1, Math.ceil(step * 90));
      const human = riding && !auto;
      const inp = human ? controls.read(dt) : bot(sim);
      for (let i = 0; i < n; i++) {
        sim.step(step / n, i && human ? { ...inp, move: 0, hop: false } : i ? bot(sim) : inp);
        if (!riding) { sim.battery = sim.cap; sim.helmet = true; sim.safe = 0; sim.v = Math.min(sim.v, 9); }
      }
      events();
      if (riding) {
        ui.hud(sim);
        if (hints.length && sim.s > hints[0][0]) ui.toast(hints.shift()![1], 'hint');
        for (const e of sim.entities) if (e.kind === 'oncoming' || (e.kind === 'bus' && e.v < 0)) {
          const d = e.s - sim.s;
          if (d > 5 && d < 45 && Math.abs(e.x - sim.x) < 1.6 && !honked.has(e)) { honked.add(e); audio.play('horn'); }
        }
        if (endAt && clock > endAt) {
          const best = save.best, done = bank(save, sim);
          store(save); setRiding(false); endAt = 0;
          if (counts) board.keep(sim);
          ui.over(sim, done, sim.score > best && best > 0);
        }
      }
      if (sim.boosting) sparks.burst(sim.x + (Math.random() - 0.5) * 0.1, 0.2, 0.6, 1, GLOWS.find((g) => g.id === save.glow)!.color, 3, 1.4);
      world.update(sim.s, dt * (sim.over ? 0.3 : 1), look);
      actors.update(sim.entities, sim.s, clock);
      player.update(sim, dt, clock);
      sparks.update(dt, sim.v);
      film(dt);
      hurt = Math.max(0, hurt - dt * 1.4);
      const low = riding && sim.battery < sim.cap * 0.2 ? 1 - sim.battery / (sim.cap * 0.2) : 0;
      lowFx += (low - lowFx) * Math.min(1, dt * 3);
      post.fx.speed = riding ? Math.max(0, Math.min(1, (sim.v - 9) / 17)) * (sim.boosting || sim.surge > 0 ? 1 : 0.6) : 0;
      post.fx.hurt = Math.max(hurt, lowFx * (0.22 + 0.16 * Math.sin(clock * 5)));
      post.fx.low = lowFx;
    }
    audio.update(sim.v, sim.boosting, world.raining, riding && !sim.over);
    renderer.info.reset();
    post.render(world, camera, [sparks.points]);
  };

  let last = performance.now();
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const ms = now - last;
    last = now;
    frame(ms / 1000);
    adapt(ms);
  };
  requestAnimationFrame(loop);
  document.body.classList.add('ready');
  if (query.has('debug')) Object.assign(window, { lb: { get sim() { return sim; }, ui, world, post, audio, renderer, camera, save, frame, setAuto: (v: boolean) => { auto = v; }, setLook: (v: number) => { look = v; } } });
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('ui')!.innerHTML = '<div class="screen dim"><div class="panel"><h2>This phone cannot run the game</h2><p>It needs WebGL 2. Try updating your browser.</p></div></div>';
  document.body.classList.add('ready');
});

if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
