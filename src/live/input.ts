/**
 * What the visitor does, turned into the `page.input` numbers: wheel, swipe or drag, keys, tap and hold, with a fall by itself
 * that hangs at the rest point. `position` counts sections and the page itself does not scroll; with Loop round it counts for
 * ever (both ways) and the graph wraps it, else it stays between the first and the last section.
 */
import { atRest, fallFactor, wrap } from '../engine/lib/fall/pace';
import type { PageInput } from './host';
import { isTap } from './spots';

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
  /** One section for each swipe, wheel notch, key or button; nothing moves by itself. */
  step?: boolean;
  /** Falling only: the hand throws you on and it coasts back to the creep; two fingers pinch. */
  momentum?: boolean;
  /** With momentum: a throw carries over several sections and comes to rest on the nearest one. */
  snap?: boolean;
  /** A project that opens beside the picture does not move the page to its section. */
  stay?: boolean;
  /** Momentum: a finger or button held down (not scrolling) goes on by this many sections per second. */
  hold?: number;
  /** A tap on a thing of another section, or a mouse resting on it, goes there; a tap on the current one opens it. */
  visit?: boolean;
  /** A sideways stroke turns the picture (Drag) and does not move the page. */
  turns?: boolean;
  /** Step by step: only a quick sideways swipe (or wheel, key, button) steps; a finger on the picture does not move the page. */
  flick?: boolean;
}

/** Snap to section: how quickly a throw slows, the fastest it goes, and how stiffly it lands. */
const THROW = { drag: 2.7, most: 14, stiff: 6 };

/** Seconds a step takes to reach the next rest point. */
export const STEP_SECONDS = 0.9;
/** After a wheel step the wheel does nothing for this long, in milliseconds. */
const WHEEL_LOCK = 700;
/** A project beside the picture shows its next picture this often, and keeps a chosen one this much longer. */
export const PICTURE_SECONDS = 0.72;
const CHOSEN_HOLD = 2.5;
const TAPPED_HOLD = 1.5;
/** Drag: a sideways stroke of half the window goes from middle to end; past the soft end it gives only a little. */
const DRAG = { soft: 0.85, give: 0.3, drag: 3.2 };

/** The dragged value after a pull of `d`: beyond the soft ends it resists, and it never passes -1..1. Pure. */
export function pulled(value: number, d: number): number {
  const out = Math.abs(value) >= DRAG.soft && value * d > 0;
  return clamp(value + d * (out ? DRAG.give : 1), -1, 1);
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** A finger that strokes from one of these still scrolls; a tap stays theirs. */
const LINKS = (t: EventTarget | null) => typeof HTMLElement !== 'undefined' && t instanceof HTMLElement && !!t.closest('a, button') && !t.closest('input, textarea, select, video, iframe');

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
  /** Step by step: the position and the section when it went down, and which way the drag runs. */
  from: number;
  section: number;
  axis?: 'x' | 'y';
  lastX: number;
  /** This stroke turns the picture. */
  turning?: boolean;
  turnX?: number;
  turnAt?: number;
  id?: number;
  /** A finger: it points only while it rests or strokes sideways, and leaves nothing behind. */
  touch?: boolean;
  /** It went down on a link or a button. */
  link?: boolean;
  /** Where it is now, seconds it has been down, and whether the stroke is a scroll. */
  cx: number;
  cy: number;
  age: number;
  scrolls?: boolean;
  /** Momentum: speed of the drag, sections per second, and when it last moved. */
  v: number;
  moved: number;
}

export class Visitor {
  private s: number;
  private vel = 0;
  private target: number | null = null;
  private idleHold = 0;
  /** Snap to section: where it is coming to rest (null: still coasting), and how long since it was last pushed. */
  private goal: number | null = null;
  private idle = 1;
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
  /** The press began on words, not on the picture. */
  private onWords = false;
  private press = 0;
  private down: Press | null = null;
  /** The sideways turn and its speed. */
  private turned = 0;
  private turnVel = 0;
  /** Step by step: the way being glided. */
  private way: { from: number; to: number; t: number } | null = null;
  private wheelSum = 0;
  private wheelLast = 0;
  private wheelSize = 0;
  private wheelLock = 0;
  private frozen = false;
  private stopped = false;
  /** A project is open beside the picture: nothing falls, the camera still tilts. */
  private sitting: { goal: number; v: number } | null = null;
  private opened = 0;
  private openVel = 0;
  private item = 0;
  private clock = 0;
  /** Seconds a project's picture shows before the next (the page's words may slow it or stop it). */
  every = PICTURE_SECONDS;
  /** Which picture of the open project shows: counts up. */
  count = 0;
  /** A second finger, and how far apart the two were. */
  private second: { id: number; x: number; y: number } | null = null;
  private pinch = 0;
  /** Which clickable thing of the picture lies at this window point, or -1. Set by the page's runtime. */
  hit?: (x: number, y: number) => number;
  /** A tap or click on such a thing. Set by the page's words layer. */
  onPick?: (item: number) => void;
  /** Where a mouse or pen hovers (a finger does not). */
  private over: { x: number; y: number; control: boolean } | null = null;
  private tapped: number | null = null;
  /** The visitor has done something that moves the page (scrolled, swiped, tapped, pressed a key). */
  acted = false;
  private off: (() => void)[] = [];

  constructor(
    private opts: InputOptions,
    private view: Window = window,
  ) {
    this.s = opts.still || opts.step || opts.snap ? opts.restAt : opts.autoFall > 0 ? START_POSITION : 0;
    const on = (type: string, fn: (e: any) => void, passive = true) => {
      view.addEventListener(type, fn as EventListener, { passive });
      this.off.push(() => view.removeEventListener(type, fn as EventListener));
    };
    on(
      'wheel',
      (e: WheelEvent) => {
        // paused: the wheel is left to whatever is on top
        // (with a project open the wheel scrolls its panel)
        if (this.stopped || this.sitting) return;
        e.preventDefault();
        if (this.opts.step) return this.wheelStep(e);
        if (this.opts.momentum) {
          // (a touchpad's pinch comes as a wheel with Ctrl)
          const raw = clamp(e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? view.innerHeight : 1), -160, 160);
          if (this.opts.snap) return this.push(raw * (e.ctrlKey ? -0.05 : 0.034));
          return this.push(raw * (e.ctrlKey ? -0.012 : 0.0034));
        }
        const d = clamp(e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? view.innerHeight : 1), -240, 240);
        this.s = this.bound(this.s + d * 0.00025);
        this.push(d * 0.0022);
      },
      false,
    );
    on(
      'keydown',
      (e: KeyboardEvent) => {
        if (this.stopped || this.sitting) return;
        // the arrow buttons of the page keep the arrow keys working after a click; step by step, links and buttons do too
        const arrows = e.key.startsWith('Arrow');
        const ours = arrows && typeof HTMLElement !== 'undefined' && e.target instanceof HTMLElement && !!e.target.closest(this.opts.step ? 'a, button' : '.pl-arrow');
        if (CONTROLS(e.target) && !ours) return;
        const dir = { ArrowDown: 1, ArrowRight: 1, PageDown: 1, ArrowUp: -1, ArrowLeft: -1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
        if (e.key === 'Home') this.jump(0);
        else if (e.key === 'End') this.jump(this.opts.sections - 1);
        else if (this.opts.momentum && this.opts.snap && !this.opts.step && dir !== undefined) this.land(this.nearest(this.goal ?? this.s) + dir);
        else if (this.opts.momentum && !this.opts.step && dir !== undefined) this.push(dir * 0.85);
        // a key held down does not pile up steps
        else if (dir !== undefined) {
          if (!(this.opts.step && e.repeat && this.way)) this.turn(dir);
        }
        else return;
        e.preventDefault();
      },
      false,
    );
    on('pointerdown', (e: PointerEvent) => {
      if (e.pointerType === 'touch') this.over = null;
      this.tapped = null;
      if (this.stopped) return;
      const touch = e.pointerType === 'touch';
      this.point(e.clientX, e.clientY, touch);
      this.lastX = this.tx;
      this.lastY = this.ty;
      const link = touch && LINKS(e.target);
      if ((CONTROLS(e.target) && !link) || e.button > 0 || this.inPanel(e.target)) return;
      if (this.down && this.opts.momentum && !this.opts.step && !this.sitting && e.pointerId !== this.down.id) {
        this.second = { id: e.pointerId, x: e.clientX, y: e.clientY };
        this.pinch = Math.hypot(e.clientX - this.down.lastX, e.clientY - this.down.lastY);
        this.down.far = 99;
        return;
      }
      this.onWords = !!(e.target as Element | null)?.closest?.('p, h1, h2, h3, li, a, button');
      this.down = { x: e.clientX, y: e.clientY, at: e.timeStamp, far: 0, held: 0, lastY: e.clientY, lastX: e.clientX, from: this.s, section: this.sectionNow(), id: e.pointerId, v: 0, moved: e.timeStamp, touch, link, cx: e.clientX, cy: e.clientY, age: 0 };
      if (this.opts.momentum && !this.opts.step && !this.sitting) {
        this.vel = 0;
        this.target = null;
        this.goal = this.s;
      }
    });
    // a drag that starts on the picture must not mark the words it passes; one that starts on words still can
    on('selectstart', (e: Event) => {
      if (this.down && !this.sitting && !this.onWords) e.preventDefault();
    }, false);
    on('pointermove', (e: PointerEvent) => {
      this.rested = 0;
      this.pointed = e.pointerType !== 'touch';
      this.over = e.pointerType === 'touch' ? null : { x: e.clientX, y: e.clientY, control: CONTROLS(e.target) };
      if (this.stopped) return;
      const p = this.down;
      this.point(e.clientX, e.clientY, e.pointerType === 'touch');
      if (!p) return;
      if (p.touch && e.pointerId === p.id) {
        p.cx = e.clientX;
        p.cy = e.clientY;
        const dx = Math.abs(e.clientX - p.x);
        const dy = Math.abs(e.clientY - p.y);
        if (Math.max(dx, dy) > 8 && dy > dx * 1.2) p.scrolls = true;
      }
      const two = this.second;
      if (two && (e.pointerId === two.id || e.pointerId === p.id)) {
        if (e.pointerId === two.id) Object.assign(two, { x: e.clientX, y: e.clientY });
        else Object.assign(p, { lastX: e.clientX, lastY: e.clientY });
        return this.spread(Math.hypot(two.x - p.lastX, two.y - p.lastY));
      }
      p.far = Math.max(p.far, Math.hypot(e.clientX - p.x, e.clientY - p.y));
      if (this.sitting) return;
      if (this.opts.turns && this.turnStroke(p, e.clientX, e.clientY, e.timeStamp)) return;
      if (this.opts.step) return this.drag(p, e.clientX, e.clientY);
      if (this.opts.momentum) return this.swipe(p, e.clientX, e.clientY, e.timeStamp);
      const dy = (p.lastY - e.clientY) / view.innerHeight;
      p.lastY = e.clientY;
      // a swipe up falls deeper; mostly upright strokes only
      if (p.far > 14 && Math.abs(e.clientY - p.y) > Math.abs(e.clientX - p.x) * 1.2) {
        this.s = this.bound(this.s + dy * 0.34);
        this.push(dy * 1.7);
      }
    });
    on('pointerup', (e: PointerEvent) => {
      if (this.second && (e.pointerId === this.second.id || e.pointerId === this.down?.id)) {
        // the pinch is over when either finger leaves
        this.second = null;
        this.down = null;
        return;
      }
      const p = this.down;
      this.down = null;
      if (!p) return;
      if (p.touch) this.tx = this.ty = 0;
      const tapped = isTap(p.far, e.timeStamp - p.at, this.opts.momentum ? 12 : 9);
      if (tapped && p.link) return;
      // a tap on a thing in the picture opens it, and does not move the page
      const item = tapped && this.onPick ? (this.hit?.(e.clientX, e.clientY) ?? -1) : -1;
      if (item >= 0 && this.elsewhere(item)) {
        this.jump(item);
        return;
      }
      if (item >= 0 && !(this.sitting && item === this.item)) {
        this.tapped = item;
        if (this.opts.step && !this.sitting) this.settle(this.sectionNow());
        return;
      }
      if (p.turning) {
        if (e.timeStamp - (p.turnAt ?? 0) > 90) this.turnVel = 0;
        if (this.opts.step) this.settle(this.sectionNow());
        return;
      }
      if (this.sitting) {
        // a tap on the picture shows the next one
        if (tapped) {
          this.count++;
          this.clock = -TAPPED_HOLD;
        }
      } else if (this.opts.step) this.letGo(p, e.timeStamp);
      else if (this.opts.momentum && this.opts.snap) this.throwTo(!tapped && e.timeStamp - p.moved < 90 ? p.v : 0);
      else if (this.holding(p) > 0) this.vel = this.holding(p);
      else if (tapped) this.tap();
      else if (this.opts.momentum && e.timeStamp - p.moved < 90) this.vel = clamp(p.v, -2.6, 2.6);
    });
    // (on the click, not on the lift: the page that opens must not be what a finger's click lands on)
    on('click', () => {
      const item = this.tapped;
      this.tapped = null;
      if (item !== null) this.onPick?.(item);
    });
    on('pointerout', (e: PointerEvent) => {
      if (!e.relatedTarget) this.over = null;
    });
    const drop = () => {
      const p = this.down;
      this.down = null;
      this.second = null;
      if (p?.touch) this.tx = this.ty = 0;
      if (p && this.opts.step && !this.sitting) this.settle(this.sectionNow());
      else if (p && this.opts.snap && this.opts.momentum && !this.sitting) this.throwTo(0);
    };
    on('pointercancel', drop);
    on('blur', drop);
    on('deviceorientation', (e: DeviceOrientationEvent) => {
      if (this.stopped || e.gamma == null || e.beta == null) return;
      // tilting the phone looks around; however it is held, that is soon the middle again
      const t = (this.held ??= { g: e.gamma, b: e.beta, at: e.timeStamp });
      const k = 1 - Math.exp(-Math.min(1000, Math.max(0, e.timeStamp - t.at)) / 1500);
      t.g += (e.gamma - t.g) * k;
      t.b += (e.beta - t.b) * k;
      t.at = e.timeStamp;
      // (past upright the angles jump: that is a new way of holding it)
      if (Math.abs(e.gamma - t.g) > 60 || Math.abs(e.beta - t.b) > 90) Object.assign(t, { g: e.gamma, b: e.beta });
      if (this.down) return;
      const lean = (d: number, full: number) => clamp((Math.sign(d) * Math.max(0, Math.abs(d) - 2)) / full, -1, 1);
      this.tx = lean(e.gamma - t.g, 24);
      this.ty = lean(t.b - e.beta, 30);
    });
  }

  /** A stroke that runs sideways pulls the picture round. True when it is one. */
  private turnStroke(p: Press, x: number, y: number, at: number): boolean {
    if (p.far < 10) return !p.axis;
    p.axis ??= Math.abs(x - p.x) > Math.abs(y - p.y) ? 'x' : 'y';
    if (p.axis !== 'x') return false;
    // pulled to the left counts up, like pushing on to the next
    const d = ((p.turnX ?? p.x) - x) / (this.view.innerWidth * 0.5);
    this.turned = pulled(this.turned, d);
    this.turnVel = this.opts.still ? 0 : clamp(d / (Math.max(8, at - (p.turnAt ?? p.at)) / 1000), -2.5, 2.5);
    Object.assign(p, { turning: true, turnX: x, turnAt: at, lastX: x, lastY: y });
    this.acted = true;
    return true;
  }

  /** The turn coasts on a little, and springs back inside its ends. */
  private stepTurn(dt: number): void {
    if (this.down?.turning) return;
    this.turned = clamp(this.turned + this.turnVel * dt, -1, 1);
    this.turnVel *= Math.exp(-DRAG.drag * dt);
    if (Math.abs(this.turnVel) < 0.001) this.turnVel = 0;
    const end = clamp(this.turned, -DRAG.soft, DRAG.soft);
    if (this.turned !== end) this.turned += (end - this.turned) * (this.opts.still ? 1 : 1 - Math.exp(-8 * dt));
  }

  private bound(s: number): number {
    return this.opts.loop ? s : clamp(s, 0, this.opts.sections - 0.001);
  }

  private push(v: number): void {
    this.acted = true;
    const most = this.opts.momentum ? (this.opts.snap ? THROW.most : 2.6) : 1.6;
    this.goal = null;
    this.idle = 0;
    this.vel = clamp(this.vel + v, -most, most);
    this.target = null;
    this.idleHold = v < 0 && !this.opts.momentum ? 3 : 0;
    this.frozen = false;
  }

  /** The rest point nearest to a position. */
  private nearest(s: number): number {
    return Math.round(s - this.opts.restAt);
  }

  /** Snap to section: go to this rest point. */
  private land(section: number): void {
    this.acted = true;
    this.goal = this.bound(section + this.opts.restAt);
    this.target = null;
    this.frozen = false;
    this.idle = 1;
  }

  /** Snap to section: let go with this speed, in sections per second. */
  private throwTo(v: number): void {
    const speed = clamp(v, -THROW.most, THROW.most);
    const { restAt } = this.opts;
    let n = this.nearest(this.s + speed / THROW.drag);
    if (n === this.nearest(this.s) && Math.abs(speed) > 0.9) n = speed > 0 ? Math.ceil(this.s - restAt) : Math.floor(this.s - restAt);
    this.vel = speed;
    this.land(n);
  }

  /** Snap to section, one frame: coast, pick the rest point, and settle on it with a spring. */
  private coast(dt: number): void {
    this.idle += dt;
    if (this.down) return;
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      if (this.goal === null) {
        this.vel *= Math.exp(-THROW.drag * h);
        this.s = this.bound(this.s + this.vel * h);
        if (this.idle > 0.1) this.throwTo(this.vel);
        continue;
      }
      const d = this.goal - this.s;
      if (Math.abs(d) < 0.0015 && Math.abs(this.vel) < 0.02) {
        this.s = this.goal;
        this.vel = 0;
        continue;
      }
      if (this.opts.still) {
        this.s = this.goal;
        this.vel = 0;
      } else {
        // far away: the speed that would arrive by itself; near: a spring
        if (Math.abs(d) > 1) this.vel += (clamp(d * THROW.drag, -THROW.most, THROW.most) - this.vel) * (1 - Math.exp(-14 * h));
        else this.vel += (d * THROW.stiff * THROW.stiff - this.vel * THROW.stiff * 1.7) * h;
        this.s += this.vel * h;
      }
    }
  }

  private glide(to: number): void {
    this.acted = true;
    this.target = this.bound(to);
    this.vel = 0;
    this.idleHold = 4;
    this.frozen = false;
  }

  private sectionNow(): number {
    return Math.round(this.s - this.opts.restAt);
  }

  /** Step by step: glide to the rest point of a section. */
  private settle(section: number): void {
    const { restAt, sections, loop, still } = this.opts;
    const to = (loop ? section : clamp(section, 0, sections - 1)) + restAt;
    this.target = null;
    this.vel = 0;
    this.frozen = false;
    if (still) {
      this.s = to;
      this.way = null;
    } else this.way = Math.abs(to - this.s) < 1e-4 ? null : { from: this.s, to, t: 0 };
  }

  private jump(section: number): void {
    if (this.opts.snap && this.opts.momentum && !this.opts.step) return this.land(section);
    if (!this.opts.step) return this.glide(section + this.opts.restAt);
    this.acted = true;
    // going round: the nearest pass of that section
    const n = this.opts.sections;
    const now = this.sectionNow();
    this.settle(this.opts.loop ? now + wrap(section - now + n / 2, n) - Math.floor(n / 2) : section);
  }

  /** One section on (1) or back (-1): a key or one of the page's arrow buttons. */
  turn(dir: number): void {
    if (this.stopped || this.sitting) return;
    if (this.opts.snap && this.opts.momentum && !this.opts.step) return this.land(this.nearest(this.goal ?? this.s) + Math.sign(dir));
    if (!this.opts.step) return this.stepTo(dir);
    this.acted = true;
    this.settle((this.way ? Math.round(this.way.to - this.opts.restAt) : this.sectionNow()) + Math.sign(dir));
  }

  private wheelStep(e: WheelEvent): void {
    const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    const d = raw * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? this.view.innerHeight : 1);
    const gap = e.timeStamp - this.wheelLast;
    // a touchpad keeps sending a fading tail after a flick: that is still the same flick
    const tail = gap < 120 && Math.abs(d) < this.wheelSize;
    this.wheelLast = e.timeStamp;
    this.wheelSize = Math.abs(d);
    if (e.timeStamp < this.wheelLock || (tail && this.wheelSum === 0)) return;
    if (gap > 250) this.wheelSum = 0;
    this.wheelSum += d;
    if (Math.abs(this.wheelSum) < 30) return;
    this.turn(this.wheelSum);
    this.wheelSum = 0;
    this.wheelLock = e.timeStamp + WHEEL_LOCK;
  }

  /** The picture follows the finger, sideways or up and down, by one section at most. */
  private drag(p: Press, x: number, y: number): void {
    if (p.far < 10) return;
    p.axis ??= Math.abs(x - p.x) > Math.abs(y - p.y) ? 'x' : 'y';
    if (this.opts.flick) {
      Object.assign(p, { lastX: x, lastY: y });
      return;
    }
    const d = p.axis === 'x' ? (p.x - x) / this.view.innerWidth : (p.y - y) / this.view.innerHeight;
    this.acted = true;
    this.way = null;
    this.frozen = false;
    this.s = this.bound(p.from + clamp(d * 1.25, -1, 1));
    p.lastX = x;
    p.lastY = y;
  }

  /** A quick swipe goes one section on; a slow drag lets go to the nearest. A tap stays. */
  private letGo(p: Press, at: number): void {
    if (this.opts.flick) {
      // the hands of the picture are the finger's: only a clear sideways swipe turns the page
      const dx = p.x - p.lastX;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(p.y - p.lastY) * 1.2 && (at - p.at < 900 || Math.abs(dx) > this.view.innerWidth * 0.4)) this.settle(p.section + Math.sign(dx));
      return;
    }
    const moved = p.axis === 'x' ? p.x - p.lastX : p.axis === 'y' ? p.y - p.lastY : 0;
    if (p.axis && at - p.at < 600 && Math.abs(moved) > 30) this.settle(p.section + Math.sign(moved));
    else this.settle(this.sectionNow());
  }

  /** One key press: to the next or the previous rest point. */
  private stepTo(dir: number): void {
    const { restAt } = this.opts;
    const from = this.target ?? this.s;
    const base = Math.floor(from);
    this.glide(dir > 0 ? base + 1 + restAt : (from - base > restAt + 0.07 ? base : base - 1) + restAt);
  }

  /** Sections per second a held hand gives: it picks up over half a second. */
  private holding(p: Press): number {
    return (this.opts.hold ?? 0) * clamp((p.held - 0.15) / 0.5, 0, 1);
  }

  /** A short tap: on to the sharp picture, or from its far side on to the next one. */
  private tap(): void {
    if (this.opts.momentum) return this.push(0.55);
    const { restAt } = this.opts;
    const base = Math.floor(this.s);
    const ph = this.s - base;
    if (ph >= restAt + 0.2) this.glide(base + 1 + restAt);
    else if (ph < restAt - 0.2) this.glide(base + restAt);
  }

  /** The open panel is not the picture: a touch there is for reading and scrolling. */
  private inPanel(t: EventTarget | null): boolean {
    return !!this.sitting && typeof HTMLElement !== 'undefined' && t instanceof HTMLElement && !!t.closest('.pl-page');
  }

  /** Momentum: the fall follows the finger up and down, and keeps its speed when let go. */
  private swipe(p: Press, x: number, y: number, at: number): void {
    // with snapping a shorter stroke goes further, and sideways counts too
    const ds = this.opts.snap ? (p.lastY - y + p.lastX - x) / (this.view.innerHeight * 0.28) : (p.lastY - y) / (this.view.innerHeight * 0.62);
    p.lastY = y;
    p.lastX = x;
    this.s = this.bound(this.s + ds);
    p.v = p.v * 0.4 + (ds / (Math.max(8, at - p.moved) / 1000)) * 0.6;
    p.moved = at;
    if (p.far > 10) {
      this.acted = true;
      this.frozen = false;
    }
  }

  /** Two fingers apart falls in, together goes back. */
  private spread(distance: number): void {
    const now = Math.max(distance, 8);
    if (this.pinch > 0) {
      const ds = Math.log(now / Math.max(8, this.pinch)) * 0.9;
      this.s = this.bound(this.s + ds);
      this.vel = clamp(ds * 40, -2.5, 2.5);
      this.acted = true;
      this.frozen = false;
    }
    this.pinch = now;
  }

  /**
   * A project opens beside the picture (its number), or closes (null). Opening goes to its section, the short way round, with a
   * little rush when it is far.
   */
  project(item: number | null): void {
    if (item === null) {
      if (!this.sitting) return;
      this.sitting = null;
      this.vel = this.idleHold = 0;
      this.down = null;
      // step by step: left standing at a rest point
      if (this.opts.step) this.settle(this.sectionNow());
      return;
    }
    const { sections, loop, restAt, still } = this.opts;
    const here = Math.floor(this.s + 0.22);
    const delta = loop ? wrap(item - here + sections / 2, sections) - Math.floor(sections / 2) : item - here;
    const goal = this.opts.stay ? this.s : this.bound(here + delta + restAt);
    const far = !this.opts.stay && Math.abs(delta) > 1;
    let v = far ? 1.2 * Math.sign(delta) : (this.sitting?.v ?? this.vel);
    if (still) {
      this.s = goal;
      this.opened = 1;
      v = 0;
    } else if (far) this.s = this.bound(goal - 0.35 * Math.sign(delta));
    this.sitting = { goal, v };
    this.goal = goal;
    this.item = item;
    this.count = 0;
    this.clock = -0.4;
    this.vel = 0;
    this.way = null;
    this.target = null;
    this.down = null;
    this.second = null;
    this.frozen = false;
    this.acted = true;
  }

  /** Show this picture of the open project and keep it a while (a click on a small picture). */
  picture(n: number): void {
    this.count = n;
    this.clock = -CHOSEN_HOLD;
  }

  /** The spring of a project opening and closing, and its pictures going round. */
  private stepSide(dt: number): void {
    const want = this.sitting ? 1 : 0;
    if (this.opts.still) {
      this.opened = want;
      this.openVel = 0;
    } else {
      for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        this.openVel += ((want - this.opened) * 60 - this.openVel * 13) * h;
        this.opened += this.openVel * h;
        const sit = this.sitting;
        if (sit) {
          sit.v += ((sit.goal - this.s) * 38 - sit.v * 11) * h;
          this.s += sit.v * h;
        }
      }
      if (!want && this.opened < 0.001) this.opened = this.openVel = 0;
    }
    if (this.sitting) {
      this.clock += dt;
      if (this.clock > (this.opts.still ? Math.max(3, this.every) : this.every)) {
        this.clock = 0;
        this.count++;
      }
    }
  }

  /** How the phone has been held lately. */
  private held?: { g: number; b: number; at: number };
  /** A mouse that moved and has not gone to anything yet, and how long it has lain still. */
  private pointed = false;
  private rested = 0;
  /** Where the last mouse or finger was: what a trail follows (it stays when the finger lifts). */
  private markX = 0;
  private markY = 0;

  /** `finger`: the picture is not turned to it here (step() does that for one that rests or strokes sideways). */
  private point(cx: number, cy: number, finger = false): void {
    const x = clamp((cx / this.view.innerWidth) * 2 - 1, -1, 1);
    const y = clamp(1 - (cy / this.view.innerHeight) * 2, -1, 1);
    this.moved += Math.hypot(x - this.markX, y - this.markY);
    this.markX = x;
    this.markY = y;
    if (finger) return;
    this.tx = x;
    this.ty = y;
  }

  /** Jump to a position (tests, links within the page). */
  goTo(position: number): void {
    this.s = this.bound(position);
    this.goal = this.s;
    this.way = null;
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
    this.second = null;
    // a step under way is finished behind the open page: nothing is left standing between two sections
    if (this.way) this.s = this.way.to;
    this.way = null;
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
    const p = this.down;
    if (p?.touch && !this.stopped) {
      p.age += dt;
      const points = !p.scrolls && (p.age > 0.12 || p.far > 10);
      this.tx = points ? clamp((p.cx / this.view.innerWidth) * 2 - 1, -1, 1) : 0;
      this.ty = points ? clamp(1 - (p.cy / this.view.innerHeight) * 2, -1, 1) : 0;
    }
    if (this.frozen) {
      this.tx = this.ty = this.px = this.py = this.pvx = this.pvy = this.moved = this.pointerSpeed = this.press = this.speed = this.hang = 0;
    } else if (!this.stopped) {
      this.stepTurn(dt);
      this.visitHovered(dt);
      this.stepSide(dt);
      if (this.sitting) {
        // the spring above holds the page on the project
      } else if (this.opts.momentum && this.opts.snap && !this.opts.step) {
        this.coast(dt);
      } else if (this.opts.step) {
        const way = this.way;
        if (way) {
          way.t = Math.min(1, way.t + dt / STEP_SECONDS);
          this.s = way.from + (way.to - way.from) * ease(way.t);
          if (way.t >= 1) this.way = null;
        }
      } else if (this.target !== null) {
        this.s += (this.target - this.s) * (still ? 1 : 1 - Math.exp(-2.6 * dt));
        if (Math.abs(this.target - this.s) < 0.004) this.target = null;
      } else {
        this.idleHold = Math.max(0, this.idleHold - dt);
        // time to see the first picture before the fall gathers speed
        let idle = this.opts.autoFall * fallFactor(ph, this.opts) * (this.fallen < 0.1 ? 0.5 : 1);
        if (still || this.idleHold > 0 || (this.down && this.down.far >= 9)) idle = 0;
        // momentum: a finger on the picture holds it
        if (this.opts.momentum && this.down) idle = 0;
        // (with Hold to go on, a resting or steering hand drives on; a stroke up or down does not)
        if (this.opts.momentum && this.opts.hold && !still && this.down && !this.down.link && Math.abs(this.down.lastY - this.down.y) < 24) {
          this.down.held += dt;
          idle = this.holding(this.down);
          if (idle > 0) this.acted = true;
        }
        // holding still pulls you under
        if (!this.opts.momentum && this.down && this.down.far < 9) {
          this.down.held += dt;
          const t = clamp((this.down.held - 0.4) / 0.7, 0, 1);
          idle += 0.24 * t * t * (3 - 2 * t);
        }
        this.s += idle * dt + (still ? 0 : this.vel * dt);
      }
      if (!(this.opts.momentum && this.opts.snap)) this.vel *= Math.exp(-(this.opts.momentum ? (still ? 5 : 2.1) : 3.2) * dt);
      this.s = this.bound(this.s);
      this.fallen += this.s - before;
      ph = wrap(this.s, 1);
      // leaving the rest point it runs out quickly, not at once: what it drives eases back
      this.hang = atRest(ph, { restAt, rest: this.opts.rest }) ? this.hang + dt : Math.max(0, Math.min(this.hang, 5) - dt * 10);
      // (opening a far project jumps close to it first: that jump is not speed)
      const speed = this.sitting ? this.sitting.v : dt > 0 ? (this.s - before) / dt : 0;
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
      fingerX: this.markX,
      fingerY: this.markY,
      pointerSpeed: this.pointerSpeed < 1e-3 ? 0 : this.pointerSpeed,
      press: this.press < 1e-3 ? 0 : this.press,
      rest: this.down ? 0 : this.hang,
      open: Math.max(0, this.opened),
      openItem: this.item,
      picture: this.count,
      hover: this.hovered(),
      drag: Math.abs(this.turned) < 1e-3 ? 0 : this.turned,
    };
    let changed = false;
    for (const [k, v] of Object.entries(next) as [keyof typeof next, number][]) {
      if (Math.abs(out[k] - v) > 5e-4) changed = true;
      out[k] = v;
    }
    out.present = 1;
    return changed;
  }

  /** With visit: is this thing of a section the page is not on? */
  private elsewhere(item: number): boolean {
    return !!this.opts.visit && !this.sitting && item !== wrap(this.sectionNow(), this.opts.sections);
  }

  /** A mouse that has moved and then rests on a thing goes to it (once: the picture may move another under it). */
  private visitHovered(dt: number): void {
    if (!this.opts.visit || !this.pointed || this.down || this.way) return;
    this.rested += dt;
    if (this.rested < 0.25) return;
    this.pointed = false;
    const item = this.hovered();
    if (item >= 0 && this.elsewhere(item)) this.jump(item);
  }

  /** The thing under a hovering pointer, or -1 (no mouse, over a button, or a page lies over the picture). */
  private hovered(): number {
    const o = this.over;
    return o && !o.control && !this.stopped ? (this.hit?.(o.x, o.y) ?? -1) : -1;
  }

  dispose(): void {
    for (const off of this.off.splice(0)) off();
  }
}
