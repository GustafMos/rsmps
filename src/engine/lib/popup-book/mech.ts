/**
 * Paper engineering. Every part is a point(x, y) on a piece of card, solved from the spread's opening angle a (0 shut,
 * PI flat) in a frame where Y bisects the two pages and Z runs along the spine towards the reader. Flat when shut,
 * standing when open, and `fold` keeps every vertex between the two pages. Pure.
 */

export const SEG = 18;
export const PW = 2.3;
export const PD = 3.0;
/** Height of the spine over the table. */
export const Y0 = 0.34;
export const NY = 10;
const PI = Math.PI;
const TAU = PI * 2;

export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
export const smooth = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** The space a spread lives in: polar angles of the two pages at radius j*PW/SEG, in the spread's own frame. */
export interface Wedge {
  up: Float64Array;
  lo: Float64Array;
  a: number;
  /** How nearly shut: pulls in what would stick out past the page edges. */
  q: number;
}

/** Nothing passes through paper: every point is pushed between the two pages (`layer` keeps parts apart). */
export function fold(p: Float32Array | Float64Array, n: number, w: Wedge, layer: number): void {
  let rs = 1;
  let zs = 1;
  if (w.q > 0) {
    let R = 0;
    let Z = 0;
    for (let i = 0; i < n * 3; i += 3) {
      R = Math.max(R, Math.hypot(p[i], p[i + 1]));
      Z = Math.max(Z, Math.abs(p[i + 2]));
    }
    const rmax = PW - 0.07 + (1 - w.q) * 3.5;
    const zmax = PD / 2 - 0.05 + (1 - w.q) * 1.5;
    if (R > rmax) rs = rmax / R;
    if (Z > zmax) zs = zmax / Z;
  }
  const soft = 0.035 + 0.17 * Math.max(0, 1 - w.a / PI);
  const m0 = 0.009 + layer * 0.0015;
  const mf = 0.08 + Math.min(layer, 22) * 0.011;
  for (let i = 0; i < n * 3; i += 3) {
    const x = p[i] * rs;
    const y = p[i + 1] * rs;
    const r = Math.sqrt(x * x + y * y);
    p[i + 2] *= zs;
    const j = clamp((r / PW) * SEG, 1, SEG);
    const j0 = Math.min(SEG - 1, Math.floor(j));
    const f = j - j0;
    const lo = w.lo[j0] + (w.lo[j0 + 1] - w.lo[j0]) * f;
    const up = w.up[j0] + (w.up[j0 + 1] - w.up[j0]) * f;
    const wd = Math.max(0, up - lo);
    const c = (up + lo) / 2;
    let d = Math.atan2(y, x) - c;
    if (d > PI) d -= TAU;
    else if (d < -PI) d += TAU;
    const h = wd / 2 - Math.min(m0 / Math.max(r, 0.05), wd * mf);
    const k = Math.max(1e-5, Math.min(soft, h * 0.45));
    const ad = Math.abs(d);
    if (ad > h - k) d = (d < 0 ? -1 : 1) * (h - k + k * Math.tanh((ad - h + k) / k));
    p[i] = r * Math.cos(c + d);
    p[i + 1] = r * Math.sin(c + d);
  }
}

export type MechKind = 'v-fold' | 'card' | 'rider' | 'floating' | 'arch' | 'movie' | 'tab';

export interface Mech {
  kind: MechKind;
  w: number;
  h: number;
  x: number;
  y: number;
  z: number;
  /** card: the page it stands on, -1 left, 1 right. */
  side: number;
  alpha: number;
  lean: number;
  yaw: number;
  /** arch: half span on the pages, strip length, width along the spine. */
  d: number;
  len: number;
  wide: number;
  off: number;
  /** floating: turns (radians) and how much it rises and falls. */
  roll: number;
  bob: number;
  /** Extra lift of a movie card being watched. */
  lift: number;
  big: number;
  tall: number;
  /** Sideways lean of the top, from a little breeze. */
  shear: number;
  /** Moved by an action, on top of where it stands, and grown. */
  dx: number;
  dy: number;
  dz: number;
  scale: number;
  /** A tap makes it hop and wobble. */
  hop: number;
  wob: number;
  /** A pull tab: how far it is pulled, 0..1. */
  pull: number;
  parent: Mech | null;
}

export const mech = (kind: MechKind, o: Partial<Mech>): Mech => ({ kind, w: 1, h: 1, x: 0, y: 0, z: 0, side: 1, alpha: (80 * PI) / 180, lean: 0.06, yaw: 0, d: 1.9, len: 4.9, wide: 0.5, off: 0.045, roll: 0, bob: 0.025, lift: 0, big: 1, tall: 1, shear: 0, dx: 0, dy: 0, dz: 0, scale: 1, hop: 0, wob: 0, pull: 0, parent: null, ...o });

/** Columns of the card (and where it creases), with enough paper between the corners to fold softly. */
export function columns(m: Mech): { cols: number[]; crease: number; y0: number; y1: number } {
  const n = (x: number) => Math.min(14, Math.max(7, Math.ceil(x / 0.2) + 1));
  const span = (a: number, b: number, k: number) => Array.from({ length: k }, (_, i) => a + ((b - a) * i) / (k - 1));
  if (m.kind === 'arch') return { cols: span(0, 1, 17), crease: 0, y0: 0, y1: 1 };
  if (m.kind === 'v-fold') {
    const k = n(m.w / 2);
    return { cols: [...span(-m.w / 2, 0, k), ...span(0, m.w / 2, k)], crease: k, y0: 0, y1: m.h };
  }
  const cols = span(-m.w / 2, m.w / 2, Math.max(9, Math.min(28, Math.ceil(m.w / 0.2) + 1)));
  if (m.kind === 'tab') return { cols: [-m.w / 2, -m.w / 4, 0, m.w / 4, m.w / 2], crease: 0, y0: m.h, y1: 0 };
  if (m.kind === 'card' || m.kind === 'movie') return { cols, crease: 0, y0: 0, y1: m.h };
  return { cols, crease: 0, y0: -m.h / 2, y1: m.h / 2 };
}

/** The point (x, y) of a part while its spread is open by the angle `a`. `side` picks the panel of a v-fold. */
export function point(m: Mech, a: number, x: number, y: number, side: number, out: number[]): number[] {
  const k = smooth((a - 0.15) / (PI - 0.15));
  const sa = Math.sin(a / 2);
  const ca = Math.cos(a / 2);
  const open = 0.62 + 0.38 * Math.min(1, a / PI);
  const S = m.big * m.scale;
  if (m.kind === 'v-fold') {
    const c = Math.cos(m.alpha);
    const s = Math.sin(m.alpha);
    const dir = m.z < 0.1 ? -1 : 1;
    const phi = a > PI ? Math.atan2(s * ca, c) + PI / 2 : PI / 2 + m.alpha * Math.pow(1 - a / PI, 1.35);
    const cy = Math.sin(phi);
    const cz = Math.cos(phi) * dir;
    const sd = side || (x < 0 ? -1 : 1);
    const ax = Math.abs(x) * S;
    const yy = y * open * S;
    const up = yy + m.hop * 0.85;
    out[0] = sd * s * sa * ax + ((m.shear + m.wob * 0.16) * yy + m.dx) * k;
    out[1] = (m.y + m.dy) * k + s * ca * ax + cy * up;
    out[2] = m.z + m.dz * k + c * dir * ax + cz * up;
  } else if (m.kind === 'card') {
    const s = m.side;
    const d = Math.abs(m.x + m.dx);
    const nx = -s * ca;
    const ny = sa;
    const cyaw = Math.cos(m.yaw);
    const syaw = Math.sin(m.yaw);
    const ex = sa * cyaw;
    const ey = s * ca * cyaw;
    const ez = syaw;
    const fx = -ez * ny;
    const fy = ez * nx;
    const fz = ex * ny - ey * nx;
    const psi = (PI / 2 - m.lean - m.wob * 0.05) * k;
    const c = Math.cos(psi);
    const q = Math.sin(psi);
    const ux = -fx * c + nx * q;
    const uy = -fy * c + ny * q;
    const uz = -fz * c;
    const up = 0.012 + (m.y + m.dy) * k + m.hop * 0.85;
    const yy = y * S * open;
    const xx = x * S + (m.shear + m.wob * 0.16) * yy;
    out[0] = s * sa * d + nx * up + ex * xx + ux * yy;
    out[1] = ca * d + ny * up + ey * xx + uy * yy;
    out[2] = m.z + m.dz * k + ez * xx + uz * yy;
  } else if (m.kind === 'rider') {
    const c = Math.cos(m.roll);
    const s = Math.sin(m.roll);
    point(m.parent!, a, m.x + m.dx + (x * c - y * s) * m.scale, m.y + m.dy + (x * s + y * c) * m.scale, 0, out);
    out[2] += m.off + m.dz;
  } else if (m.kind === 'floating') {
    const c = Math.cos(m.roll + m.wob * 0.18);
    const s = Math.sin(m.roll + m.wob * 0.18);
    const sc = S * (0.35 + 0.65 * k);
    const px = (x * c - y * s) * sc;
    const py = (x * s + y * c) * sc;
    const tilt = ((1 - k) * PI) / 2;
    out[0] = (m.x + m.dx) * k + px;
    out[1] = (m.y * m.tall + m.bob + m.dy + m.hop * 0.85) * k + py * Math.cos(tilt);
    out[2] = m.z + m.dz - py * Math.sin(tilt);
  } else if (m.kind === 'movie') {
    const tilt = ((1 - k) * PI) / 2 + m.lean * k;
    const sc = 0.4 + 0.6 * k;
    out[0] = m.x + x * sc;
    out[1] = (m.y + m.lift) * k + y * sc * Math.cos(tilt);
    out[2] = m.z - y * sc * Math.sin(tilt);
  } else if (m.kind === 'tab') {
    // a strip of card lying on a page, sliding out over its near edge
    const d = Math.abs(m.x) + m.side * x;
    out[0] = m.side * sa * d - m.side * ca * 0.03;
    out[1] = ca * d + sa * 0.03;
    out[2] = m.z + y + Math.max(-0.05, m.pull) * 0.28;
  } else {
    // a pull-up arch: its ends are glued on both pages, it bows as they spread
    const r = clamp((2 * m.d * sa) / m.len, 0.02, 0.995);
    let lo = 0.001;
    let hi = PI - 0.001;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (Math.sin(mid) / mid > r) lo = mid;
      else hi = mid;
    }
    const R = m.len / (2 * lo);
    const t = (x * 2 - 1) * lo;
    out[0] = R * Math.sin(t);
    out[1] = m.d * ca + 0.015 + R * (Math.cos(t) - Math.cos(lo));
    out[2] = m.z + y * m.wide;
  }
  return out;
}

/** The whole card as a grid: cols x (NY+1) points, x y z each, folded into the wedge. */
/** `rise`: the angle the part has got to, when it follows the pages on a spring. */
export function shape(m: Mech, w: Wedge, layer: number, rise = w.a): { pos: Float64Array; us: number[] } {
  const { cols, crease, y0, y1 } = columns(m);
  const pos = new Float64Array(cols.length * (NY + 1) * 3);
  const out = [0, 0, 0];
  let k = 0;
  for (let i = 0; i < cols.length; i++) {
    const side = crease ? (i < crease ? -1 : 1) : 0;
    for (let j = 0; j <= NY; j++, k += 3) {
      point(m, rise, cols[i], y0 + ((y1 - y0) * j) / NY, side, out);
      pos[k] = out[0];
      pos[k + 1] = out[1];
      pos[k + 2] = out[2];
    }
  }
  fold(pos, k / 3, w, layer);
  const first = cols[0];
  const span = cols[cols.length - 1] - first;
  return { pos, us: cols.map((x) => (x - first) / span) };
}

/* ---------- the pages themselves ---------- */

/** The angle of sheet i at page position p, radius by radius. Sheets 0 and n-1 are the two boards. */
export function sheetPhi(i: number, p: number, n: number, bend: number, out: Float64Array = new Float64Array(SEG + 1)): Float64Array {
  const t = PI * clamp(p - i, 0, 1);
  const rad = (j: number) => Math.max(0.13, (j * PW) / SEG);
  if (i <= 0 || i >= n - 1) {
    const front = i <= 0;
    const dy = boardY(front, t);
    const off = front ? -0.017 : 0.017;
    for (let j = 0; j <= SEG; j++) out[j] = t + (off + dy * Math.cos(t)) / rad(j);
    return out;
  }
  const lo = Math.floor(clamp(p, 0, n - 0.0001));
  const lift = i === lo ? 0 : -0.006;
  const b = clamp(-Math.sin(t) * bend * 0.45, -t * 0.45, (PI - t) * 0.45);
  for (let j = 0; j <= SEG; j++) out[j] = t + b * (j / SEG) ** 2 + (lift * Math.cos(t)) / rad(j);
  return out;
}

export function boardY(front: boolean, t: number): number {
  const s = smooth(t / PI);
  return front ? 0.014 - 0.038 * s : -0.024 + 0.038 * s;
}

/** The wedge of spread i (1-based) at position p, and how its frame is turned about the spine. Null when shut. */
export function wedgeOf(i: number, p: number, n: number, bend: number): { wedge: Wedge; rot: number } | null {
  const up = sheetPhi(i - 1, p, n, bend);
  const lo = sheetPhi(i, p, n, bend);
  const mid = SEG >> 1;
  const full = PI * clamp(p - (i - 1), 0, 1) - PI * clamp(p - i, 0, 1);
  const a = clamp(up[mid] - lo[mid], 0, Math.max(0, full));
  if (a <= 0.06) return null;
  const rot = (up[mid] + lo[mid]) / 2 - PI / 2;
  return { wedge: { up: up.map((v) => v - rot), lo: lo.map((v) => v - rot), a, q: 1 - smooth((a - 0.5) / 1.6) }, rot };
}
