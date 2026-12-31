/** All sound is made in code with Web Audio, so there is nothing to download. */
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
// Four bars: Am, F, C, G, as [bass, chord notes]
const BARS: [number, number[]][] = [[33, [57, 60, 64, 67]], [29, [57, 60, 65, 69]], [36, [55, 60, 64, 67]], [31, [55, 59, 62, 67]]];

export class Audio {
  private ctx?: AudioContext;
  private fx!: GainNode; private music!: GainNode; private master!: GainNode;
  private motor!: { a: OscillatorNode; b: OscillatorNode; g: GainNode; f: BiquadFilterNode }; private wind!: GainNode; private rain!: GainNode;
  private noise!: AudioBuffer;
  private step = 0; private nextAt = 0; private drive = 0;
  sound = true; musicOn = true;

  /** Browsers only allow sound after a tap, so this is called from the first one. */
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    let c: AudioContext;
    try { c = this.ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return; }
    this.master = c.createGain(); this.fx = c.createGain(); this.music = c.createGain();
    const squash = c.createDynamicsCompressor();
    this.fx.connect(this.master); this.music.connect(this.master); this.master.connect(squash); squash.connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const g = c.createGain(), f = c.createBiquadFilter(), a = c.createOscillator(), b = c.createOscillator();
    g.gain.value = 0; f.type = 'lowpass'; a.type = 'sawtooth'; b.type = 'sine';
    a.connect(f); b.connect(f); f.connect(g); g.connect(this.fx); a.start(); b.start();
    this.motor = { a, b, g, f };
    this.wind = this.hiss('bandpass', 500); this.rain = this.hiss('highpass', 3500);
    this.nextAt = c.currentTime + 0.1;
    this.apply();
  }
  private hiss(type: BiquadFilterType, freq: number) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; g.gain.value = 0;
    s.connect(f); f.connect(g); g.connect(this.fx); s.start();
    return g;
  }
  apply() {
    if (!this.ctx) return;
    this.fx.gain.value = this.sound ? 0.8 : 0;
    this.music.gain.value = this.musicOn ? 0.32 : 0;
  }
  suspend() { void this.ctx?.suspend(); }
  resume() { void this.ctx?.resume(); }

  /** Called each frame: speed in m/s (0 when not riding), and how hard it is raining. */
  update(speed: number, boosting: boolean, rain: number, riding: boolean) {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const t = c.currentTime, k = riding ? Math.min(1, speed / 26) : 0;
    this.motor.a.frequency.setTargetAtTime(70 + k * 330 + (boosting ? 60 : 0), t, 0.06);
    this.motor.b.frequency.setTargetAtTime(210 + k * 1250 + (boosting ? 220 : 0), t, 0.06);
    this.motor.f.frequency.setTargetAtTime(500 + k * 2200, t, 0.1);
    this.motor.g.gain.setTargetAtTime(riding ? 0.018 + k * 0.035 + (boosting ? 0.02 : 0) : 0, t, 0.08);
    this.wind.gain.setTargetAtTime(k * k * 0.35, t, 0.15);
    this.rain.gain.setTargetAtTime(rain * 0.07, t, 0.5);
    this.drive += ((riding ? (boosting ? 1 : 0.7) : 0.25) - this.drive) * 0.02;
    while (this.nextAt < t + 0.15) { if (this.musicOn) this.beat(Math.max(this.nextAt, t)); this.step++; this.nextAt = Math.max(this.nextAt, t - 0.1) + 60 / 112 / 4; }
  }
  private note(freq: number, at: number, len: number, vol: number, type: OscillatorType, out: AudioNode, cut = 4000, slide = 0) {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type; o.frequency.setValueAtTime(freq, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + len);
    f.type = 'lowpass'; f.frequency.setValueAtTime(cut, at); f.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.35), at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(f); f.connect(g); g.connect(out); o.start(at); o.stop(at + len + 0.02);
  }
  private burst(at: number, len: number, vol: number, type: BiquadFilterType, freq: number, out: AudioNode, to = freq) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(freq, at); f.frequency.exponentialRampToValueAtTime(to, at + len);
    g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    s.connect(f); f.connect(g); g.connect(out); s.start(at, Math.random()); s.stop(at + len);
  }
  private beat(at: number) {
    const i = this.step % 16, [bass, chord] = BARS[Math.floor(this.step / 16) % 4], m = this.music, d = this.drive;
    if (i % 4 === 0 && d > 0.4) this.note(130, at, 0.2, 0.9, 'sine', m, 2000, 42);
    if (i % 8 === 4 && d > 0.4) this.burst(at, 0.16, 0.35, 'bandpass', 1900, m);
    if (i % 2 === 0 && d > 0.4) this.burst(at, 0.04, 0.12, 'highpass', 8000, m);
    if (i % 2 === 0) this.note(hz(bass + (i % 8 === 6 ? 12 : 0)), at, 0.19, 0.42, 'sawtooth', m, 300 + d * 900);
    const n = chord[[0, 2, 1, 3, 2, 0, 3, 1][i % 8]] + (i > 7 ? 12 : 0);
    this.note(hz(n + 12), at, 0.24, 0.09 + d * 0.05, 'square', m, 900 + d * 2400);
    if (i === 0) for (const c of chord) this.note(hz(c), at, 1.9, 0.06, 'sawtooth', m, 1100);
  }

  play(name: string, power = 1) {
    const c = this.ctx;
    if (!c || !this.sound || c.state !== 'running') return;
    const t = c.currentTime, o = this.fx;
    switch (name) {
      case 'coin': this.note(hz(83), t, 0.07, 0.13, 'square', o); this.note(hz(88), t + 0.06, 0.2, 0.13, 'square', o); break;
      case 'battery': [64, 69, 73, 76].forEach((n, i) => this.note(hz(n + 12), t + i * 0.06, 0.25, 0.2, 'triangle', o)); break;
      case 'helmet': [60, 67, 72].forEach((n, i) => this.note(hz(n + 12), t + i * 0.08, 0.3, 0.2, 'triangle', o)); break;
      case 'near': this.burst(t, 0.28, 0.45, 'bandpass', 2600, o, 500); this.note(hz(72 + Math.min(12, power * 2)), t, 0.16, 0.12, 'triangle', o); break;
      case 'crash': this.burst(t, 0.55, 1, 'lowpass', 3000, o, 160); this.note(150, t, 0.4, 0.6, 'sawtooth', o, 1200, 40); break;
      case 'pothole': case 'cone': this.note(95, t, 0.16, 0.6, 'square', o, 700, 45); this.burst(t, 0.1, 0.3, 'lowpass', 1200, o); break;
      case 'hop': this.note(300, t, 0.14, 0.14, 'sine', o, 4000, 620); break;
      case 'land': this.note(110, t, 0.12, 0.4, 'sine', o, 900, 55); break;
      case 'ramp': this.note(220, t, 0.45, 0.2, 'sawtooth', o, 2600, 880); break;
      case 'cat': this.note(700, t, 0.3, 0.16, 'sawtooth', o, 2300, 420); break;
      case 'walker': this.note(260, t, 0.13, 0.25, 'sawtooth', o, 1400, 340); this.note(330, t + 0.15, 0.22, 0.25, 'sawtooth', o, 1200, 190); break;
      case 'pad': this.note(180, t, 0.5, 0.22, 'sawtooth', o, 3200, 1100); this.burst(t, 0.45, 0.3, 'bandpass', 700, o, 3200); break;
      case 'magnet': [67, 74, 79].forEach((n, i) => this.note(hz(n), t + i * 0.07, 0.28, 0.2, 'triangle', o, 4000, hz(n + 5))); break;
      case 'puddle': this.burst(t, 0.4, 0.5, 'bandpass', 1500, o, 400); break;
      case 'gulls': [0, 0.13, 0.3].forEach((d) => this.note(1500, t + d, 0.12, 0.09, 'sawtooth', o, 3600, 950)); break;
      case 'low': this.note(880, t, 0.1, 0.18, 'square', o); this.note(660, t + 0.14, 0.16, 0.18, 'square', o); break;
      case 'horn': this.note(415, t, 0.35, 0.12, 'square', o, 1800); this.note(523, t, 0.35, 0.12, 'square', o, 1800); break;
      case 'over': [69, 64, 60, 57].forEach((n, i) => this.note(hz(n), t + i * 0.16, 0.35, 0.22, 'triangle', o)); break;
      case 'tap': this.note(620, t, 0.05, 0.1, 'sine', o); break;
      case 'buy': [72, 76, 79, 84].forEach((n, i) => this.note(hz(n), t + i * 0.05, 0.2, 0.16, 'square', o)); break;
    }
  }
}
