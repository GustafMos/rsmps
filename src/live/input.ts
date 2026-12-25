/**
 * What the visitor does, turned into the `page.input` numbers: wheel, swipe or drag, keys, tap and hold, with a fall by itself
 * that hangs at the rest point. `position` counts sections and the page itself does not scroll; with Loop round it counts for
 * ever (both ways) and the graph wraps it, else it stays between the first and the last section. Step by step with Sideways
 * counts has a second number, `side`, that sideways strokes count.
 */
import { WATCH_SPOT } from '../engine/lib/popup-book/spots';
import { atRest, fallFactor, wrap } from '../engine/lib/fall/pace';
import type { PageInput } from './host';
import { MARKS, MARK_DOWN, MARK_DRAG, MARK_HOVER } from '../engine/lib/fall/trail';
import { driveMode } from './modes/drive';
import { leafMode } from './modes/leaf';
import { lookMode } from './modes/look';
import type { Mode, ModeHost, ModeMaker, ModePress } from './modes/mode';
import { roamMode } from './modes/roam';
import { steerMode } from './modes/steer';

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
  /** Step by step: sideways strokes, sideways wheel, Left and Right count `side` instead of turning the page. */
  sideways?: boolean;
  /** Step by step: a finger that rests on a thing of the picture grabs it (a mouse at once): the stroke is then the picture's. */
  holdGrabs?: boolean;
  /** A way of moving from modes/ ('drive'); unset for the fall and step by step. */
  moves?: string;
  /** Relative length of each section; a missing one is 1. */
  lengths?: { len: number; tail: number }[];
  /** Progress at which a project that opens is parked; unset or below 0 = restAt. */
  parkAt?: number;
  /** Phone tilt steers the pointer (default true; never with Drive). */
  tilt?: boolean;
  /** Snap to section: seconds at rest after which it goes one section on by itself (0 = never). */
  advance?: number;
  /** Snap to section: how fast a throw slows, the fastest it goes, how stiffly it lands (2.7, 14, 6). */
  throwDrag?: number;
  throwMost?: number;
  throwStiff?: number;
  /** Snap to section: speed one pixel of wheel gives (0.034). */
  wheelPush?: number;
  /** Snap to section: window heights a finger drags for one section (0.28), and which strokes count. */
  dragSpan?: number;
  dragAxis?: 'both' | 'up' | 'locked';
  /** Snap to section: `dragSpan` counts window heights, or window widths (never more than 1120 px of width). */
  dragBy?: 'height' | 'width';
  /** A tap on the sharp picture opens its project; elsewhere it goes on to the next sharp one. */
  tapOpens?: boolean;
  /** A tap on a thing of another section turns to it instead of opening it. */
  tapFront?: boolean;
  /** Two fingers (and Ctrl+wheel): move along (default), feed `zoom` (also + and -), or nothing. */
  pinch?: 'move' | 'zoom' | 'off';
  /** A sideways drag turns the pointer from where it stands (grab the picture and pull), on a stiffer spring. */
  headTurn?: boolean;
  /** Up arrow goes on and Down goes back. */
  upForward?: boolean;
  /** Pointer X / Y follow a finger exactly also while it swipes, and stay after it lifts. */
  lookSwipe?: boolean;
  /** Roam: things that open one after another until the first touch, and the seconds each stays. */
  tour?: number[];
  tourEvery?: number;
}

/** Drag by width: a wider window counts as this wide, so a stroke stays within reach of a hand. */
const WIDE = 1120;

const MODES: Record<string, ModeMaker> = { leaf: leafMode, drive: driveMode, look: lookMode, steer: steerMode, roam: roamMode };

/** Seconds a step takes to reach the next rest point. */
export const STEP_SECONDS = 0.9;
/** Sideways counts: a stroke belongs to the page or the counter once it has gone this far, in pixels. */
const SLOP = 10;
/** Sideways counts: a section of the page is a window height over this of finger travel (the counter: one window width). */
const PAGE_GAIN = 1.25;
/** Sideways counts: stiffness of the critically damped springs that settle the page (about 0.5 s) and the counter (0.35 s). */
const PAGE_SPRING = 12;
const SIDE_SPRING = 17;
/** Hold to grab: a finger resting this long on a thing has it, in seconds. */
const GRAB_AFTER = 0.18;

/** One step of a critically damped spring: the distance still to go (`x`, from the goal) and the speed. Exact for any `dt`. */
function spring(x: number, v: number, w: number, dt: number): [number, number] {
  const a = (v + w * x) * dt;
  const k = Math.exp(-w * dt);
  return [(x + a) * k, (v - w * a) * k];
}

/** A lift's speed for that spring, never so fast towards the goal (`d` away) that it would shoot past. */
const aimed = (v: number, d: number, w: number): number => (v * d > 0 ? Math.sign(d) * Math.min(Math.abs(v), w * Math.abs(d)) : d === 0 ? 0 : v);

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
  /** Head turn: where the pointer stood when it went down. */
  turnFrom?: number;
  scrolls?: boolean;
  /** Momentum: the finger has moved far enough to have stopped the coast and to hold the page. */
  caught?: boolean;
  /** Momentum: speed of the drag, sections per second, and when it last moved. */
  v: number;
  moved: number;
  /** Hold to grab: the thing it went down on, and that it has it (the page does not move). */
  thing?: number;
  grabbed?: boolean;
  /** It has moved since it was grabbed. */
  pulled?: boolean;
  /** Sideways counts: the pixels of the stroke that only decided its way, and the whole number it counts on from. */
  slop?: number;
  tally?: number;
}

export class Visitor {
  private s: number;
  private vel = 0;
  /** Flying to a position after a tap on a thing that leads there. */
  private fly: number | null = null;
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
  /** (with `v` it is a spring, which keeps the speed of the hand) */
  private way: { from: number; to: number; t: number; v?: number } | null = null;
  /** Sideways counts: the counter, and the spring taking it to a whole number. */
  private side = 0;
  private sideWay: { to: number; v: number } | null = null;
  private wheelAcross = false;
  private wheelSum = 0;
  private wheelLast = 0;
  private wheelSize = 0;
  private wheelLock = 0;
  private frozen = false;
  private stopped = false;
  /** A project is open beside the picture: nothing falls, the camera still tilts. */
  private sitting: { goal: number; v: number; section: number } | null = null;
  private opened = 0;
  private covered = false;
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
  /** What the thing under this point does besides being clicked (Spot go, stay, only). Set by the page's runtime. */
  act?: (x: number, y: number) => { go?: number; stay?: boolean; miss?: boolean; hold?: boolean };
  /** A tap or click on such a thing. Set by the page's words layer. */
  onPick?: (item: number) => void;
  /** Tap opens: the sharp picture was tapped; the page opens the project its caption names. */
  onOpen?: () => void;
  /** A tap on the picture of the project that is already open. True: it was taken (its video plays). */
  onPlay?: (item: number) => boolean;
  private opening = false;
  /** Where a mouse or pen hovers (a finger does not). */
  private over: { x: number; y: number; control: boolean } | null = null;
  private tapped: number | null = null;
  /** The moving picture being watched (a section), or -1, and how far the view has gone to it. */
  private watching = -1;
  private watchedItem = 0;
  private watched = 0;
  /** A tap on a moving picture that can be watched where it is. Set by the page's words layer. */
  onWatch?: (item: number) => void;
  /** The visitor has done something that moves the page (scrolled, swiped, tapped, pressed a key). */
  acted = false;
  /** A tap or a turn of the wheel on the parked picture closes the project (Drive). Set by the page's words layer. */
  onClose?: () => void;
  /** Where the things of the picture stand, in window pixels. Set by the page's runtime. */
  things?: () => { item: number; x: number; y: number }[];
  /** The thing picked with the keys, or -1. */
  private picked = -1;
  /** Which view a disc menu shows (0 main, 1 scenes, 2 one scene, 3 credits, 4 playing). Set by the page's words layer. */
  menuView = 0;
  /** 1 while the index or another page (not a project) lies over the picture. */
  away = 0;
  private closing = false;
  private mode?: Mode;
  /** The position at the end of the last step: what speed is measured from. */
  private prevS: number;
  private time = 0;
  private taps = 0;
  private tapX = 0;
  private tapY = 0;
  private tapItem = -1;
  private zoom = 0;
  private zoomWant = 0;
  private zoomVel = 0;
  /** Seconds at rest, for Turn by itself. */
  private wait = 0;
  private off: (() => void)[] = [];

  constructor(
    private opts: InputOptions,
    private view: Window = window,
  ) {
    this.s = opts.still || opts.step || opts.snap ? opts.restAt : opts.autoFall > 0 && opts.moves !== 'drive' ? START_POSITION : 0;
    this.prevS = this.s;
    const make = opts.moves ? MODES[opts.moves] : undefined;
    if (make) this.mode = make(this.modeHost());
    if (this.mode?.start !== undefined) this.s = this.prevS = this.mode.start;
    const on = (type: string, fn: (e: any) => void, passive = true) => {
      view.addEventListener(type, fn as EventListener, { passive });
      this.off.push(() => view.removeEventListener(type, fn as EventListener));
    };
    on(
      'wheel',
      (e: WheelEvent) => {
        // paused: the wheel is left to whatever is on top
        // (with a project open the wheel scrolls its panel)
        if (this.stopped) return;
        const unit = e.deltaMode === 2 ? view.innerHeight : e.deltaMode === 1 ? 30 : 1;
        if (this.sitting) {
          if (this.mode?.closes && !this.inPanel(e.target) && Math.abs(e.deltaY * unit) > 30) this.close();
          return;
        }
        e.preventDefault();
        this.wait = 0;
        // (a touchpad's pinch comes as a wheel with Ctrl)
        if (e.ctrlKey && this.mode?.pinch) return this.mode.pinch(Math.exp(-e.deltaY * unit * 0.0011));
        if (e.ctrlKey && this.opts.pinch === 'off') return;
        if (e.ctrlKey && this.opts.pinch === 'zoom') return this.zoomBy(-e.deltaY * unit * 0.012);
        this.zoomWant = 0;
        if (this.mode) {
          if (!e.ctrlKey) this.mode.wheel?.((e.deltaX || 0) * unit, (e.deltaY || 0) * unit, e);
          return;
        }
        if (this.opts.step) return this.wheelStep(e);
        if (this.opts.momentum) {
          // snapping, a sideways wheel counts too
          const turned = this.opts.snap && Math.abs(e.deltaX || 0) > Math.abs(e.deltaY || 0) ? e.deltaX : e.deltaY;
          const raw = clamp(turned * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? view.innerHeight : 1), -160, 160);
          if (this.opts.snap) return this.push(raw * (e.ctrlKey ? -0.05 : (this.opts.wheelPush ?? 0.034)));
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
        const ours = arrows && typeof HTMLElement !== 'undefined' && e.target instanceof HTMLElement && !!e.target.closest(this.opts.step || this.opts.moves === 'leaf' ? 'a, button' : '.pl-arrow');
        if (CONTROLS(e.target) && !ours) return;
        this.wait = 0;
        if (this.opts.pinch === 'zoom' && !e.ctrlKey && !e.metaKey && (e.key === '+' || e.key === '=' || e.key === '-')) {
          this.zoomBy(e.key === '-' ? -0.25 : 0.25);
          e.preventDefault();
          return;
        }
        if (this.mode) {
          if (e.ctrlKey || e.metaKey || e.altKey) return;
          if (e.key === 'Home') this.jump(0);
          else if (e.key === 'End') this.jump(this.opts.sections - 1);
          else if (!this.mode.key?.(e.key, true)) return;
          // (the words must not answer the same Enter)
          if (e.key === 'Enter') e.stopImmediatePropagation();
          e.preventDefault();
          return;
        }
        if (this.counts && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          if (!(e.repeat && this.sideWay)) this.tally(e.key === 'ArrowRight' ? 1 : -1);
          e.preventDefault();
          return;
        }
        const up = this.opts.upForward ? 1 : -1;
        const dir = { ArrowDown: -up, ArrowRight: 1, PageDown: 1, ArrowUp: up, ArrowLeft: -1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
        if (e.key === 'Home') this.jump(0);
        else if (e.key === 'End') this.jump(this.opts.sections - 1);
        else if (this.opts.momentum && this.opts.snap && !this.opts.step && dir !== undefined) this.land(this.nearest(this.goal ?? this.s) + dir);
        else if (this.opts.momentum && !this.opts.step && dir !== undefined) this.push(dir * 0.85);
        // a key held down does not pile up steps
        else if (dir !== undefined) {
          if (!(this.opts.step && e.repeat && this.way)) this.turn(dir);
        }
        else return;
        this.zoomWant = 0;
        e.preventDefault();
      },
      false,
    );
    on('keyup', (e: KeyboardEvent) => {
      this.mode?.key?.(e.key, false);
    });
    on('contextmenu', (e: Event) => {
      // (a long press of a finger that holds or strokes the picture brings no menu)
      const held = !!this.down?.touch && (this.counts || this.grabs);
      if ((this.mode?.noMenu || held) && !this.stopped && !CONTROLS(e.target) && !this.inPanel(e.target)) e.preventDefault();
    }, false);
    on('pointerdown', (e: PointerEvent) => {
      if (e.pointerType === 'touch') this.over = null;
      this.tapped = null;
      if (this.stopped) return;
      this.fly = null;
      this.picked = -1;
      this.wait = 0;
      // where only one finger counts, the others are not there
      if (this.second === null && this.other(e) && this.single()) return;
      const touch = e.pointerType === 'touch';
      this.point(e.clientX, e.clientY, touch);
      this.record(MARK_DOWN);
      this.lastX = this.tx;
      this.lastY = this.ty;
      const link = touch && LINKS(e.target);
      if ((CONTROLS(e.target) && !link) || e.button > 0 || this.inPanel(e.target)) return;
      if (this.down && this.pinches() && !this.sitting && e.pointerId !== this.down.id) {
        this.second = { id: e.pointerId, x: e.clientX, y: e.clientY };
        this.pinch = Math.hypot(e.clientX - this.down.lastX, e.clientY - this.down.lastY);
        this.down.far = 99;
        if (this.opts.pinch !== 'zoom' && !this.mode?.pinch) this.grab(this.down);
        return;
      }
      this.onWords = !!(e.target as Element | null)?.closest?.('p, h1, h2, h3, li, a, button');
      this.down = { x: e.clientX, y: e.clientY, at: e.timeStamp, far: 0, held: 0, lastY: e.clientY, lastX: e.clientX, from: this.s, section: this.sectionNow(), id: e.pointerId, v: 0, moved: e.timeStamp, touch, link, cx: e.clientX, cy: e.clientY, age: 0, turnFrom: this.tx };
      if (this.grabs && !this.sitting && !link) {
        // (only what lets itself be held: a picture that opens a project moves with the page)
        const thing = this.hit?.(e.clientX, e.clientY) ?? -1;
        if (thing >= 0 && (!this.act || this.act(e.clientX, e.clientY).hold)) Object.assign(this.down, { thing, grabbed: !touch });
      }
      // (momentum: a coast goes on until the finger moves)
      if (!this.sitting) this.mode?.down?.(this.down);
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
      if (this.second === null && this.other(e) && this.single()) return;
      this.point(e.clientX, e.clientY, e.pointerType === 'touch');
      this.record(p ? MARK_DRAG : MARK_HOVER);
      // (it rested long enough before it moved, though no frame has seen it yet)
      if (p?.thing !== undefined && p.far < SLOP && e.timeStamp - p.at >= GRAB_AFTER * 1000) p.grabbed = true;
      // (a slow page counted the rest longer than it was: by the finger's own clock it moved at once)
      else if (p?.grabbed && p.touch && !p.pulled && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP && e.timeStamp - p.at < GRAB_AFTER * 1000) p.grabbed = false;
      if (p?.grabbed && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP) p.pulled = true;
      if (!p) {
        if (e.pointerType === 'mouse' && !this.sitting && !CONTROLS(e.target)) this.mode?.hover?.(e.clientX, e.clientY);
        return;
      }
      if (!p.touch && !this.other(e)) Object.assign(p, { cx: e.clientX, cy: e.clientY });
      if (p.touch && e.pointerId === p.id) {
        p.cx = e.clientX;
        p.cy = e.clientY;
        const dx = Math.abs(e.clientX - p.x);
        const dy = Math.abs(e.clientY - p.y);
        if (!p.grabbed && Math.max(dx, dy) > 8 && dy > dx * 1.2) p.scrolls = true;
      }
      const two = this.second;
      if (two && (e.pointerId === two.id || e.pointerId === p.id)) {
        if (e.pointerId === two.id) Object.assign(two, { x: e.clientX, y: e.clientY });
        else Object.assign(p, { lastX: e.clientX, lastY: e.clientY });
        return this.spread(Math.hypot(two.x - p.lastX, two.y - p.lastY));
      }
      p.far = Math.max(p.far, Math.hypot(e.clientX - p.x, e.clientY - p.y));
      // (also with a project open)
      if (this.opts.headTurn && p.far > 4) this.tx = clamp((p.turnFrom ?? 0) - ((e.clientX - p.x) / view.innerWidth) * (p.touch ? 2.4 : 1.6) / 0.9, -1.78, 1.78);
      if (this.sitting || p.grabbed) return;
      if (this.counts) return this.pull(p, e.clientX, e.clientY, e.timeStamp);
      if (this.opts.turns && this.turnStroke(p, e.clientX, e.clientY, e.timeStamp)) return;
      if (this.mode) return this.mode.move?.(p);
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
      if (this.other(e) && this.single()) return;
      const p = this.down;
      this.down = null;
      if (!p) return;
      this.wait = 0;
      if (p.touch && !this.opts.lookSwipe) this.tx = this.ty = 0;
      const ms = e.timeStamp - p.at;
      const quick = this.mode?.tap ?? { ms: 450, far: this.opts.momentum ? 12 : 9 };
      const tapped = p.far < quick.far && ms < quick.ms;
      // the mode hears of the end of every press, and whether it was a tap on nothing
      const done = (nothing: boolean) => {
        if (nothing) this.countTap(e.clientX, e.clientY);
        if (!this.sitting) this.mode?.up?.(p, nothing);
      };
      if ((tapped || p.far < 9) && p.link) return done(false);
      if (this.mode?.free && !this.sitting) {
        const at = tapped ? (this.hit?.(e.clientX, e.clientY) ?? -1) : -1;
        if (tapped) this.tapItem = at;
        if (tapped && at < 0) this.countTap(e.clientX, e.clientY);
        const open = this.mode.up?.(p, tapped, at);
        if (typeof open === 'number') this.tapped = open;
        return;
      }
      // (a thing that was grabbed and pulled: the stroke was the picture's)
      if (p.grabbed && p.far >= 9) return done(false);
      // a tap on a thing in the picture opens it, and does not move the page: however long, unless holding drives
      const still = p.far < 9 && (this.mode ? tapped : !this.holding(p));
      const hit = still ? (this.hit?.(e.clientX, e.clientY) ?? -1) : -1;
      if (hit >= 0 || tapped) this.tapItem = hit;
      const act = still ? this.act?.(e.clientX, e.clientY) : undefined;
      if (act?.go !== undefined && !this.sitting) {
        done(false);
        this.acted = true;
        this.frozen = false;
        this.target = null;
        if (this.opts.still) this.s = this.prevS = this.bound(this.s + act.go);
        else this.fly = this.s + act.go;
        return;
      }
      // a thing that answers for itself: the tap counts and the page stays
      if (act?.stay) return done(true);
      if (act?.miss && this.sitting && tapped) return;
      if (tapped && hit >= WATCH_SPOT && hit < WATCH_SPOT + this.opts.sections && !this.sitting && !p.turning) {
        done(false);
        this.onWatch?.(hit - WATCH_SPOT);
        return;
      }
      // a thing numbered past the sections (a letter, say) is nobody's page: never turned to or opened, and a tap there counts
      const item = hit < this.opts.sections ? hit : -1;
      if (item >= 0 && this.onPick && this.elsewhere(item)) {
        done(true);
        this.jump(item);
        return;
      }
      if (item >= 0 && this.onPick && !(this.sitting && item === this.item)) {
        done(false);
        this.tapped = item;
        // (a long touch brings no click)
        if (p.touch && ms >= 450) this.view.setTimeout?.(() => this.pick(), 350);
        if (this.opts.step && !this.sitting) this.settle(this.counts ? this.heading() : this.sectionNow());
        return;
      }
      if (p.turning) {
        done(false);
        if (e.timeStamp - (p.turnAt ?? 0) > 90) this.turnVel = 0;
        if (this.opts.step) this.settle(this.sectionNow());
        return;
      }
      if (this.sitting) {
        if (tapped && hit >= 0 && item === this.item && this.onPlay?.(item)) return done(false);
        if (this.mode?.closes && p.far > 40) return this.close();
        // a tap on the picture shows the next one
        if (tapped) {
          done(true);
          this.count++;
          this.clock = -TAPPED_HOLD;
        }
        return;
      }
      done(tapped);
      if (this.mode) return;
      if (this.opts.step) this.letGo(p, e.timeStamp);
      else if (this.opts.momentum && this.opts.snap) {
        // (a press that never moved leaves the coast alone)
        if (p.caught) this.throwTo(e.timeStamp - p.moved < 90 ? p.v : 0);
      } else if (this.holding(p) > 0) this.vel = this.holding(p);
      else if (tapped) this.tap();
      else if (this.opts.momentum && e.timeStamp - p.moved < 90) this.vel = clamp(p.v, -2.6, 2.6);
    });
    // (on the click, not on the lift: the page that opens must not be what a finger's click lands on)
    on('click', () => this.pick());
    on('pointerout', (e: PointerEvent) => {
      if (!e.relatedTarget) {
        this.over = null;
        // (a lifted finger "leaves" too: only a mouse counts)
        if (e.pointerType === 'mouse') this.mode?.leave?.();
        if (this.mode?.ownsFinger && e.pointerType === 'mouse') this.tx = this.ty = 0;
      }
    });
    const drop = () => {
      const p = this.down;
      this.down = null;
      this.second = null;
      if (p?.touch && !this.opts.lookSwipe) this.tx = this.ty = 0;
      if (p && !this.sitting) this.mode?.up?.(p, false);
      if (this.mode) return;
      if (p && this.opts.step && !this.sitting) {
        if (p.grabbed) return;
        if (!this.counts) this.settle(this.sectionNow());
        else if (p.axis === 'x') this.toSide(p.tally ?? 0);
        else if (p.axis) this.settle(p.section);
      } else if (p?.caught && this.opts.snap && this.opts.momentum && !this.sitting) this.throwTo(0);
    };
    on('pointercancel', drop);
    on('blur', () => {
      drop();
      this.mode?.reset?.();
    });
    on('deviceorientation', (e: DeviceOrientationEvent) => {
      if (this.stopped || this.opts.tilt === false || this.mode?.noMenu || e.gamma == null || e.beta == null) return;
      if (this.mode?.tilt) {
        if (!this.down && !this.sitting) this.mode.tilt(e.gamma);
        return;
      }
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

  private get counts(): boolean {
    return !!(this.opts.step && this.opts.sideways);
  }

  private get grabs(): boolean {
    return !!(this.opts.step && this.opts.holdGrabs);
  }

  private modeHost(): ModeHost {
    const self = this;
    return {
      opts: this.opts,
      view: this.view,
      get position() {
        return self.s;
      },
      set position(v: number) {
        self.s = self.bound(v);
      },
      jump: (v) => {
        self.s = self.prevS = self.bound(v);
      },
      acted: () => {
        self.acted = true;
        self.frozen = false;
      },
      get pressed(): ModePress | null {
        return self.down;
      },
      get sitting() {
        return !!self.sitting;
      },
      things: () => self.things?.() ?? [],
      hit: (x, y) => self.hit?.(x, y) ?? -1,
      get picked() {
        return self.picked;
      },
      select: (item) => {
        self.picked = item;
      },
      open: (item) => {
        if (!self.onPick || self.sitting) return false;
        self.onPick(item);
        return true;
      },
    };
  }

  /** Another finger than the one that is down. */
  private other(e: PointerEvent): boolean {
    return !!this.down && e.pointerId !== this.down.id;
  }

  private pinches(): boolean {
    const how = this.opts.pinch ?? 'move';
    if (this.mode?.pinch) return how !== 'off';
    return how === 'zoom' || (how === 'move' && !this.mode && !!this.opts.momentum && !this.opts.step);
  }

  /** A second finger changes nothing: neither the press nor the page. */
  private single(): boolean {
    return !this.pinches() && (!!this.mode || this.opts.pinch === 'off' || this.counts || this.grabs);
  }

  private pick(): void {
    if (this.opening) {
      this.opening = false;
      this.onOpen?.();
    }
    const item = this.tapped;
    this.tapped = null;
    if (item !== null) this.onPick?.(item);
  }

  private countTap(x: number, y: number): void {
    this.taps++;
    this.tapX = clamp((x / this.view.innerWidth) * 2 - 1, -1, 1);
    this.tapY = clamp(1 - (y / this.view.innerHeight) * 2, -1, 1);
  }

  private close(): void {
    if (this.closing) return;
    this.closing = true;
    this.onClose?.();
  }

  private zoomBy(d: number): void {
    this.zoomWant = clamp(this.zoomWant + d, 0, 1);
    this.acted = true;
  }

  /** Momentum: the finger takes hold of a coasting page. */
  private grab(p: Press): void {
    if (!this.opts.momentum || this.opts.step) return;
    p.caught = true;
    this.vel = 0;
    this.target = null;
    this.goal = this.s;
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
    const own = this.mode?.bounds;
    if (own) return clamp(s, own.lo, own.hi);
    return this.opts.loop || this.mode?.free ? s : clamp(s, 0, this.opts.sections - 0.001);
  }

  private push(v: number): void {
    this.fly = null;
    this.acted = true;
    const most = this.opts.momentum ? (this.opts.snap ? (this.opts.throwMost ?? 14) : 2.6) : 1.6;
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
    const { restAt, throwMost: most = 14 } = this.opts;
    const speed = clamp(v, -most, most);
    let n = this.nearest(this.s + speed / (this.opts.throwDrag ?? 2.7));
    if (n === this.nearest(this.s) && Math.abs(speed) > 0.9) n = speed > 0 ? Math.ceil(this.s - restAt) : Math.floor(this.s - restAt);
    this.vel = speed;
    this.land(n);
  }

  /** Snap to section, one frame: coast, pick the rest point, and settle on it with a spring. */
  private coast(dt: number): void {
    this.idle += dt;
    if (this.down?.caught) return;
    const { throwDrag: drag = 2.7, throwMost: most = 14, throwStiff: stiff = 6 } = this.opts;
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      if (this.goal === null) {
        this.vel *= Math.exp(-drag * h);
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
        if (Math.abs(d) > 1) this.vel += (clamp(d * drag, -most, most) - this.vel) * (1 - Math.exp(-14 * h));
        else this.vel += (d * stiff * stiff - this.vel * stiff * 1.7) * h;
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

  /** The section the page is on its way to, else the one it is at. */
  private heading(): number {
    return this.way ? Math.round(this.way.to - this.opts.restAt) : this.sectionNow();
  }

  /** Step by step: glide to the rest point of a section. With Sideways counts a spring that takes on the speed `v`. */
  private settle(section: number, v = this.way?.v ?? 0): void {
    const { restAt, sections, loop, still } = this.opts;
    const to = (loop ? section : clamp(section, 0, sections - 1)) + restAt;
    this.target = null;
    this.vel = 0;
    this.frozen = false;
    if (still) {
      this.s = this.prevS = to;
      this.way = null;
    } else if (this.counts) {
      const speed = aimed(v, to - this.s, PAGE_SPRING);
      this.way = Math.abs(to - this.s) < 1e-4 && Math.abs(speed) < 0.02 ? null : { from: this.s, to, t: 0, v: speed };
    } else this.way = Math.abs(to - this.s) < 1e-4 ? null : { from: this.s, to, t: 0 };
  }

  /** The position of a section's rest point, by the shortest way round from `from`. */
  private around(section: number, from: number, at: number): number {
    const n = this.opts.sections;
    if (!this.opts.loop) return section + at;
    const now = Math.round(from - at);
    // (whole halves: with an odd number of sections n / 2 would leave the answer half way between two)
    return now + wrap(section - now + Math.floor(n / 2), n) - Math.floor(n / 2) + at;
  }

  /** Where a project stands inside its section. A longer section (Section lengths) leads in first. */
  private parkAt(section: number): number {
    const set = this.opts.parkAt;
    const at = set !== undefined && set >= 0 ? set : this.opts.restAt;
    const long = this.opts.lengths?.[wrap(section, Math.max(1, this.opts.sections))];
    return long ? (Math.max(0, long.len - 1 - long.tail) + at * Math.min(1, long.len)) / long.len : at;
  }

  private jump(section: number): void {
    this.wait = 0;
    this.zoomWant = 0;
    if (this.mode) return this.mode.go?.(this.around(section, this.s, this.parkAt(section)));
    const { restAt } = this.opts;
    if (this.opts.snap && this.opts.momentum && !this.opts.step) return this.land(this.around(section, this.goal ?? this.s, restAt) - restAt);
    if (!this.opts.step) return this.glide(this.around(section, this.target ?? this.s, restAt));
    this.acted = true;
    this.settle(this.around(section, this.s, restAt) - restAt);
  }

  /** One section on (1) or back (-1): a key or one of the page's arrow buttons. */
  turn(dir: number): void {
    if (this.stopped || this.sitting) return;
    this.wait = 0;
    this.zoomWant = 0;
    if (this.mode?.turn) return this.mode.turn(dir);
    if (this.mode) {
      const here = Math.floor(this.s);
      const at = here + this.parkAt(here);
      const to = dir > 0 ? (this.s < at - 1e-6 ? here : here + 1) : this.s > at + 1e-6 ? here : here - 1;
      return this.mode.go?.(to + this.parkAt(to));
    }
    if (this.opts.snap && this.opts.momentum && !this.opts.step) return this.land(this.nearest(this.goal ?? this.s) + Math.sign(dir));
    if (!this.opts.step) return this.stepTo(dir);
    this.acted = true;
    this.settle(this.heading() + Math.sign(dir));
  }

  /** Sideways counts: go to this whole number. */
  private toSide(to: number, v = this.sideWay?.v ?? 0): void {
    this.acted = true;
    this.frozen = false;
    if (this.opts.still) {
      this.side = to;
      this.sideWay = null;
    } else this.sideWay = { to, v: aimed(v, to - this.side, SIDE_SPRING) };
  }

  /** One on (1) or back (-1) from where the counter is heading. */
  private tally(dir: number): void {
    this.toSide((this.sideWay?.to ?? Math.round(this.side)) + dir);
  }

  private stepSideCount(dt: number): void {
    const way = this.sideWay;
    if (!way) return;
    const [x, v] = spring(this.side - way.to, way.v, SIDE_SPRING, dt);
    way.v = v;
    this.side = way.to + x;
    if (Math.abs(x) < 0.001 && Math.abs(v) < 0.02) {
      this.side = way.to;
      this.sideWay = null;
    }
  }

  private wheelStep(e: WheelEvent): void {
    // (with Sideways counts only a clearly sideways notch counts, and the page hears nothing of a little deltaX)
    const across = Math.abs(e.deltaX) > Math.abs(e.deltaY) * (this.counts ? 1.2 : 1);
    const raw = across ? e.deltaX : e.deltaY;
    const d = raw * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? this.view.innerHeight : 1);
    const gap = e.timeStamp - this.wheelLast;
    // a touchpad keeps sending a fading tail after a flick: that is still the same flick
    const tail = gap < 120 && Math.abs(d) < this.wheelSize;
    this.wheelLast = e.timeStamp;
    this.wheelSize = Math.abs(d);
    if (e.timeStamp < this.wheelLock || (tail && this.wheelSum === 0)) return;
    if (gap > 250 || (this.counts && across !== this.wheelAcross)) this.wheelSum = 0;
    this.wheelAcross = across;
    this.wheelSum += d;
    if (Math.abs(this.wheelSum) < 30) return;
    if (this.counts && across) this.tally(Math.sign(this.wheelSum));
    else this.turn(this.wheelSum);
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

  /**
   * Sideways counts: the first 10 px decide whether the stroke is the page's (up and down) or the counter's (sideways), and
   * it stays that. The finger takes it from where it is, by one at most from where it was heading.
   */
  private pull(p: Press, x: number, y: number, at: number): void {
    if (!p.axis) {
      if (p.far < SLOP) return;
      p.axis = Math.abs(x - p.x) > Math.abs(y - p.y) ? 'x' : 'y';
      const first = p.axis === 'x' ? p.x - x : p.y - y;
      p.slop = Math.sign(first) * Math.min(SLOP, Math.abs(first));
      p.from = p.axis === 'x' ? this.side : this.s;
      if (p.axis === 'x') p.tally = this.sideWay?.to ?? Math.round(this.side);
      else p.section = this.heading();
      p.v = 0;
    }
    const sideways = p.axis === 'x';
    const size = sideways ? this.view.innerWidth : this.view.innerHeight / PAGE_GAIN;
    const d = ((sideways ? p.x - x : p.y - y) - p.slop!) / size;
    // one at most, and no jump if it is further than that behind already
    const goal = sideways ? p.tally! : p.section + this.opts.restAt;
    const to = clamp(p.from + d, Math.min(p.from, goal - 1), Math.max(p.from, goal + 1));
    const before = sideways ? this.side : this.s;
    if (sideways) {
      this.sideWay = null;
      this.side = to;
    } else {
      this.way = null;
      this.s = this.bound(to);
    }
    this.acted = true;
    this.frozen = false;
    p.v = p.v * 0.4 + (((sideways ? this.side : this.s) - before) / (Math.max(8, at - p.moved) / 1000)) * 0.6;
    p.moved = at;
    p.lastX = x;
    p.lastY = y;
  }

  /** Sideways counts: a flick goes on; else past 0.4 of the way (the page: half) goes on, less settles back. */
  private release(p: Press, at: number): void {
    if (!p.axis) return;
    const sideways = p.axis === 'x';
    const moved = sideways ? p.x - p.lastX : p.y - p.lastY;
    const d = (moved - p.slop!) / (sideways ? this.view.innerWidth : this.view.innerHeight / PAGE_GAIN);
    const flick = at - p.at < 600 && Math.abs(moved) > 30;
    const step = flick ? Math.sign(moved) : Math.abs(d) > (sideways ? 0.4 : 0.5) ? Math.sign(d) : 0;
    // (a finger that stopped before it lifted has no speed)
    const v = at - p.moved < 90 ? p.v : 0;
    if (sideways) this.toSide(p.tally! + step, v);
    else this.settle(p.section + step, v);
  }

  /** A quick swipe goes one section on; a slow drag lets go to the nearest. A tap stays. */
  private letGo(p: Press, at: number): void {
    if (this.counts) return this.release(p, at);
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
    const { restAt, tapOpens } = this.opts;
    const base = Math.floor(this.s);
    const ph = this.s - base;
    if (tapOpens) {
      // (on the click that follows the lift, as with a thing in the picture)
      if (ph > 0.3 && ph < 0.76) this.opening = true;
      else this.glide(base + (ph >= 0.76 ? 1 : 0) + restAt);
    } else if (ph >= restAt + 0.2) this.glide(base + 1 + restAt);
    else if (ph < restAt - 0.2) this.glide(base + restAt);
  }

  /** Watch the moving picture of this section where it is (null stops). */
  watch(item: number | null): void {
    this.watching = item ?? -1;
    if (item !== null) {
      this.watchedItem = item;
      this.acted = true;
      this.frozen = false;
      this.mode?.go?.(item);
    }
  }

  get watches(): number {
    return this.watching;
  }

  private stepWatch(dt: number): void {
    // a page that is turned away, or a page opened over it, ends it
    if (this.watching >= 0 && (this.sitting || Math.abs(this.s - this.watching) > 0.6)) this.watching = -1;
    const want = this.watching >= 0 && Math.abs(this.s - this.watching) < 0.05 ? 1 : 0;
    this.watched += (want - this.watched) * Math.min(1, dt * (this.opts.still ? 40 : 4.2));
    if (this.watched < 0.002) this.watched = 0;
  }

  /** The open panel is not the picture: a touch there is for reading and scrolling. */
  private inPanel(t: EventTarget | null): boolean {
    return !!this.sitting && typeof HTMLElement !== 'undefined' && t instanceof HTMLElement && !!t.closest('.pl-page');
  }

  /** Momentum: the fall follows the finger up and down, and keeps its speed when let go. */
  private swipe(p: Press, x: number, y: number, at: number): void {
    if (!p.caught) {
      // under 8 px the coast goes on
      if (p.far <= 8) return;
      p.axis ??= Math.abs(x - p.x) > Math.abs(y - p.y) ? 'x' : 'y';
      this.grab(p);
      this.zoomWant = 0;
    }
    // with snapping a shorter stroke goes further, and sideways counts too
    const axis = this.opts.dragAxis ?? 'both';
    const up = p.lastY - y;
    const side = p.lastX - x;
    const span = this.opts.dragSpan || 0.28;
    const unit = this.opts.dragBy === 'width' ? Math.min(this.view.innerWidth, WIDE) : this.view.innerHeight;
    const ds = this.opts.snap ? (axis === 'up' ? up : axis === 'locked' ? (p.axis === 'x' ? side : up) : up + side) / (unit * span) : up / (this.view.innerHeight * 0.62);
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
    if (this.pinch > 0 && this.mode?.pinch) this.mode.pinch(now / this.pinch);
    else if (this.pinch > 0 && this.opts.pinch === 'zoom') this.zoomBy((now - this.pinch) / 260);
    else if (this.pinch > 0) {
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
      const { section } = this.sitting;
      this.sitting = null;
      this.menuView = 0;
      this.vel = this.idleHold = this.wait = 0;
      // (a page that falls by itself goes on with a small push as the project is left)
      if (this.opts.autoFall > 0 && !this.opts.step && !this.opts.momentum && !this.mode && !this.opts.still) this.vel = 0.16;
      this.down = null;
      this.mode?.closed?.();
      // step by step: left standing at the rest point of what was open (Park at can stand half way to the next one)
      if (this.opts.step) this.settle(Number.isNaN(section) ? this.sectionNow() : section);
      return;
    }
    const { sections, loop, restAt, still } = this.opts;
    const here = Math.floor(this.s + 0.22);
    const delta = loop ? wrap(item - here + Math.floor(sections / 2), sections) - Math.floor(sections / 2) : item - here;
    const goal = this.opts.stay ? this.s : this.bound(here + delta + this.parkAt(here + delta));
    // (a mode may drive there itself)
    const drives = !this.opts.stay && !!this.mode?.park;
    if (drives) this.mode!.park!(goal);
    const far = !this.opts.stay && !drives && Math.abs(delta) > 1;
    let v = far ? 1.2 * Math.sign(delta) : (this.sitting?.v ?? this.vel);
    if (still) {
      this.s = this.prevS = goal;
      this.opened = 1;
      v = 0;
    } else if (far) this.s = this.bound(goal - 0.35 * Math.sign(delta));
    this.sitting = { goal, v: drives ? 0 : v, section: this.opts.stay ? NaN : here + delta };
    this.closing = false;
    this.goal = goal;
    this.fly = null;
    if (this.opts.headTurn) this.tx = this.ty = 0;
    this.item = item;
    this.count = 0;
    this.clock = -0.4;
    this.vel = 0;
    this.way = null;
    // (a counter a finger held half way goes to a whole number)
    if (!this.sideWay && this.side % 1) this.toSide(Math.round(this.side), 0);
    this.target = null;
    this.down = null;
    this.second = null;
    this.frozen = false;
    this.acted = true;
  }

  /** A page that is no project lies over the picture and the picture is told: Open goes to 1, nothing moves to it. */
  cover(on: boolean, item?: number): void {
    this.covered = on;
    if (on && item !== undefined) [this.item, this.count] = [item, 0];
  }

  /** Show this picture of the open project and keep it a while (a click on a small picture). */
  picture(n: number): void {
    this.count = n;
    this.clock = -CHOSEN_HOLD;
  }

  /** The spring of a project opening and closing, and its pictures going round. */
  private stepSide(dt: number): void {
    const want = this.sitting || this.covered ? 1 : 0;
    if (this.opts.still) {
      this.opened = want;
      this.openVel = 0;
    } else {
      for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
        const h = Math.min(left, 1 / 60);
        this.openVel += ((want - this.opened) * 60 - this.openVel * 13) * h;
        this.opened += this.openVel * h;
        const sit = this.sitting;
        if (sit && this.mode?.park && !this.opts.stay) this.mode.parkStep?.(h);
        else if (sit) {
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
  /** Every place it was, so that a trail draws the whole way however few pictures were made meanwhile (lib/fall/trail.ts). */
  private path: number[] = [];
  private marks = 0;

  private record(kind: number): void {
    const at = (this.marks++ % MARKS) * 3;
    this.path[at] = this.markX;
    this.path[at + 1] = this.markY;
    this.path[at + 2] = kind;
  }

  /** `finger`: the picture is not turned to it here (step() does that for one that rests or strokes sideways). */
  private point(cx: number, cy: number, finger = false): void {
    const x = clamp((cx / this.view.innerWidth) * 2 - 1, -1, 1);
    const y = clamp(1 - (cy / this.view.innerHeight) * 2, -1, 1);
    this.moved += Math.hypot(x - this.markX, y - this.markY);
    this.markX = x;
    this.markY = y;
    if (finger && !this.opts.lookSwipe) return;
    // with head turn only a hovering mouse points; a drag turns (pointermove)
    if (this.opts.headTurn && (finger || this.down)) return;
    this.tx = x;
    this.ty = y;
  }

  /** Jump to a position (tests, links within the page). */
  goTo(position: number): void {
    this.s = this.prevS = this.bound(position);
    this.goal = this.s;
    this.way = null;
    this.sideWay = null;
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
    this.prevS = this.s;
    if (!on) return;
    this.mode?.reset?.();
    this.second = null;
    // a step under way is finished behind the open page: nothing is left standing between two sections
    if (this.way) this.s = this.prevS = this.way.to;
    this.way = null;
    if (this.sideWay) this.side = this.sideWay.to;
    else if (this.counts && this.down?.axis === 'x') this.side = this.down.tally!;
    if (this.counts && this.down?.axis === 'y') this.s = this.prevS = this.bound(this.down.section + this.opts.restAt);
    this.sideWay = null;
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
    this.time += dt;
    if (p && !this.stopped) p.age += dt;
    if (p?.thing !== undefined && !this.stopped && p.far < SLOP && p.age >= GRAB_AFTER - 1e-6) p.grabbed = true;
    if (p?.touch && !this.stopped && !this.opts.lookSwipe && !this.mode?.ownsFinger && !this.opts.headTurn) {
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
      this.stepWatch(dt);
      this.stepZoom(dt);
      this.stepSideCount(dt);
      if (this.sitting) {
        // the spring above holds the page on the project
      } else if (this.mode) {
        this.mode.step(dt);
      } else if (this.opts.momentum && this.opts.snap && !this.opts.step) {
        this.coast(dt);
        this.turnByItself(dt);
      } else if (this.opts.step) {
        const way = this.way;
        if (way?.v !== undefined) {
          const [x, v] = spring(this.s - way.to, way.v, PAGE_SPRING, dt);
          way.v = v;
          this.s = way.to + x;
          if (Math.abs(x) < 0.001 && Math.abs(v) < 0.02) {
            this.s = way.to;
            this.way = null;
          }
        } else if (way) {
          way.t = Math.min(1, way.t + dt / STEP_SECONDS);
          this.s = way.from + (way.to - way.from) * ease(way.t);
          if (way.t >= 1) this.way = null;
        }
      } else if (this.fly !== null) {
        for (let left = Math.min(dt, 0.25); left > 1e-6 && this.fly !== null; left -= 1 / 60) {
          const h = Math.min(left, 1 / 60);
          this.vel = clamp(this.vel + ((this.fly - this.s) * 14 - this.vel * 7.2) * h, -4, 4);
          this.s += this.vel * h;
          if (Math.abs(this.fly - this.s) < 0.03) this.fly = null;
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
      if (!(this.opts.momentum && this.opts.snap) && this.fly === null) this.vel *= Math.exp(-(this.opts.momentum ? (still ? 5 : 2.1) : 3.2) * dt);
      this.s = this.bound(this.s);
      this.fallen += this.s - before;
      ph = wrap(this.s, 1);
      // leaving the rest point it runs out quickly, not at once: what it drives eases back
      this.hang = atRest(ph, { restAt, rest: this.opts.rest }) ? this.hang + dt : Math.max(0, Math.min(this.hang, 5) - dt * 10);
      // (opening a far project jumps close to it first: that jump is not speed)
      // (measured from the end of the last step, so that what a finger moved in between counts)
      const speed = this.sitting && !(this.mode?.park && !this.opts.stay) ? this.sitting.v : dt > 0 ? (this.s - this.prevS) / dt : 0;
      this.speed += (speed - this.speed) * (still ? 1 : 1 - Math.exp(-8 * dt));
      // the camera has weight: the pointer is followed on a spring
      if (still) {
        this.px = this.tx;
        this.py = this.ty;
      } else {
        // (in small steps: a long frame must not fling the spring)
        const [stiff, damp] = this.opts.headTurn ? [46, 9] : [14, 5.5];
        for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
          const h = Math.min(left, 1 / 60);
          this.pvx += ((this.tx - this.px) * stiff - this.pvx * damp) * h;
          this.px += this.pvx * h;
          this.pvy += ((this.ty - this.py) * stiff - this.pvy * damp) * h;
          this.py += this.pvy * h;
        }
      }
      const hand = dt > 0 ? Math.min(1, this.moved / dt / 3) : 0;
      this.moved = 0;
      this.pointerSpeed += (hand - this.pointerSpeed) * (1 - Math.exp(-6 * dt));
      this.press += ((this.down ? 1 : 0) - this.press) * (1 - Math.exp(-10 * dt));
      // Hold to grab: a stroke that moves the page or the counter lets go of the picture at once
      if (this.grabs && this.down?.axis && !this.down.grabbed) this.press = 0;
    }
    this.prevS = this.s;
    const set = this.mode?.signals?.();
    const next = {
      lane: set?.lane ?? 0,
      gas: set?.gas ?? 0,
      brake: set?.brake ?? 0,
      lookX: set?.lookX ?? 0,
      lookY: set?.lookY ?? 0,
      panX: set?.panX ?? 0,
      panY: set?.panY ?? 0,
      zoom: set?.zoom ?? this.zoom,
      menuView: this.menuView,
      pageOver: this.away,
      grab: set?.grab ?? -1,
      pointing: set?.pointing ?? 0,
      watch: this.watched,
      watchItem: this.watchedItem,
      taps: this.taps,
      tapX: this.tapX,
      tapY: this.tapY,
      tapItem: this.tapItem,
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
      side: this.side,
    };
    let changed = false;
    for (const [k, v] of Object.entries(next) as [keyof typeof next, number][]) {
      if (Math.abs(out[k] - v) > 5e-4) changed = true;
      out[k] = v;
    }
    // (on its own: a clock alone is no reason to draw again with less motion)
    out.clock = this.time;
    out.marks = this.marks;
    out.path = this.path;
    out.present = 1;
    return changed;
  }

  /** With visit: is this thing of a section the page is not on? */
  private elsewhere(item: number): boolean {
    return !!(this.opts.visit || this.opts.tapFront) && !this.sitting && item < this.opts.sections && item !== wrap(this.sectionNow(), this.opts.sections);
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
    // a finger that rests on a thing is over it, and a grabbed thing stays under the hand
    const p = this.down;
    if (p?.grabbed && !this.stopped) return p.thing!;
    if (p?.touch && !this.stopped) return p.far < 9 && !p.link ? (this.hit?.(p.cx, p.cy) ?? -1) : -1;
    const o = this.over;
    if (this.picked >= 0 && !this.stopped) return this.picked;
    return o && !o.control && !this.stopped ? (this.hit?.(o.x, o.y) ?? -1) : -1;
  }

  /** What the mouse should look like over the picture: a CSS cursor, or '' for the usual arrow. */
  cursor(): string {
    if (this.stopped) return '';
    const o = this.over;
    const p = this.down;
    const drags = !this.sitting && (this.mode ? this.mode.drags : !!this.opts.turns || this.counts || !!p?.grabbed || !(this.opts.step && this.opts.flick));
    if (p && !p.touch && drags && (p.far >= 9 || this.hovered() < 0)) return 'grabbing';
    if (this.hovered() >= 0 && !p?.touch) return 'pointer';
    return o && !o.control && drags ? 'grab' : '';
  }

  private stepZoom(dt: number): void {
    if (this.opts.still) {
      this.zoom = this.zoomWant;
      return;
    }
    for (let left = Math.min(dt, 0.25); left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      this.zoomVel += ((this.zoomWant - this.zoom) * 25 - this.zoomVel * 9) * h;
      this.zoom += this.zoomVel * h;
    }
    if (Math.abs(this.zoomWant - this.zoom) < 0.001 && Math.abs(this.zoomVel) < 0.001) this.zoom = this.zoomWant;
  }

  /** Snap to section: after some seconds at rest, one section on. */
  private turnByItself(dt: number): void {
    const every = this.opts.advance ?? 0;
    const rests = this.vel === 0 && this.goal !== null && this.s === this.goal;
    if (!every || this.opts.still || this.frozen || this.down || !rests || this.hovered() >= 0) {
      this.wait = 0;
      return;
    }
    this.wait += dt;
    if (this.wait < every) return;
    this.wait = 0;
    this.zoomWant = 0;
    this.goal = this.bound(this.nearest(this.s) + 1 + this.opts.restAt);
    this.idle = 1;
  }

  dispose(): void {
    for (const off of this.off.splice(0)) off();
  }
}
