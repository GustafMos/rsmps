/**
 * Screen Wall maths (pure, no GPU, no DOM): where the screens are, found from ONE photo of them all.
 *
 * Every screen shows a square code (lib/wall-code.ts) at a place both sides know (`codeRectOnScreen`). The table is a plane seen at an
 * angle, so:
 *  1. the biggest code in the photo is taken as the reference and the photo is rectified with the homography that makes that code a true
 *     square (the code IS a square), then turned so the photo's "right" stays "right";
 *  2. in the rectified plane every code is a square again, of any size and turn; the similarity from the code as drawn on its screen (in
 *     screen pixels) to the code as found gives the whole screen's four corners, whatever the screen's size or shape;
 *  3. the bounding box of all screens (plus a margin) is the wall: points are normalised to 0..1 on both axes, and `aspect` says how
 *     wide the wall really is compared with its height.
 * Only the code's own corners are used, so a phone lying upside down or on its side is handled by its quad (corners in the SCREEN's own
 * order: top-left, top-right, bottom-right, bottom-left of its page).
 */
import { applyH, homography, type M3, type Pt } from './warp';
import { WALL_COUNT } from './wall-code';
import { codeRectOnScreen } from '../../../crowd-relay/shared/wall';

export type { Pt };
export type Quad = [Pt, Pt, Pt, Pt];

export interface WallScreen {
  id: string;
  name: string;
  /** Which wall code the screen shows (0-based, lib/wall-code.ts). */
  code: number;
  /** The screen's own top-left, top-right, bottom-right, bottom-left, in wall space (0..1 of the wall picture). */
  quad: Quad;
  /** The code square on that screen, in wall space (kept so a change of the screen's shape can be solved again). */
  codeQuad?: Quad;
  /** CSS pixels of the screen's page. */
  w: number;
  h: number;
  on: boolean;
  /** false: the screen joined but its code was not found in the last photo (it has no place yet, and is not drawn). Default true. */
  found?: boolean;
  /** 'hand': the place was set by hand (Place by hand), not found in a photo. A new photo keeps it unless the photo finds the screen. */
  placed?: 'hand';
  /** true: a display plugged into this computer (a window of the app, no relay), not a phone that joined. */
  wired?: boolean;
  /** true: a wired window changed size (for example went full screen) after the photo; its place was kept. Cleared by the next photo or a hand edit. */
  resized?: true;
  /** true: a new photo could not tell where this hand-placed screen now is (no screen in common); the panel says "Check its place". Cleared by a hand edit or a photo that finds it. */
  check?: true;
}

export const MAX_WALL_SCREENS = 48;
export const WALL_PAD = 0.02;
export const DEFAULT_ASPECT = 16 / 9;
export const PHONE = { w: 390, h: 844 };

/** Sizes of the screen's page the panel offers (CSS px). */
export const SHAPES = [
  { key: 'phone-tall', label: 'Phone tall', w: 390, h: 844 },
  { key: 'phone-wide', label: 'Phone wide', w: 844, h: 390 },
  { key: 'tablet', label: 'Tablet', w: 820, h: 1180 },
  { key: 'monitor', label: 'Monitor 16:9', w: 1280, h: 720 },
] as const;
export type ShapeKey = (typeof SHAPES)[number]['key'] | 'custom';
export function shapeOf(w: number, h: number): ShapeKey {
  return SHAPES.find((s) => s.w === w && s.h === h)?.key ?? 'custom';
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where the code is drawn on a screen page (one source, shared with the wall page: crowd-relay/shared/wall.ts). */
export { codeRectOnScreen };
const codeCorners = (w: number, h: number): Quad => {
  const r = codeRectOnScreen(w, h);
  return [[r.x, r.y], [r.x + r.size, r.y], [r.x + r.size, r.y + r.size], [r.x, r.y + r.size]];
};
const pageCorners = (w: number, h: number): Quad => [[0, 0], [w, 0], [w, h], [0, h]];

const polyArea = (p: readonly Pt[]): number => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return Math.abs(a / 2);
};

/** Least-squares similarity (scale, turn, shift; no mirror) taking `from` to `to`. Returns the mapping and the RMS residual. */
function similarity(from: readonly Pt[], to: readonly Pt[]): { map: (p: Pt) => Pt; rms: number } {
  const n = from.length;
  let fx = 0, fy = 0, tx = 0, ty = 0;
  for (let i = 0; i < n; i++) { fx += from[i][0]; fy += from[i][1]; tx += to[i][0]; ty += to[i][1]; }
  fx /= n; fy /= n; tx /= n; ty /= n;
  let d = 0, a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const px = from[i][0] - fx, py = from[i][1] - fy, qx = to[i][0] - tx, qy = to[i][1] - ty;
    d += px * px + py * py;
    a += px * qx + py * qy;
    b += px * qy - py * qx;
  }
  a /= d || 1;
  b /= d || 1;
  const map = (p: Pt): Pt => [a * (p[0] - fx) - b * (p[1] - fy) + tx, b * (p[0] - fx) + a * (p[1] - fy) + ty];
  let r = 0;
  for (let i = 0; i < n; i++) { const m = map(from[i]); r += (m[0] - to[i][0]) ** 2 + (m[1] - to[i][1]) ** 2; }
  return { map, rms: Math.sqrt(r / n) };
}

export interface Detection {
  code: number;
  /** The code's own top-left, top-right, bottom-right, bottom-left, in photo pixels. */
  corners: Pt[];
}
export interface ShownScreen {
  id: string;
  name: string;
  code: number;
  w: number;
  h: number;
}
export interface Solved {
  screens: WallScreen[];
  /** Wall width / wall height. */
  aspect: number;
  /** Ids of screens whose code was not found in the photo. */
  missing: string[];
  /** How far the found codes are from perfect squares after rectifying, as a fraction of a code's side (0 = perfect). */
  error: number;
}

/** Find every screen's place from the codes seen in one photo (see the top of this file). `shown` lists the screens that show a code. */
export function solveWall(detections: readonly Detection[], shown: readonly ShownScreen[], opts: { pad?: number } = {}): Solved {
  const pad = opts.pad ?? WALL_PAD;
  // one detection per code (the bigger one wins); only codes of known screens count
  const best = new Map<number, Detection>();
  for (const d of detections) {
    if (d.corners.length !== 4 || d.corners.some((p) => !isNum(p[0]) || !isNum(p[1]))) continue;
    const old = best.get(d.code);
    if (!old || polyArea(d.corners) > polyArea(old.corners)) best.set(d.code, d);
  }
  const used = shown.filter((s) => best.has(s.code));
  const missing = shown.filter((s) => !best.has(s.code)).map((s) => s.id);
  if (!used.length) return { screens: [], aspect: DEFAULT_ASPECT, missing, error: 0 };

  // photo pixels are scaled down to about 1 so the 8 x 8 solve stays well conditioned
  let norm = 1;
  for (const s of used) for (const p of best.get(s.code)!.corners) norm = Math.max(norm, Math.abs(p[0]), Math.abs(p[1]));
  const photo = (s: ShownScreen): Pt[] => best.get(s.code)!.corners.map((p) => [p[0] / norm, p[1] / norm] as Pt);

  const ref = used.reduce((a, b) => (polyArea(photo(b)) > polyArea(photo(a)) ? b : a));
  const refPts = photo(ref);
  const R0 = homography(refPts, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  if (!R0) return { screens: [], aspect: DEFAULT_ASPECT, missing: shown.map((s) => s.id), error: 0 };
  // keep the photo's "right" pointing right: turn the rectified plane by the direction the photo's x axis takes at the reference
  const c0: Pt = [(refPts[0][0] + refPts[2][0]) / 2, (refPts[0][1] + refPts[2][1]) / 2];
  const side = Math.hypot(refPts[1][0] - refPts[0][0], refPts[1][1] - refPts[0][1]) || 0.01;
  const a0 = applyH(R0, c0);
  const a1 = applyH(R0, [c0[0] + side * 0.05, c0[1]]);
  const turn = Math.atan2(a1[1] - a0[1], a1[0] - a0[0]);
  const cs = Math.cos(-turn), sn = Math.sin(-turn);
  const rect = (p: Pt): Pt => {
    const q = applyH(R0, p);
    return [q[0] * cs - q[1] * sn, q[0] * sn + q[1] * cs];
  };

  const metric: { s: ShownScreen; page: Quad; code: Quad }[] = [];
  let sumErr = 0;
  for (const s of used) {
    const seen = photo(s).map(rect);
    const fit = similarity(codeCorners(s.w, s.h), seen);
    const k = Math.hypot(seen[1][0] - seen[0][0], seen[1][1] - seen[0][1]) || 1;
    sumErr += fit.rms / k;
    metric.push({ s, page: pageCorners(s.w, s.h).map(fit.map) as Quad, code: seen as Quad });
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const m of metric) for (const p of m.page) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  const margin = pad * Math.max(x1 - x0, y1 - y0);
  x0 -= margin; y0 -= margin; x1 += margin; y1 += margin;
  const ww = x1 - x0 || 1;
  const wh = y1 - y0 || 1;
  const toWall = (p: Pt): Pt => [(p[0] - x0) / ww, (p[1] - y0) / wh];
  const screens: WallScreen[] = metric.map((m) => ({
    id: m.s.id,
    name: m.s.name,
    code: m.s.code,
    quad: m.page.map(toWall) as Quad,
    codeQuad: m.code.map(toWall) as Quad,
    w: m.s.w,
    h: m.s.h,
    on: true,
  }));
  return { screens, aspect: ww / wh, missing, error: sumErr / metric.length };
}

/** Wall space (0..1 both ways) <-> metric (x * aspect, y): the wall's true shape. */
const toMetric = (p: Pt, aspect: number): Pt => [p[0] * aspect, p[1]];
const fromMetric = (p: Pt, aspect: number): Pt => [p[0] / aspect, p[1]];

/**
 * Where the wall sits in the picture the node shows (its Image output, which is the INPUT picture with the outlines drawn on it).
 * The wall picture is the input cut ('fill', the default) or squeezed ('stretch') to the wall's shape, so wall point (u, v) is at
 * frame point (u * sx + ox, v * sy + oy), both 0..1 of the input picture. The frame's pixels and the wall's metric shape differ only
 * by one scale on both axes, so a true square screen is a true square in the frame: outlines, handles and turns use this one mapping.
 */
export interface WallFrame { sx: number; sy: number; ox: number; oy: number }
export const IDENTITY_FRAME: WallFrame = { sx: 1, sy: 1, ox: 0, oy: 0 };
/** `wallW` x `wallH`: the wall picture's pixels (wall-picture.ts); `srcW` x `srcH`: the input picture's pixels. */
export function wallFrame(wallW: number, wallH: number, srcW: number, srcH: number, fit: 'fill' | 'stretch' = 'fill'): WallFrame {
  if (![wallW, wallH, srcW, srcH].every((v) => isNum(v) && v > 0) || fit === 'stretch') return IDENTITY_FRAME;
  const k = Math.max(wallW / srcW, wallH / srcH);
  const w = srcW * k, h = srcH * k; // the input, as it lies on the wall picture
  const x = (wallW - w) / 2, y = (wallH - h) / 2;
  return { sx: wallW / w, sy: wallH / h, ox: -x / w + 0, oy: -y / h + 0 };
}
export const wallToFrame = (p: Pt, f: WallFrame): Pt => [p[0] * f.sx + f.ox, p[1] * f.sy + f.oy];
export const frameToWall = (p: Pt, f: WallFrame): Pt => [(p[0] - f.ox) / f.sx, (p[1] - f.oy) / f.sy];

/** The code square on a screen, in wall space, from the screen's quad (a hand-moved quad keeps the code with it). */
export function codeQuadFromQuad(quad: Quad, w: number, h: number): Quad {
  const H = homography(pageCorners(w, h), quad);
  if (!H) return quad.map((p) => [...p] as Pt) as Quad;
  return codeCorners(w, h).map((p) => applyH(H, p)) as Quad;
}

/** The screen with a new page size: its code stays where it is, the rest of the screen follows (the screen may then reach past the wall). */
export function reshapeScreen(s: WallScreen, w: number, h: number, aspect: number): WallScreen {
  const code = (s.codeQuad ?? codeQuadFromQuad(s.quad, s.w, s.h)).map((p) => toMetric(p, aspect));
  const fit = similarity(codeCorners(w, h), code);
  const quad = pageCorners(w, h).map((p) => fromMetric(fit.map(p), aspect)) as Quad;
  return { ...s, w, h, quad, codeQuad: s.codeQuad ?? codeQuadFromQuad(s.quad, s.w, s.h) };
}

/** The screen with its quad set by hand (a moved corner or the whole screen moved); the code square follows it. */
export function withQuad(s: WallScreen, quad: Quad): WallScreen {
  const { resized: _r, check: _c, ...rest } = s;
  return { ...rest, quad, codeQuad: codeQuadFromQuad(quad, s.w, s.h) };
}

/** The 3 x 3 (row-major) that takes a point of the wall picture (0..1 both ways) to a pixel of that screen's page. */
export function screenMatrix(quad: Quad, wallAspect: number, w: number, h: number): M3 {
  const H = homography(quad.map((p) => toMetric(p, wallAspect)), pageCorners(w, h));
  if (!H) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  // H takes the wall's true shape (x * aspect, y); the wall picture's own x is 0..1, so scale that column
  return [H[0] * wallAspect, H[1], H[2], H[3] * wallAspect, H[4], H[5], H[6] * wallAspect, H[7], H[8]];
}
/** The 16 numbers of a CSS `matrix3d(...)` for an element of the wall picture's size (`picW` x `picH` CSS px) with transform-origin 0 0. */
export function cssMatrix3d(m: M3, picW = 1, picH = 1): number[] {
  // the element's pixel (x, y) is the wall point (x / picW, y / picH)
  const a = m[0] / picW, b = m[1] / picH, c = m[2];
  const d = m[3] / picW, e = m[4] / picH, f = m[5];
  const g = m[6] / picW, h = m[7] / picH, i = m[8];
  return [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i];
}

/** Grey picture from a photo (RGBA), downscaled so the long side is at most `maxSide` (box average). */
export function photoToGrey(img: { data: ArrayLike<number>; width: number; height: number }, maxSide = 1600): { grey: Uint8Array; width: number; height: number } {
  const k = Math.max(1, Math.max(img.width, img.height) / maxSide);
  const width = Math.max(1, Math.round(img.width / k));
  const height = Math.max(1, Math.round(img.height / k));
  const grey = new Uint8Array(width * height);
  const luma = (i: number) => img.data[i] * 0.2126 + img.data[i + 1] * 0.7152 + img.data[i + 2] * 0.0722;
  for (let y = 0; y < height; y++) {
    const sy0 = Math.floor((y * img.height) / height);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * img.height) / height));
    for (let x = 0; x < width; x++) {
      const sx0 = Math.floor((x * img.width) / width);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * img.width) / width));
      let sum = 0;
      for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) sum += luma((yy * img.width + xx) * 4);
      grey[y * width + x] = Math.round(sum / ((sy1 - sy0) * (sx1 - sx0)));
    }
  }
  return { grey, width, height };
}

/* ------------------------------------------------------------------ */
/* the list in the node's setting                                       */
/* ------------------------------------------------------------------ */

const cleanPt = (p: unknown): Pt | null => (Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]) ? [clamp(p[0], -2, 3), clamp(p[1], -2, 3)] : null);
const cleanQuad = (q: unknown): Quad | null => {
  if (!Array.isArray(q) || q.length !== 4) return null;
  const pts = q.map(cleanPt);
  return pts.every((p) => p) ? (pts as Quad) : null;
};

/** The screen list from anything a file may hold: junk dropped, values clamped, unique ids, at most MAX_WALL_SCREENS. */
export function readScreens(raw: unknown): WallScreen[] {
  if (!Array.isArray(raw)) return [];
  const out: WallScreen[] = [];
  const used = new Set<string>();
  for (const r of raw) {
    if (out.length >= MAX_WALL_SCREENS) break;
    if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
    const o = r as Record<string, unknown>;
    let id = typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 40) : '';
    if (!id || used.has(id)) {
      let n = out.length + 1;
      while (used.has(`s${n}`)) n++;
      id = `s${n}`;
    }
    used.add(id);
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : `Screen ${out.length + 1}`;
    const code = isNum(o.code) ? ((Math.round(o.code) % WALL_COUNT) + WALL_COUNT) % WALL_COUNT : out.length % WALL_COUNT;
    const quad = cleanQuad(o.quad) ?? ([[0, 0], [1, 0], [1, 1], [0, 1]] as Quad);
    const codeQuad = cleanQuad(o.codeQuad);
    const w = isNum(o.w) ? Math.round(clamp(o.w, 100, 8000)) : PHONE.w;
    const h = isNum(o.h) ? Math.round(clamp(o.h, 100, 8000)) : PHONE.h;
    out.push({ id, name, code, quad, ...(codeQuad ? { codeQuad } : {}), w, h, on: o.on !== false, ...(o.found === false ? { found: false } : {}), ...(o.placed === 'hand' ? { placed: 'hand' as const } : {}), ...(o.wired === true ? { wired: true } : {}), ...(o.resized === true ? { resized: true as const } : {}), ...(o.check === true ? { check: true as const } : {}) });
  }
  return out;
}

/** The wall's width / height as a setting: a sane number or the default. */
export const readAspect = (v: unknown): number => (isNum(v) && v > 0.05 && v < 20 ? v : DEFAULT_ASPECT);

/** A name for the next screen and an id not yet used. */
export function nextScreenId(list: readonly WallScreen[]): string {
  const used = new Set(list.map((s) => s.id));
  let n = list.length + 1;
  while (used.has(`s${n}`)) n++;
  return `s${n}`;
}

/** The point of the wall picture (0..1) inside a screen's quad, for picking: the topmost (last) screen whose quad holds it, or -1. */
export function screenAt(list: readonly WallScreen[], p: Pt): number {
  const inside = (q: readonly Pt[]) => {
    let sign = 0;
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length];
      const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
    }
    return true;
  };
  for (let i = list.length - 1; i >= 0; i--) if (list[i].on && list[i].found !== false && inside(list[i].quad)) return i;
  return -1;
}

/* ------------------------------------------------------------------ */
/* guides drawn on the picture                                          */
/* ------------------------------------------------------------------ */

// seven-segment digits: a b c d e f g
const SEGMENTS: Record<string, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
const SEG_LINE: Record<string, [number, number, number, number]> = {
  a: [0, 0, 1, 0], b: [1, 0, 1, 1], c: [1, 1, 1, 2], d: [0, 2, 1, 2], e: [0, 1, 0, 2], f: [0, 0, 0, 1], g: [0, 1, 1, 1],
};

/**
 * Line segments (x0, y0, x1, y1, r, g, b, a: eight floats each, picture space 0..1) for the outlines and numbers of the screens, as the
 * Screen Wall node draws them: amber lines with a dark edge, for a picture `width` x `height` pixels.
 */
export function wallGuideLines(list: readonly WallScreen[], width: number, height: number, frame: WallFrame = IDENTITY_FRAME): Float32Array {
  const out: number[] = [];
  const line = (a: Pt, b: Pt, col: readonly number[], off: number) => {
    // off: sideways shift in pixels, so one segment becomes a thicker stroke
    const dx = (b[0] - a[0]) * width, dy = (b[1] - a[1]) * height;
    const len = Math.hypot(dx, dy) || 1;
    const sx = (-dy / len) * off / width, sy = (dx / len) * off / height;
    out.push(a[0] + sx, a[1] + sy, b[0] + sx, b[1] + sy, col[0], col[1], col[2], col[3]);
  };
  // thicker on bigger pictures, so the outline reads at any size
  const k = Math.max(1, height / 720);
  const stroke = (a: Pt, b: Pt) => {
    for (const off of [-1, 1]) line(a, b, [0, 0, 0, 0.85], off * 2.5 * k);
    for (const off of [-1, 0, 1]) line(a, b, [1, 0.82, 0.29, 1], off * 0.9 * k);
  };
  const digitH = Math.max(14, height * 0.05);
  list.forEach((s, i) => {
    if (!s.on || s.found === false) return;
    const quad = s.quad.map((p) => wallToFrame(p, frame));
    for (let k = 0; k < 4; k++) stroke(quad[k], quad[(k + 1) % 4]);
    // the number in the middle of the screen, upright on the picture
    const cx = quad.reduce((a, p) => a + p[0], 0) / 4;
    const cy = quad.reduce((a, p) => a + p[1], 0) / 4;
    const text = String(i + 1);
    const u = digitH / 2; // one unit of the digit grid, in pixels
    const advance = 1.8 * u;
    const x0 = (cx * width) - ((text.length * advance - 0.8 * u) / 2);
    const y0 = cy * height - u;
    [...text].forEach((ch, n) => {
      for (const sg of SEGMENTS[ch] ?? '') {
        const [ax, ay, bx, by] = SEG_LINE[sg];
        const A: Pt = [(x0 + n * advance + ax * u) / width, (y0 + ay * u) / height];
        const B: Pt = [(x0 + n * advance + bx * u) / width, (y0 + by * u) / height];
        stroke(A, B);
      }
    });
  });
  return Float32Array.from(out);
}

/* ------------------------------------------------------------------ */
/* one photo -> the list                                                */
/* ------------------------------------------------------------------ */

export interface PhotoResult {
  screens: WallScreen[];
  aspect: number;
  /** How many known codes were found in the photo. */
  found: number;
  /** Codes in the photo that are not (yet) in the list. */
  added: number;
  /** Screens of the list whose code was not in the photo. */
  missing: string[];
  error: number;
}

/**
 * The map that takes `from` points to `to` points: a similarity (scale, turn, shift), or, with `affine` and a result that is still close
 * to a similarity (no mirror, stretch within 25 %), a full affine fit. Both are least squares.
 */
export function fitPlane(from: readonly Pt[], to: readonly Pt[], affine = false): (p: Pt) => Pt {
  const sim = similarity(from, to);
  if (!affine || from.length < 6) return sim.map;
  // normal equations of [x y 1] -> x' and y'
  const n = from.length;
  let sxx = 0, sxy = 0, sx = 0, syy = 0, sy = 0;
  let bx0 = 0, bx1 = 0, bx2 = 0, by0 = 0, by1 = 0, by2 = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    sxx += x * x; sxy += x * y; sx += x; syy += y * y; sy += y;
    bx0 += x * u; bx1 += y * u; bx2 += u;
    by0 += x * v; by1 += y * v; by2 += v;
  }
  const A = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const det3 = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det3(A);
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) return sim.map;
  const solve = (b: number[]) => [0, 1, 2].map((c) => det3(A.map((row, r) => row.map((v, k) => (k === c ? b[r] : v)))) / d);
  const [a, b, c] = solve([bx0, bx1, bx2]);
  const [dd, e, f] = solve([by0, by1, by2]);
  const q = Math.hypot((a + e) / 2, (dd - b) / 2), r = Math.hypot((a - e) / 2, (dd + b) / 2);
  const ok = q > r && (q - r) / (q + r) > 0.8;
  return ok ? (p: Pt): Pt => [a * p[0] + b * p[1] + c, dd * p[0] + e * p[1] + f] : sim.map;
}

/**
 * The list after a photo. Screens already in the list keep their id, name, size and switch and get their place from the photo; codes in
 * the photo that are not in the list become new screens (named "Screen N", a tall phone unless told otherwise, in the order they lie in the
 * photo from left to right); screens of the list whose code is not in the photo stay in the list marked `found: false`.
 * Nothing found: the list is returned as it was (`found` is 0).
 */
export function screensFromPhoto(detections: readonly Detection[], existing: readonly WallScreen[], opts: { pad?: number; aspect?: number } = {}): PhotoResult {
  const seen = new Set(detections.map((d) => d.code));
  const known = new Set(existing.map((s) => s.code));
  const fresh = [...new Map(detections.filter((d) => !known.has(d.code) && d.code >= 0 && d.code < WALL_COUNT).map((d) => [d.code, d])).values()];
  const cx = (d: Detection) => d.corners.reduce((a, p) => a + p[0], 0) / d.corners.length;
  fresh.sort((a, b) => cx(a) - cx(b));
  const room = Math.max(0, MAX_WALL_SCREENS - existing.length);
  const used = new Set(existing.map((s) => s.id));
  const added: WallScreen[] = [];
  for (const d of fresh.slice(0, room)) {
    let n = existing.length + added.length + 1;
    while (used.has(`s${n}`)) n++;
    used.add(`s${n}`);
    added.push({ id: `s${n}`, name: `Screen ${existing.length + added.length + 1}`, code: d.code, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: PHONE.w, h: PHONE.h, on: true });
  }
  const all = [...existing, ...added];
  const solved = solveWall(detections, all.map((s) => ({ id: s.id, name: s.name, code: s.code, w: s.w, h: s.h })), { pad: opts.pad });
  if (!solved.screens.length) return { screens: [...existing], aspect: opts.aspect ?? DEFAULT_ASPECT, found: 0, added: 0, missing: solved.missing, error: 0 };
  const place = new Map(solved.screens.map((s) => [s.id, s]));
  const oldAspect = opts.aspect ?? DEFAULT_ASPECT;
  const kept = (s: WallScreen) => !place.has(s.id) && s.placed === 'hand' && s.found !== false;
  const carry = all.filter(kept);
  // screens found by BOTH the old layout and this photo tie the old wall space to the new one: kept hand-placed screens go through that fit
  const common = existing.filter((s) => s.found !== false && place.has(s.id));
  const fit = carry.length && common.length
    ? fitPlane(common.flatMap((s) => s.quad.map((p) => toMetric(p, oldAspect))), common.flatMap((s) => place.get(s.id)!.quad.map((p) => toMetric(p, solved.aspect))), common.length >= 3)
    : null;
  const moved = new Map<string, Quad>();
  if (fit) for (const s of carry) moved.set(s.id, s.quad.map((p) => fit(toMetric(p, oldAspect))) as Quad);
  // the new wall box also holds the carried screens (the photo's own box, margin included, stays inside it)
  let x0 = 0, y0 = 0, x1 = solved.aspect, y1 = 1;
  for (const q of moved.values()) for (const p of q) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  const bw = x1 - x0 || 1, bh = y1 - y0 || 1;
  const same = moved.size === 0 || (x0 === 0 && y0 === 0 && x1 === solved.aspect && y1 === 1);
  const toBox = (p: Pt): Pt => (same ? fromMetric(p, solved.aspect) : [(p[0] - x0) / bw, (p[1] - y0) / bh]);
  const reBox = (q: Quad): Quad => (same ? q : (q.map((p) => toBox(toMetric(p, solved.aspect))) as Quad));
  const screens = all.map((s) => {
    const p = place.get(s.id);
    // found in the photo: the photo's place wins over a hand place; not found: a hand-placed screen keeps its place, any other has none
    if (p) {
      const { placed: _hand, check: _check, resized: _resized, ...rest } = s;
      return { ...rest, quad: reBox(p.quad), codeQuad: p.codeQuad ? reBox(p.codeQuad) : undefined, found: undefined };
    }
    if (kept(s)) {
      const mq = moved.get(s.id);
      if (mq) { const quad = mq.map(toBox) as Quad; const { check: _check, ...rest } = s; return { ...rest, quad, codeQuad: codeQuadFromQuad(quad, s.w, s.h) }; }
      return { ...s, check: true as const }; // nothing in common to follow: the person must look at it
    }
    return { ...s, found: false };
  }).map((s) => { const { found, ...rest } = s; return found === false ? { ...rest, found: false } : rest; }) as WallScreen[];
  const aspect = same ? solved.aspect : bw / bh;
  return { screens, aspect, found: solved.screens.length, added: added.length, missing: solved.missing, error: solved.error };
}

/* ------------------------------------------------------------------ */
/* placing a screen by hand                                             */
/* ------------------------------------------------------------------ */

const centreOf = (q: readonly Pt[]): Pt => [q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length];

/** Wall units (metric: x * aspect, y) per CSS pixel of a screen that has a place: the mean of its top and left edge. */
function unitsPerPixel(s: WallScreen, aspect: number): number {
  const m = s.quad.map((p) => toMetric(p, aspect));
  const top = Math.hypot(m[1][0] - m[0][0], m[1][1] - m[0][1]) / s.w;
  const left = Math.hypot(m[3][0] - m[0][0], m[3][1] - m[0][1]) / s.h;
  return (top + left) / 2;
}

/**
 * Screen `id` gets a place by hand: at the wall's centre, its real shape (w : h), unturned. Sized like its neighbours: the median wall
 * units per CSS pixel of the screens that have a place; with none, a quarter of the wall's width (made smaller when that would not
 * fit the wall's height). Marked `placed: 'hand'` and found. An unknown id gives the list back unchanged.
 */
export function placeByHand(list: readonly WallScreen[], id: string, aspect: number): WallScreen[] {
  const target = list.find((s) => s.id === id);
  if (!target) return [...list];
  const ks = list.filter((s) => s.id !== id && s.found !== false).map((s) => unitsPerPixel(s, aspect)).filter((k) => Number.isFinite(k) && k > 0).sort((a, b) => a - b);
  let k: number;
  if (ks.length) k = ks.length % 2 ? ks[(ks.length - 1) / 2] : (ks[ks.length / 2 - 1] + ks[ks.length / 2]) / 2;
  else k = (0.25 * aspect) / target.w;
  // never bigger than the wall itself
  k = Math.min(k, (0.9 * aspect) / target.w, 0.9 / target.h);
  const halfW = (target.w * k) / 2, halfH = (target.h * k) / 2;
  const cx = aspect / 2, cy = 0.5;
  const quad = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([sx, sy]) => fromMetric([cx + sx * halfW, cy + sy * halfH], aspect)) as Quad;
  return list.map((s) => {
    if (s.id !== id) return s;
    const { found: _f, ...rest } = withQuad(s, quad);
    return { ...rest, placed: 'hand' as const };
  });
}

/** The screen moved by (dx, dy) in wall space (0..1 both ways). */
export const moveScreen = (s: WallScreen, dx: number, dy: number): WallScreen => withQuad(s, s.quad.map((p) => [p[0] + dx, p[1] + dy] as Pt) as Quad);

/** The screen turned by `radians` about its centre, as a true turn on the table (the wall's shape `aspect` is accounted for, so the screen keeps its shape). */
export function turnScreen(s: WallScreen, radians: number, aspect: number): WallScreen {
  const m = s.quad.map((p) => toMetric(p, aspect));
  const c = centreOf(m);
  const cs = Math.cos(radians), sn = Math.sin(radians);
  const quad = m.map(([x, y]) => fromMetric([c[0] + (x - c[0]) * cs - (y - c[1]) * sn, c[1] + (x - c[0]) * sn + (y - c[1]) * cs], aspect)) as Quad;
  return withQuad(s, quad);
}

/** The screen made `factor` times as big about its centre, keeping its shape (0.05 to 20 times at most). */
export function sizeScreen(s: WallScreen, factor: number, aspect: number): WallScreen {
  const f = clamp(isNum(factor) ? factor : 1, 0.05, 20);
  const m = s.quad.map((p) => toMetric(p, aspect));
  const c = centreOf(m);
  return withQuad(s, m.map(([x, y]) => fromMetric([c[0] + (x - c[0]) * f, c[1] + (y - c[1]) * f], aspect)) as Quad);
}

/** How far the screen is turned, in radians: the direction of its top edge on the table (0 = unturned, clockwise on screen is positive). */
export function screenTurn(s: WallScreen, aspect: number): number {
  const a = toMetric(s.quad[0], aspect), b = toMetric(s.quad[1], aspect);
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

/** A new screen entry ("Screen N", phone shape, the next free code) placed by hand. A full list is returned as it is. */
export function addBlankScreen(list: readonly WallScreen[], aspect: number): WallScreen[] {
  if (list.length >= MAX_WALL_SCREENS) return [...list];
  const taken = new Set(list.map((s) => s.code));
  let code = 0;
  while (code < WALL_COUNT && taken.has(code)) code++;
  if (code >= WALL_COUNT) return [...list];
  const id = nextScreenId(list);
  let n = list.length + 1;
  const names = new Set(list.map((s) => s.name));
  while (names.has(`Screen ${n}`)) n++;
  const entry: WallScreen = { id, name: `Screen ${n}`, code, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: PHONE.w, h: PHONE.h, on: true, found: false };
  return placeByHand([...list, entry], id, aspect);
}

/** A turn (radians) snapped to 0 / 90 / 180 / 270 degrees when it is within `within` degrees of one (default 4); else as it is. */
export function snapTurn(radians: number, within = 4): number {
  const q = Math.PI / 2;
  const near = Math.round(radians / q) * q + 0; // + 0: no negative zero
  return Math.abs(radians - near) <= (within * Math.PI) / 180 ? near : radians;
}
