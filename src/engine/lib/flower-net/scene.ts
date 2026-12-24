/** Flower Net, one picture's worth of shapes: where every bud, cord, bead and word is. Pure, in page units. */
import { PETALS, CREAM, INK, between, choreograph, clamp, flowerOf, hex, lerp, smooth, spring, type Flower, type Layout, type Net, type Posed, type Seen } from './graph';
import { CORD_SEG, MAX_BALLS, MAX_CORDS } from './shaders';

export type Rgb = [number, number, number];

export interface SceneInput {
  net: Net;
  layout: Layout;
  W: number;
  H: number;
  tall: boolean;
  focusA: number;
  focusB: number;
  /** How far from A to B, 0..1. */
  t: number;
  open: number;
  /** Shape of each project's face picture. */
  aspects: number[];
  phase: number;
  loopSeconds: number;
  pointer: [number, number];
  sway: number;
  /** The share of the width and height, from the bottom left, that stays free of names (a page's words sit there). */
  clear: [number, number];
  /** Width of a written word in page units at `size`, or null when words cannot be written. */
  measure: (text: string, size: number) => number | null;
}

export interface Cord {
  a: [number, number];
  m: [number, number];
  b: [number, number];
  w: number;
  fade: number;
  za: number;
  zb: number;
  swing: number;
  bead: number;
  ca: Rgb;
  cb: Rgb;
}
export interface Ball {
  x: number;
  y: number;
  z: number;
  r: number;
  color: Rgb;
  /** Project whose picture the bead carries, or -1. */
  film: number;
  fade: number;
}
export interface Bud {
  film: number;
  x: number;
  y: number;
  z: number;
  R: number;
  o: number;
  big: number;
  dv: number;
  dim: number;
  seed: number;
  spin: number;
  blink: number;
  look: [number, number];
  /** 12 x (base x, base y, tip x, tip y), from the middle. */
  pet: Float32Array;
  wid: Float32Array;
}
export interface Screen {
  film: number;
  x: number;
  y: number;
  hw: number;
  hh: number;
  rim: number;
  rad: number;
  alpha: number;
  big: number;
}
export interface Word {
  text: string;
  size: number;
  a: [number, number];
  m: [number, number];
  b: [number, number];
  t0: number;
  t1: number;
  dark: boolean;
  alpha: number;
}
export interface Scene {
  cords: Cord[];
  balls: Ball[];
  buds: Bud[];
  screens: Screen[];
  words: Word[];
  ground: { base: Rgb; wave: Rgb; x: number; y: number; radius: number };
  spots: { item: number; quad: number[] }[];
  dive: number;
  /** The big name written behind the buds: a line each, its middle and height in page units. */
  title?: { text: string; size: number; x: number; y: number; align: 'left' | 'right'; alpha: number }[];
}

const TAU = Math.PI * 2;
const D = 40;

/** Whole turns in one loop, close to `perSecond` radians a second. */
export const turns = (perSecond: number, loopSeconds: number): number => Math.max(1, Math.round((loopSeconds * perSecond) / TAU));

export function ringLayout(out: Float32Array, wid: Float32Array, sw: number, sh: number, L: number, turn: number, square: boolean): void {
  const hw = sw / 2;
  const hh = sh / 2;
  const perim = Math.PI * Math.sqrt(2 * ((hw + L * 0.5) ** 2 + (hh + L * 0.5) ** 2));
  for (let k = 0; k < PETALS; k++) {
    const th = ((k + 0.5) / PETALS) * TAU + turn;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const r = square ? (Math.abs(c / hw) ** 4 + Math.abs(s / hh) ** 4) ** -0.25 : hw;
    const len = L * (k % 2 ? 0.8 : 1.04);
    out[k * 4] = c * r * 0.66;
    out[k * 4 + 1] = s * r * 0.66;
    out[k * 4 + 2] = c * (r + len);
    out[k * 4 + 3] = s * (r + len);
    wid[k] = (perim / PETALS) * 1.34;
  }
}

export const insetOf = (W: number, tall: boolean) => (tall ? { l: 14, r: 14, t: 84, b: 16 } : { l: Math.max(84, W * 0.085), r: Math.max(84, W * 0.085), t: 96, b: 30 });

/** Petals curled round the edge of the window, a living border. */
export function frameLayout(out: Float32Array, wid: Float32Array, W: number, H: number, tall: boolean, a: number): void {
  const q = insetOf(W, tall);
  const P = 2 * (W + H);
  for (let k = 0; k < PETALS; k++) {
    const d = (((k + 0.5) / PETALS) * P + W + H / 2) % P;
    let bx: number;
    let by: number;
    let tx: number;
    let ty: number;
    if (d < W) {
      bx = d; by = 0; tx = bx; ty = q.t * 1.1;
    } else if (d < W + H) {
      bx = W; by = d - W; tx = W - q.r - (tall ? 8 : 6); ty = by;
    } else if (d < 2 * W + H) {
      bx = W - (d - W - H); by = H; tx = bx; ty = H - q.b - 14;
    } else {
      bx = 0; by = H - (d - 2 * W - H); tx = q.l + (tall ? 8 : 6); ty = by;
    }
    const ix = tx - bx;
    const iy = ty - by;
    const l = Math.hypot(ix, iy) || 1;
    const sway = Math.sin(a + k * 1.7) * 6;
    out[k * 4] = bx - (ix / l) * 46 - W / 2;
    out[k * 4 + 1] = by - (iy / l) * 46 - H / 2;
    out[k * 4 + 2] = tx - W / 2 + (iy ? sway : 0) + (ix / l) * sway * 0.6;
    out[k * 4 + 3] = ty - H / 2 + (ix ? sway : 0) + (iy / l) * sway * 0.6;
    wid[k] = (P / PETALS) * 0.92;
  }
}

export const zOf = (z: number): number => 0.5 - clamp(z / 30, -0.9, 0.9) * 0.45;

/** A point of a bent cord. */
export const bez = (a: readonly number[], m: readonly number[], b: readonly number[], t: number): [number, number] => {
  const k = 1 - t;
  return [a[0] * k * k + m[0] * 2 * k * t + b[0] * t * t, a[1] * k * k + m[1] * 2 * k * t + b[1] * t * t];
};

export function sceneOf(s: SceneInput): Scene {
  const { net: g, layout: lay, W, H, tall } = s;
  const n = g.films;
  const fit = tall ? { fx: 1, fy: 0.84, cy: 0.505 } : { fx: 0.97, fy: 0.9, cy: 0.515 };
  const S = Math.min((fit.fx * W) / lay.w, (fit.fy * H) / lay.h);
  const cy = H * fit.cy;
  const A = s.phase * TAU;
  const slow = turns(0.23, s.loopSeconds) * A;
  const wig = (per: number) => turns(per, s.loopSeconds) * A;
  const yaw = Math.sin(slow) * 0.2 * s.sway + s.pointer[0] * 0.11;
  const pitch = Math.sin(wig(0.17)) * 0.06 * s.sway - s.pointer[1] * 0.06;
  const [cosY, sinY, cosP, sinP] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const seeds = g.nodes.map((_, i) => (i * 0.618034) % 1);
  const seen: Seen[] = g.nodes.map((_, i) => {
    const seed = seeds[i];
    const x = lay.pos[i][0] + Math.sin(wig(0.7) + seed * 40) * 0.22 * s.sway;
    const y = lay.pos[i][1] + Math.cos(wig(0.83) + seed * 70) * 0.22 * s.sway;
    const z = lay.pos[i][2] + Math.sin(wig(0.51) + seed * 90) * 0.5 * s.sway;
    const x1 = x * cosY + z * sinY;
    const z1 = -x * sinY + z * cosY;
    const y1 = y * cosP - z1 * sinP;
    const z2 = y * sinP + z1 * cosP;
    const pf = D / (D - clamp(z2, -30, 30));
    return { x: W / 2 + x1 * S * pf, y: cy + y1 * S * pf, z: z2, pf };
  });

  const flA = flowerOf(W, H, tall, s.aspects[s.focusA] ?? 1.6);
  const flB = flowerOf(W, H, tall, s.aspects[s.focusB] ?? 1.6);
  const t = s.focusA === s.focusB ? 1 : s.t;
  const posedB = choreograph(g, seen, s.focusB, W, H, tall, flB);
  const posed: Posed[] = t >= 1 ? posedB : between(choreograph(g, seen, s.focusA, W, H, tall, flA), posedB, t);
  const k = smooth(t);
  const fl: Flower = { sw: lerp(flA.sw, flB.sw, k), sh: lerp(flA.sh, flB.sh, k), L: flA.L, a: lerp(flA.a, flB.a, k), b: lerp(flA.b, flB.b, k) };
  const main = t < 0.5 ? s.focusA : s.focusB;
  const dive = smooth(s.open);

  const R = g.nodes.map((node, i) => node.r * S * seen[i].pf * posed[i].sc * (1 + 0.045 * Math.sin(wig(2.1) + seeds[i] * 30) * s.sway) * lay.grow);
  const colors = g.nodes.map((node) => hex(node.color));
  const cream = hex(CREAM);
  const ink = hex(INK);

  /* cords */
  const rel = (f: number) => new Set(g.relations[f].map((r) => r.to));
  const relA = rel(s.focusA);
  const relB = rel(s.focusB);
  const cords: Cord[] = [];
  const cordOf = new Map<string, Cord>();
  g.edges.forEach((e, i) => {
    const ia = e.a === s.focusA && relA.has(e.b) ? 1 : 0;
    const ib = e.a === s.focusB && relB.has(e.b) ? 1 : 0;
    const mine = lerp(ia, ib, k);
    const show = e.extra ? mine : 1;
    if (show < 0.02 || cords.length >= MAX_CORDS) return;
    const a = posed[e.a];
    const b = posed[e.b];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const sag = lerp(0.17, 0.07, mine);
    const cord: Cord = {
      a: [a.x, a.y],
      b: [b.x, b.y],
      m: [(a.x + b.x) / 2, (a.y + b.y) / 2 + len * sag],
      w: S * (e.kind === 0 ? 0.17 : 0.11) * (1 + 0.35 * mine) * show * lerp(seen[e.a].pf, seen[e.b].pf, 0.5),
      fade: clamp((Math.max(a.dim, b.dim) + 0.12) * (1 - mine), 0, 1),
      za: zOf(seen[e.a].z) + 0.002,
      zb: zOf(seen[e.b].z) + 0.002,
      swing: Math.sin(wig(2.4) + i) * 2.5 * s.sway,
      // the bead runs one way along the cord in whole trips
      bead: (((i * 0.37 + s.phase * turns(0.7, s.loopSeconds) * (i % 3 ? 1 : -1)) % 1) + 1) % 1,
      ca: cream,
      cb: e.kind === 0 ? cream : ink,
    };
    cords.push(cord);
    cordOf.set(`${e.a} ${e.b}`, cord);
    if (g.nodes[e.a].film >= 0) cord.ca = colors[e.a];
  });

  /* beads and knots */
  const balls: Ball[] = [];
  g.edges.forEach((e, i) => {
    const cord = cordOf.get(`${e.a} ${e.b}`);
    if (!cord || e.extra || balls.length >= MAX_BALLS - 48) return;
    const bt = cord.bead;
    const [x, y] = bez(cord.a, cord.m, cord.b, bt);
    const r = S * 0.25 * Math.sin(Math.PI * clamp(bt, 0.04, 0.96)) ** 0.35;
    const whose = i % 2 ? e.a : g.nodes[e.b].members[i % Math.max(1, g.nodes[e.b].members.length)] ?? e.a;
    balls.push({ x, y, z: lerp(cord.za, cord.zb, bt) - 0.005, r, color: colors[whose], film: whose, fade: cord.fade });
  });
  for (let i = n; i < g.nodes.length && balls.length < MAX_BALLS - 2; i++) {
    const node = g.nodes[i];
    const z = zOf(seen[i].z);
    balls.push({ x: posed[i].x, y: posed[i].y, z: z - 0.008, r: R[i] * (node.main ? 1 : 1.05), color: colors[i], film: -1, fade: posed[i].dim });
    if (node.main) balls.push({ x: posed[i].x, y: posed[i].y, z: z - 0.01, r: R[i] * 0.45, color: ink, film: -1, fade: posed[i].dim });
  }

  /* buds */
  const buds: Bud[] = [];
  const screens: Screen[] = [];
  for (let i = 0; i < n; i++) {
    const p = posed[i];
    const big = smooth(p.big);
    const seed = seeds[i];
    const Rr = Math.max(1, R[i]);
    const pet = new Float32Array(PETALS * 4);
    const wid = new Float32Array(PETALS);
    ringLayout(pet, wid, Rr * 2.1, Rr * 2.1, Rr * 1.15, seed * 0.5, false);
    if (big > 0.001) {
      const petB = new Float32Array(PETALS * 4);
      const widB = new Float32Array(PETALS);
      ringLayout(petB, widB, fl.sw, fl.sh, fl.L, 0.12 + Math.sin(wig(0.6)) * 0.035 * s.sway, true);
      for (let j = 0; j < pet.length; j++) pet[j] = lerp(pet[j], petB[j], big);
      for (let j = 0; j < PETALS; j++) wid[j] = lerp(wid[j], widB[j], big);
    }
    const dv = i === main ? dive : 0;
    let cx = p.x;
    let cyy = p.y;
    if (dv > 0.001) {
      const petB = new Float32Array(PETALS * 4);
      const widB = new Float32Array(PETALS);
      frameLayout(petB, widB, W, H, tall, wig(1.1));
      for (let j = 0; j < pet.length; j++) pet[j] = lerp(pet[j], petB[j], dv);
      for (let j = 0; j < PETALS; j++) wid[j] = lerp(wid[j], widB[j], dv);
      cx = lerp(cx, W / 2, dv);
      cyy = lerp(cyy, H / 2, dv);
    }
    const bl = (((s.phase * turns(1.45, s.loopSeconds) + seed * 7) % 1) + 1) % 1;
    const tx = s.pointer[0] || s.pointer[1] ? ((s.pointer[0] + 1) / 2) * W : W / 2 + Math.sin(wig(0.8) + seed * 5) * W * 0.3;
    const ty = s.pointer[0] || s.pointer[1] ? ((1 - s.pointer[1]) / 2) * H : H / 2 + Math.cos(wig(0.63) + seed * 3) * H * 0.3;
    const dl = Math.hypot(tx - p.x, ty - p.y) || 1;
    const reach = Math.min(1, dl / 200) / dl;
    buds.push({
      film: i, x: cx, y: cyy, z: zOf(seen[i].z), R: Rr, o: p.o, big: p.big, dv, dim: p.dim, seed,
      spin: Math.sin(wig(0.3) + seed * 9) * 0.25 * s.sway,
      blink: bl < 0.045 && s.sway > 0 ? Math.sin((bl / 0.045) * Math.PI) : 0,
      look: [(tx - p.x) * reach, (ty - p.y) * reach],
      pet, wid,
    });
    /* the framed picture */
    const o = clamp(p.o, 0, 1.2);
    if (o < 0.12) continue;
    const grow = smooth(clamp((o - 0.12) / 0.5, 0, 1)) * 0.35 + clamp((o - 0.12) / 0.88, 0, 1.2) * 0.65;
    const small = Rr * 1.12;
    const own = flowerOf(W, H, tall, s.aspects[i] ?? 1.6);
    let hw = lerp(small, own.sw / 2, big) * grow;
    let hh = lerp(small, own.sh / 2, big) * grow;
    let rad = lerp(Math.min(hw, hh), Math.min(30, hh * 0.3), big);
    let rim = lerp(4, tall ? 8 : 12, big);
    let sx = p.x;
    let sy = p.y;
    if (dv > 0.001) {
      const q = insetOf(W, tall);
      sx = lerp(sx, (q.l + W - q.r) / 2, dv);
      sy = lerp(sy, (q.t + H - q.b) / 2, dv);
      hw = lerp(hw, (W - q.l - q.r) / 2, dv);
      hh = lerp(hh, (H - q.t - q.b) / 2, dv);
      rad = lerp(rad, 28, dv);
      rim = lerp(rim, 0.5, dv);
    }
    screens.push({ film: i, x: sx, y: sy, hw, hh, rim, rad, alpha: 1, big });
  }

  /* the ground: the new colour sweeps over from the bud that opens */
  const reach = Math.hypot(W, H) * 1.15;
  const sweep = s.focusA === s.focusB ? 1 : clamp(s.t / 0.85, 0, 1);
  const ground = { base: colors[s.focusA], wave: colors[s.focusB], x: posed[s.focusB].x, y: posed[s.focusB].y, radius: sweep >= 1 ? reach * 2 : (1 - (1 - sweep) ** 2.2) * reach };

  const words = dive > 0.05 ? [] : wordsOf(s, posed, R, cordOf, main, fl, clamp((s.focusA === s.focusB ? 1 : Math.abs(s.t - 0.5)) * 8, 0, 1));

  /* what can be clicked: every bud, the open flower on top */
  const spots: Scene['spots'] = [];
  const box = (item: number, x: number, y: number, a: number, b: number) => spots.push({ item, quad: [(x - a) / W, (y - b) / H, (x + a) / W, (y - b) / H, (x + a) / W, (y + b) / H, (x - a) / W, (y + b) / H] });
  for (let i = 0; i < n; i++) if (i !== main && posed[i].dim < 0.9) box(i, posed[i].x, posed[i].y, Math.max(22, R[i] * 1.15), Math.max(22, R[i] * 1.15));
  if (dive < 0.5) box(main, posed[main].x, posed[main].y, fl.sw / 2 + 4, fl.sh / 2 + 4);

  return { cords, balls, buds, screens, words, ground, spots, dive };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The names: tags written along their cords, names under the related buds. Never on top of one another. */
export function wordsOf(s: Pick<SceneInput, 'net' | 'W' | 'H' | 'tall' | 'clear' | 'measure'>, posed: readonly Posed[], R: readonly number[], cords: ReadonlyMap<string, Cord>, main: number, fl: Flower, alpha: number): Word[] {
  const { net: g, W, H, tall } = s;
  const size = tall ? 15 : 17;
  const f = posed[main];
  const out: Word[] = [];
  if (f.o < 0.25 || alpha <= 0) return out;
  const boxes: Rect[] = [{ x: f.x - fl.sw / 2, y: f.y - fl.sh / 2, w: fl.sw, h: fl.sh }, { x: 0, y: H * (1 - s.clear[1]), w: W * (tall ? Math.min(1, s.clear[0] * 3) : s.clear[0]), h: H * s.clear[1] }];
  const free = (b: Rect) => !boxes.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
  const pill = (text: string, x: number, y: number, px: number, dark: boolean): boolean => {
    const tw = s.measure(text, px);
    if (tw === null) return false;
    const w = tw + px * 1.1;
    const h = px * 1.45;
    const bx = clamp(x - w / 2, 8, W - w - 8);
    const b = { x: bx, y, w, h };
    if (!free(b) || y < 62 || y + h > H - 6) return false;
    boxes.push(b);
    const x0 = bx + h / 2;
    const x1 = bx + w - h / 2;
    out.push({ text, size: px, a: [x0, y + h / 2], m: [(x0 + x1) / 2, y + h / 2], b: [x1, y + h / 2], t0: (bx + (w - tw) / 2 - x0) / Math.max(1, x1 - x0), t1: (bx + (w + tw) / 2 - x0) / Math.max(1, x1 - x0), dark, alpha });
    return true;
  };
  /** Written along the part of the cord that shows outside the flower. */
  const along = (cord: Cord, to: number, text: string): boolean => {
    const tw = s.measure(text, size);
    if (tw === null) return false;
    const pts = Array.from({ length: CORD_SEG * 2 + 1 }, (_, i) => bez(cord.a, cord.m, cord.b, i / (CORD_SEG * 2)));
    let first = -1;
    let last = -1;
    const end = posed[to];
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      const outside = ((x - f.x) / (fl.a + 6)) ** 2 + ((y - f.y) / (fl.b + 4)) ** 2 > 1;
      if (outside && Math.hypot(x - end.x, y - end.y) > R[to] * 1.2) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0) return false;
    let len = 0;
    for (let i = first + 1; i <= last; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len < tw + size) return false;
    const mid = (first + last) / 2 / (pts.length - 1);
    const half = (tw / len) * ((last - first) / (pts.length - 1)) * 0.5;
    const c = bez(cord.a, cord.m, cord.b, mid);
    if (c[0] < 30 || c[0] > W - 30 || c[1] < 66 || c[1] > H - 100) return false;
    const marks: Rect[] = [];
    const count = Math.max(2, Math.ceil(tw / 18));
    for (let i = 0; i <= count; i++) {
      const [x, y] = bez(cord.a, cord.m, cord.b, mid - half + (2 * half * i) / count);
      marks.push({ x: x - 9, y: y - 11, w: 18, h: 22 });
    }
    if (marks.some((m) => !free(m))) return false;
    boxes.push(...marks);
    const upright = bez(cord.a, cord.m, cord.b, mid + half)[0] >= bez(cord.a, cord.m, cord.b, mid - half)[0];
    const [a, b] = upright ? [cord.a, cord.b] : [cord.b, cord.a];
    const c0 = upright ? mid - half : 1 - mid - half;
    out.push({ text, size, a, m: cord.m, b, t0: c0, t1: c0 + 2 * half, dark: true, alpha });
    return true;
  };
  for (const r of g.relations[main]) {
    if (!r.label.trim()) continue;
    const cord = cords.get(`${main} ${r.to}`);
    if (cord && along(cord, r.to, r.label)) continue;
    const to = posed[r.to];
    if (!pill(r.label, to.x, to.y + R[r.to] + 4, size, true)) pill(r.label, to.x, to.y - R[r.to] - size * 1.5 - 4, size, true);
  }
  for (const j of g.related[main]) {
    const p = posed[j];
    const name = g.nodes[j].label;
    if (p.dim < 0.1 && name) pill(name, p.x, p.y + R[j] * 1.25, size - 1, false);
  }
  return out;
}

/** The pull of the hovered or newly picked bud, in closed form of the seconds since. */
export const hoverShare = (seconds: number): number => (seconds >= 0.7 ? 1 : clamp(seconds / 0.7, 0, 1));
export { spring };
