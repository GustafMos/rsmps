/**
 * What the visitor does, turned into the `page.input` numbers: wheel, touch drag, keys and pointer, with inertia, and a slow
 * fall by itself while nothing is touched. `position` runs from 0 to `sections`; the page itself does not scroll.
 */
import type { PageInput } from './host';

export interface InputOptions {
  sections: number;
  /** Sections per second while nothing is touched (0 = stay). */
  autoFall: number;
  /** The visitor asked for less motion: no inertia, no fall. */
  still: boolean;
}

const IDLE_MS = 3000;

export class Visitor {
  private target = 0;
  private position = 0;
  private fling = 0;
  private speed = 0;
  private px = 0;
  private py = 0;
  private x = 0;
  private y = 0;
  private moved = 0;
  private pointerSpeed = 0;
  private down = false;
  private press = 0;
  private touchedAt = -Infinity;
  private drag: { y: number; at: number } | null = null;
  private off: (() => void)[] = [];

  constructor(
    private opts: InputOptions,
    private view: Window = window,
  ) {
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, passive = true) => {
      view.addEventListener(type, fn as EventListener, { passive });
      this.off.push(() => view.removeEventListener(type, fn as EventListener));
    };
    on(
      'wheel',
      (e) => {
        const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? view.innerHeight : 1;
        this.move((e.deltaY * unit) / (view.innerHeight * 1.6));
        e.preventDefault();
      },
      false,
    );
    on('keydown', (e) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, button, a')) return;
      const step = { ArrowDown: 0.2, ArrowUp: -0.2, PageDown: 1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
      if (e.key === 'Home') this.move(-this.opts.sections);
      else if (e.key === 'End') this.move(this.opts.sections);
      else if (step !== undefined) this.move(step);
    });
    on('pointermove', (e) => this.point(e.clientX, e.clientY));
    on('pointerdown', (e) => {
      this.point(e.clientX, e.clientY);
      this.px = this.x;
      this.py = this.y;
      this.down = true;
      this.touchedAt = performance.now();
      if (e.pointerType !== 'mouse') {
        this.drag = { y: e.clientY, at: e.timeStamp };
        this.fling = 0;
      }
    });
    const up = () => {
      this.down = false;
      this.drag = null;
    };
    on('pointerup', up);
    on('pointercancel', up);
    on('blur', up);
    // a finger drags the page: one screen height is one section
    on(
      'touchmove',
      (e) => {
        const t = e.touches[0];
        this.point(t.clientX, t.clientY);
        if (this.drag) {
          const d = (this.drag.y - t.clientY) / view.innerHeight;
          const dt = Math.max(8, e.timeStamp - this.drag.at) / 1000;
          this.move(d);
          this.fling = d / dt;
          this.drag = { y: t.clientY, at: e.timeStamp };
        } else this.drag = { y: t.clientY, at: e.timeStamp };
        e.preventDefault();
      },
      false,
    );
    on('touchend', up);
  }

  private move(sections: number): void {
    this.touchedAt = performance.now();
    this.target = Math.max(0, Math.min(this.opts.sections - 0.001, this.target + sections));
  }

  private point(cx: number, cy: number): void {
    const x = Math.max(-1, Math.min(1, (cx / this.view.innerWidth) * 2 - 1));
    const y = Math.max(-1, Math.min(1, 1 - (cy / this.view.innerHeight) * 2));
    this.moved += Math.hypot(x - this.x, y - this.y);
    this.x = x;
    this.y = y;
  }

  /** Jump to a position (tests, links within the page). */
  goTo(position: number): void {
    this.move(position - this.target);
    this.position = this.target;
  }

  /** Advance by `dt` seconds and write the numbers into `out`. True when anything moved noticeably. */
  step(dt: number, out: PageInput): boolean {
    const { still, sections } = this.opts;
    const ease = (rate: number) => (still ? 1 : 1 - Math.exp(-rate * dt));
    if (!this.drag && Math.abs(this.fling) > 0.02 && !still) {
      this.target = Math.max(0, Math.min(sections - 0.001, this.target + this.fling * dt));
      this.fling *= Math.exp(-3.5 * dt);
    }
    if (!still && this.opts.autoFall && !this.down && performance.now() - this.touchedAt > IDLE_MS) this.target = Math.min(sections - 0.001, this.target + this.opts.autoFall * dt);
    const before = this.position;
    this.position += (this.target - this.position) * ease(7);
    const speed = dt > 0 ? (this.position - before) / dt : 0;
    this.speed += (speed - this.speed) * ease(8);
    this.px += (this.x - this.px) * ease(9);
    this.py += (this.y - this.py) * ease(9);
    const hand = dt > 0 ? Math.min(1, this.moved / dt / 3) : 0;
    this.moved = 0;
    this.pointerSpeed += (hand - this.pointerSpeed) * ease(6);
    this.press += ((this.down ? 1 : 0) - this.press) * ease(10);
    const next = {
      position: this.position,
      scroll: sections > 0 ? Math.min(1, this.position / sections) : 0,
      speed: Math.abs(this.speed) < 1e-3 ? 0 : this.speed,
      pointerX: this.px,
      pointerY: this.py,
      pointerSpeed: this.pointerSpeed < 1e-3 ? 0 : this.pointerSpeed,
      press: this.press < 1e-3 ? 0 : this.press,
    };
    let changed = false;
    for (const [k, v] of Object.entries(next) as [keyof typeof next, number][]) {
      if (Math.abs(out[k] - v) > 5e-4) changed = true;
      out[k] = v;
    }
    out.present = 1;
    return changed;
  }

  dispose(): void {
    for (const off of this.off.splice(0)) off();
  }
}
