/**
 * Pop-up Book on a live page: what the book remembers between pictures. Paper parts rise on their own springs and hop when
 * tapped, the pull tab is taken hold of or tapped and runs its spread's action, wheels are spun, a leaf bends by its speed
 * and a far jump flutters past. Pure: the next state is made from the last.
 */
import { inQuad } from '../../../live/spots';
import { clamp } from './mech';

export type TouchKind = 'part' | 'tab' | 'wheel' | 'card';
/** Something drawn that can be touched: its corners in 0..1 of the picture. */
export interface Touch {
  kind: TouchKind;
  /** Spread (1-based) and part. */
  i: number;
  k: number;
  quad: number[];
}
export interface PartState {
  /** The angle it has got to, and its speed. */
  s: number;
  sv: number;
  hop: number;
  hv: number;
  wob: number;
  wv: number;
  /** A wheel: how far it has been turned by hand, and how fast it still goes. */
  turn: number;
  spin: number;
}
export interface TabState {
  v: number;
  vv: number;
  want: number;
  hold: number;
}
export interface BookState {
  clock: number;
  p: number;
  /** Speed of the pages, positions a second. */
  speed: number;
  /** A flutter of blank leaves: 0..1.5 (1.5 = none), which way, and the leaf it goes round. */
  riffle: number;
  dir: number;
  leaf: number;
  parts: Map<string, PartState>;
  tabs: Map<number, TabState>;
  taps: number;
  press: number;
  down: boolean;
  grab: { touch: Touch; x: number; y: number; v0: number; lx: number; far: number } | null;
  pulled: boolean;
  idle: number;
  /** What was drawn last, to be touched. */
  touches: Touch[];
}

export interface BookHand {
  clock: number;
  /** Page position, 0 shut. */
  p: number;
  last: number;
  /** Finger or pointer, -1..1, up positive. */
  x: number;
  y: number;
  press: number;
  taps: number;
  tapX: number;
  tapY: number;
  /** Held or pressed to pull the tab. */
  pull: boolean;
  aspect: number;
}

export const freshState = (hand: BookHand): BookState => ({ clock: hand.clock, p: hand.p, speed: 0, riffle: 1.5, dir: 1, leaf: 0, parts: new Map(), tabs: new Map(), taps: hand.taps, press: hand.press, down: false, grab: null, pulled: false, idle: 0, touches: [] });

const tabOf = (s: BookState, i: number): TabState => {
  let t = s.tabs.get(i);
  if (!t) s.tabs.set(i, (t = { v: 0, vv: 0, want: 0, hold: 0 }));
  return t;
};
const fresh = (): PartState => ({ s: 0, sv: 0, hop: 0, hv: 0, wob: 0, wv: 0, turn: 0, spin: 0 });

/** The thing under a picture point; later ones lie on top, a tab has a finger's width round it. */
export function touched(touches: readonly Touch[], x: number, y: number, aspect: number): Touch | null {
  for (let n = touches.length - 1; n >= 0; n--) {
    const t = touches[n];
    if (inQuad(t.quad, x, y)) return t;
    if (t.kind !== 'tab') continue;
    const cx = (t.quad[0] + t.quad[2] + t.quad[4] + t.quad[6]) / 4;
    const cy = (t.quad[1] + t.quad[3] + t.quad[5] + t.quad[7]) / 4;
    if (Math.hypot((x - cx) * aspect, y - cy) < 0.046) return t;
  }
  return null;
}

/** The book one picture later: the pages, the hand. Parts are moved on by `partStep` as they are drawn. */
export function bookStep(last: BookState | null, hand: BookHand): { state: BookState; dt: number } {
  if (!last) return { state: freshState(hand), dt: 0 };
  const dt = clamp(hand.clock - last.clock, 0, 0.1);
  const s: BookState = { ...last, clock: hand.clock, p: hand.p, parts: new Map([...last.parts].map(([k, v]) => [k, { ...v }])), tabs: new Map([...last.tabs].map(([k, v]) => [k, { ...v }])), grab: last.grab ? { ...last.grab } : null };
  const moved = hand.p - last.p;
  s.riffle = Math.min(1.5, last.riffle + dt * 2.2);
  if (Math.abs(moved) > 0.6) {
    // a jump: two blank leaves flutter over the old scene
    s.dir = Math.sign(moved);
    s.riffle = 0;
    s.speed = 0;
    s.leaf = s.dir > 0 ? Math.floor(hand.p) : Math.ceil(hand.p);
  } else if (dt > 0) s.speed = last.speed + (clamp(moved / dt, -4, 4) - last.speed) * Math.min(1, dt * 30);
  const at = Math.round(hand.p);
  s.idle = Math.abs(moved) > 0.001 || hand.press > 0.1 ? 0 : last.idle + dt;

  // the finger
  const x = (hand.x + 1) / 2;
  const y = (1 - hand.y) / 2;
  s.down = hand.press > 0.05 && hand.press >= last.press - 1e-6;
  s.press = hand.press;
  if (s.down && !last.down) {
    const touch = touched(last.touches, x, y, hand.aspect);
    s.grab = touch && (touch.kind === 'tab' || touch.kind === 'wheel') ? { touch, x, y, v0: tabOf(s, touch.i).v, lx: x, far: 0 } : null;
  }
  const g = s.grab;
  if (g && s.down) {
    // (in ninths of the picture's height, like the pixels of a phone held up)
    const dx = (x - g.x) * hand.aspect * 9;
    const dy = (y - g.y) * 9;
    g.far = Math.max(g.far, Math.hypot(dx, dy));
    if (g.touch.kind === 'tab') tabOf(s, g.touch.i).want = clamp(g.v0 + dy + Math.abs(dx) * 0.4, -0.1, 1.15);
    else {
      const key = `${g.touch.i}:${g.touch.k}`;
      const part = { ...(s.parts.get(key) ?? fresh()) };
      const d = (x - g.lx) * hand.aspect * 9;
      part.turn -= d;
      if (dt > 0) part.spin = (-d / dt) * 0.4;
      s.parts.set(key, part);
    }
    g.lx = x;
  } else if (g) {
    if (g.touch.kind === 'tab') tabOf(s, g.touch.i).hold = 0.5;
    s.grab = null;
  }

  // taps
  if (hand.taps > last.taps) {
    const touch = touched(last.touches, (hand.tapX + 1) / 2, (1 - hand.tapY) / 2, hand.aspect);
    if (touch?.kind === 'tab') pullTab(tabOf(s, touch.i));
    else if (touch) {
      const key = `${touch.i}:${touch.k}`;
      const part = { ...(s.parts.get(key) ?? fresh()) };
      part.hv += 3.4;
      part.wv += hand.taps % 2 ? 3.2 : -3.2;
      s.parts.set(key, part);
    }
  }
  s.taps = hand.taps;
  if (hand.pull && !last.pulled) pullTab(tabOf(s, at));
  s.pulled = hand.pull;

  // the tabs: pulled, or back on their spring; one left alone nudges now and then
  for (const t of last.touches) if (t.kind === 'tab') tabOf(s, t.i);
  for (const [i, t] of s.tabs) {
    const held = s.grab?.touch.kind === 'tab' && s.grab.touch.i === i;
    if (!held) {
      if (t.hold > 0) t.hold -= dt;
      else t.want = 0;
      if (s.idle > 3.2 && i === at && t.hold <= 0) {
        const w = (s.idle - 3.2) % 5;
        if (w < 0.5) t.want = Math.sin(w * 2 * Math.PI) * 0.35;
      }
    }
    for (let left = dt; left > 1e-6; left -= 1 / 60) {
      const h = Math.min(left, 1 / 60);
      t.vv += (110 * (t.want - t.v) - 13 * t.vv) * h;
      t.v += t.vv * h;
    }
  }
  return { state: s, dt };
}

function pullTab(t: TabState): void {
  t.want = 1;
  t.hold = 1.3;
}

/** A part one picture later, rising towards the pages' angle `a` (stiffness by its place, so that they do not move as one). */
export function partStep(s: BookState, i: number, k: number, a: number, dt: number): PartState {
  const key = `${i}:${k}`;
  const last = s.parts.get(key);
  // (first seen: already where the pages have it, but the book's first opening lets everything rise)
  const p = last ? { ...last } : { ...fresh(), s: a > 2.9 && s.p > 1.01 ? a : 0 };
  const stiff = 120 + (((i * 31 + k * 17) * 2654435761) >>> 0) % 70;
  for (let left = dt; left > 1e-6; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60);
    p.sv += (stiff * (a - p.s) - 10.5 * p.sv) * h;
    p.s = clamp(p.s + p.sv * h, 0, Math.PI + 0.3);
    p.hv += (-190 * p.hop - 9 * p.hv) * h;
    p.hop += p.hv * h;
    if (p.hop < 0) {
      p.hop = 0;
      p.hv *= -0.45;
    }
    p.wv += (-90 * p.wob - 4.5 * p.wv) * h;
    p.wob += p.wv * h;
    p.turn += p.spin * h;
    p.spin *= Math.pow(0.25, h);
  }
  s.parts.set(key, p);
  return p;
}
