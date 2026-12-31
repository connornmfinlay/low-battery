import type { Input } from './sim.ts';

/** Drag anywhere to steer, swipe up to hop, two buttons for brake and boost. Keyboard works too. */
export class Controls {
  private move = 0; private hop = false; private keys = new Set<string>();
  private held = { brake: false, boost: false };
  private drag = new Map<number, { x: number; y: number; t: number; hopped: boolean }>();
  onPause = () => {};
  active = false;

  constructor(surface: HTMLElement) {
    surface.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      surface.setPointerCapture(e.pointerId);
      this.drag.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, hopped: false });
    });
    surface.addEventListener('pointermove', (e) => {
      const d = this.drag.get(e.pointerId);
      if (!d) return;
      this.move += (e.clientX - d.x) * (13.5 / Math.min(520, innerWidth));   // a comfortable thumb sweep crosses the street
      d.x = e.clientX;
      // Look for a swipe before moving its start along: a slow phone can report the whole swipe late, in one go.
      if (!d.hopped && d.y - e.clientY > 42) { d.hopped = true; this.hop = true; }
      if (e.timeStamp - d.t > 220) { d.t = e.timeStamp; d.y = e.clientY; d.hopped = false; }
    });
    for (const n of ['pointerup', 'pointercancel'] as const) surface.addEventListener(n, (e) => this.drag.delete(e.pointerId));
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'Escape' || e.code === 'KeyP') return this.onPause();
      if (e.code === 'Space' && !e.repeat) this.hop = true;
      if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.clear());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  hold(el: HTMLElement, what: 'brake' | 'boost') {
    const set = (on: boolean) => { this.held[what] = on; el.classList.toggle('on', on); };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); set(true); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(n, () => set(false));
  }
  clear() { this.keys.clear(); this.drag.clear(); this.held.brake = this.held.boost = false; this.move = 0; this.hop = false; }

  read(dt: number): Input {
    const k = this.keys, side = Number(k.has('ArrowRight') || k.has('KeyD')) - Number(k.has('ArrowLeft') || k.has('KeyA'));
    const out = {
      move: this.move + side * 9.5 * dt, hop: this.hop,
      brake: this.held.brake || k.has('ArrowDown') || k.has('KeyS'),
      boost: this.held.boost || k.has('ArrowUp') || k.has('KeyW') || k.has('ShiftLeft'),
    };
    this.move = 0; this.hop = false;
    return out;
  }
}
