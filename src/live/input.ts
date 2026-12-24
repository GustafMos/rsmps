/**
 * What the visitor does, turned into the `page.input` numbers: wheel, swipe or drag, keys, tap and hold, with a fall by itself
 * that hangs at the rest point. `position` counts sections and the page itself does not scroll; with Loop round it counts for
 * ever (both ways) and the graph wraps it, else it stays between the first and the last section.
 */
import { atRest, fallFactor, wrap } from '../engine/lib/fall/pace';
import type { PageInput } from './host';

export interface InputOptions {
  sections: number;
  /** Sections per second while nothing is touched (0 = stay). */
  autoFall: number;
  /** Progress at which the fall hangs, and how much it slows there. */
  restAt: number;
  rest: number;
  /** After the last section comes the first. */
  loop: boolean;
  /** The visitor asked for less motion: no inertia, no fall. */
  still: boolean;
}

/** Where a falling page starts: a little inside the first section, where its picture is already gathering. */
export const START_POSITION = 0.09;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const IGNORE = 'input, textarea, select, button, a, video, iframe';
const CONTROLS = (t: EventTarget | null) => typeof HTMLElement !== 'undefined' && t instanceof HTMLElement && !!t.closest(IGNORE);

interface Press {
  x: number;
  y: number;
  at: number;
  /** Farthest the pointer has been from where it went down, in css pixels. */
  far: number;
  held: number;
  lastY: number;
}

export class Visitor {
  private s: number;
  private vel = 0;
  private target: number | null = null;
  private idleHold = 0;
  private fallen = 0;
  private hang = 0;
  private speed = 0;
  private tx = 0;
  private ty = 0;
  private px = 0;
  private py = 0;
  private pvx = 0;
  private pvy = 0;
  private lastX = 0;
  private lastY = 0;
  private moved = 0;
  private pointerSpeed = 0;
  private press = 0;
  private down: Press | null = null;
  private frozen = false;
  private stopped = false;
  /** The visitor has done something that moves the page (scrolled, swiped, tapped, pressed a key). */
  acted = false;
  private off: (() => void)[] = [];

  constructor(
    private opts: InputOptions,
    private view: Window = window,
  ) {
    this.s = opts.still ? opts.restAt : opts.autoFall > 0 ? START_POSITION : 0;
    const on = (type: string, fn: (e: any) => void, passive = true) => {
      view.addEventListener(type, fn as EventListener, { passive });
      this.off.push(() => view.removeEventListener(type, fn as EventListener));
    };
    on(
      'wheel',
      (e: WheelEvent) => {
        // paused: the wheel is left to whatever is on top
        if (this.stopped) return;
        e.preventDefault();
        const d = clamp(e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? view.innerHeight : 1), -240, 240);
        this.s = this.bound(this.s + d * 0.00025);
        this.push(d * 0.0022);
      },
      false,
    );
    on(
      'keydown',
      (e: KeyboardEvent) => {
        if (this.stopped || CONTROLS(e.target)) return;
        const dir = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
        if (e.key === 'Home') this.glide(this.opts.restAt);
        else if (e.key === 'End') this.glide(this.opts.sections - 1 + this.opts.restAt);
        else if (dir !== undefined) this.stepTo(dir);
        else return;
        e.preventDefault();
      },
      false,
    );
    on('pointerdown', (e: PointerEvent) => {
      if (this.stopped) return;
      this.point(e.clientX, e.clientY);
      this.lastX = this.tx;
      this.lastY = this.ty;
      if (CONTROLS(e.target) || e.button > 0) return;
      this.down = { x: e.clientX, y: e.clientY, at: e.timeStamp, far: 0, held: 0, lastY: e.clientY };
    });
    on('pointermove', (e: PointerEvent) => {
      if (this.stopped) return;
      this.point(e.clientX, e.clientY);
      const p = this.down;
      if (!p) return;
      p.far = Math.max(p.far, Math.hypot(e.clientX - p.x, e.clientY - p.y));
      const dy = (p.lastY - e.clientY) / view.innerHeight;
      p.lastY = e.clientY;
      // a swipe up falls deeper; mostly upright strokes only
      if (p.far > 14 && Math.abs(e.clientY - p.y) > Math.abs(e.clientX - p.x) * 1.2) {
        this.s = this.bound(this.s + dy * 0.34);
        this.push(dy * 1.7);
      }
    });
    on('pointerup', (e: PointerEvent) => {
      const p = this.down;
      this.down = null;
      if (p && p.far < 9 && e.timeStamp - p.at < 450) this.tap();
    });
    const drop = () => (this.down = null);
    on('pointercancel', drop);
    on('blur', drop);
    on('deviceorientation', (e: DeviceOrientationEvent) => {
      if (this.stopped || e.gamma == null || e.beta == null) return;
      this.tx = clamp(e.gamma / 24, -1, 1);
      this.ty = clamp((45 - e.beta) / 30, -1, 1);
    });
  }

  private bound(s: number): number {
    return this.opts.loop ? s : clamp(s, 0, this.opts.sections - 0.001);
  }

  private push(v: number): void {
    this.acted = true;
    this.vel = clamp(this.vel + v, -1.6, 1.6);
    this.target = null;
    this.idleHold = v < 0 ? 3 : 0;
    this.frozen = false;
  }

  private glide(to: number): void {
    this.acted = true;
    this.target = this.bound(to);
    this.vel = 0;
    this.idleHold = 4;
    this.frozen = false;
  }

  /** One key press: to the next or the previous rest point. */
  private stepTo(dir: number): void {
    const { restAt } = this.opts;
    const from = this.target ?? this.s;
    const base = Math.floor(from);
    this.glide(dir > 0 ? base + 1 + restAt : (from - base > restAt + 0.07 ? base : base - 1) + restAt);
  }

  /** A short tap: on to the sharp picture, or from its far side on to the next one. */
  private tap(): void {
    const { restAt } = this.opts;
    const base = Math.floor(this.s);
    const ph = this.s - base;
    if (ph >= restAt + 0.2) this.glide(base + 1 + restAt);
    else if (ph < restAt - 0.2) this.glide(base + restAt);
  }

  private point(cx: number, cy: number): void {
    const x = clamp((cx / this.view.innerWidth) * 2 - 1, -1, 1);
    const y = clamp(1 - (cy / this.view.innerHeight) * 2, -1, 1);
    this.moved += Math.hypot(x - this.tx, y - this.ty);
    this.tx = x;
    this.ty = y;
  }

  /** Jump to a position (tests, links within the page). */
  goTo(position: number): void {
    this.s = this.bound(position);
    this.vel = 0;
    this.target = null;
    this.idleHold = 4;
  }

  /** Stand still at a position with nothing moving (pictures that can be compared); any input lets go. */
  hold(position: number): void {
    this.goTo(position);
    this.frozen = true;
  }

  get paused(): boolean {
    return this.stopped;
  }

  /**
   * Stand where it is (a page is open over the picture): no fall, inputs ignored, the pointer calm. Nothing is saved up, so
   * letting go does not jump.
   */
  pause(on: boolean): void {
    if (on === this.stopped) return;
    this.stopped = on;
    if (!on) return;
    this.tx = this.px;
    this.ty = this.py;
    this.pvx = this.pvy = this.moved = this.pointerSpeed = this.press = this.speed = this.vel = 0;
    this.target = null;
    this.down = null;
  }

  /** Advance by `dt` seconds and write the numbers into `out`. True when anything moved noticeably. */
  step(dt: number, out: PageInput): boolean {
    const { still, sections, restAt, loop } = this.opts;
    const before = this.s;
    let ph = wrap(this.s, 1);
    if (this.frozen) {
      this.tx = this.ty = this.px = this.py = this.pvx = this.pvy = this.moved = this.pointerSpeed = this.press = this.speed = this.hang = 0;
    } else if (!this.stopped) {
      if (this.target !== null) {
        this.s += (this.target - this.s) * (still ? 1 : 1 - Math.exp(-2.6 * dt));
        if (Math.abs(this.target - this.s) < 0.004) this.target = null;
      } else {
        this.idleHold = Math.max(0, this.idleHold - dt);
        // time to see the first picture before the fall gathers speed
        let idle = this.opts.autoFall * fallFactor(ph, this.opts) * (this.fallen < 0.1 ? 0.5 : 1);
        if (still || this.idleHold > 0 || (this.down && this.down.far >= 9)) idle = 0;
        // holding still pulls you under
        if (this.down && this.down.far < 9) {
          this.down.held += dt;
          const t = clamp((this.down.held - 0.4) / 0.7, 0, 1);
          idle += 0.24 * t * t * (3 - 2 * t);
        }
        this.s += idle * dt + (still ? 0 : this.vel * dt);
      }
      this.vel *= Math.exp(-3.2 * dt);
      this.s = this.bound(this.s);
      this.fallen += this.s - before;
      ph = wrap(this.s, 1);
      // leaving the rest point it runs out quickly, not at once: what it drives eases back
      this.hang = atRest(ph, { restAt, rest: this.opts.rest }) ? this.hang + dt : Math.max(0, Math.min(this.hang, 5) - dt * 10);
      const speed = dt > 0 ? (this.s - before) / dt : 0;
      this.speed += (speed - this.speed) * (still ? 1 : 1 - Math.exp(-8 * dt));
      // the camera has weight: the pointer is followed on a spring
      if (still) {
        this.px = this.tx;
        this.py = this.ty;
      } else {
        // (in small steps: a long frame must not fling the spring)
        for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
          const h = Math.min(left, 1 / 60);
          this.pvx += ((this.tx - this.px) * 14 - this.pvx * 5.5) * h;
          this.px += this.pvx * h;
          this.pvy += ((this.ty - this.py) * 14 - this.pvy * 5.5) * h;
          this.py += this.pvy * h;
        }
      }
      const hand = dt > 0 ? Math.min(1, this.moved / dt / 3) : 0;
      this.moved = 0;
      this.pointerSpeed += (hand - this.pointerSpeed) * (1 - Math.exp(-6 * dt));
      this.press += ((this.down ? 1 : 0) - this.press) * (1 - Math.exp(-10 * dt));
    }
    const next = {
      position: this.s,
      scroll: sections > 0 ? (loop ? wrap(this.s, sections) : this.s) / sections : 0,
      speed: Math.abs(this.speed) < 1e-3 ? 0 : this.speed,
      pointerX: this.px,
      pointerY: this.py,
      pointerSpeed: this.pointerSpeed < 1e-3 ? 0 : this.pointerSpeed,
      press: this.press < 1e-3 ? 0 : this.press,
      rest: this.down ? 0 : this.hang,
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
