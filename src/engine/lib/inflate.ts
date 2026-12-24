/**
 * Inflated letters, the CPU side: one 2D signed distance field per letter (negative inside, in tile units), and where the letters stand.
 * The shader (inflate-wgsl.ts) inflates each field into a balloon. Fields are pure functions of the letter, so they are kept in a small memo.
 */
import { BALLOON_STROKE, balloonGlyph } from './balloon-font';

/** Letter units covered by one tile, and its texels. The tile is centred at (letter centre, TILE_Y). */
export const TILE = 200;
export const TILE_RES = 176;
export const TILE_Y = 40;
export const MAX_LETTERS = 24;

export interface Field {
  /** TILE_RES x TILE_RES distances in tile units (a share of the tile's width) */
  sdf: Float32Array;
  /** tube radius, tile units */
  r: number;
  /** half width and half height of the inside around the letter's centre (x 0, y 50 units), tile units */
  box: [number, number];
}

function boxBlur(src: Float32Array, n: number, rad: number, passes: number): Float32Array {
  const a = Float32Array.from(src);
  const t = new Float32Array(n * n);
  const span = rad * 2 + 1;
  const c = (i: number) => (i < 0 ? 0 : i >= n ? n - 1 : i);
  for (let p = 0; p < passes; p++) {
    for (const [from, to, major, minor] of [[a, t, n, 1], [t, a, 1, n]] as [Float32Array, Float32Array, number, number][]) {
      for (let l = 0; l < n; l++) {
        let sum = 0;
        for (let k = -rad; k <= rad; k++) sum += from[l * major + c(k) * minor];
        for (let k = 0; k < n; k++) {
          to[l * major + k * minor] = sum / span;
          sum += from[l * major + c(k + rad + 1) * minor] - from[l * major + c(k - rad) * minor];
        }
      }
    }
  }
  return a;
}

/** Mirrors show every kink: soften a little everywhere, a lot deep inside (where strokes join). */
function soften(sdf: Float32Array, n: number, r: number): void {
  const soft = boxBlur(sdf, n, 1, 2);
  const deep = boxBlur(sdf, n, Math.max(2, Math.round((n * 6) / 160)), 3);
  for (let i = 0; i < sdf.length; i++) {
    const t = Math.min(1, Math.max(0, -soft[i] / (r * 0.7)));
    sdf[i] = soft[i] + (deep[i] - soft[i]) * t * t * (3 - 2 * t);
  }
}

function boxOf(sdf: Float32Array, n: number, cx: number, cy: number): [number, number] {
  let x0 = n, x1 = 0, y0 = n, y1 = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (sdf[y * n + x] > 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return [0.01, 0.01];
  return [Math.max(cx - x0, x1 + 1 - cx) / n, Math.max(cy - y0, y1 + 1 - cy) / n];
}

const centreRow = (): number => ((50 - TILE_Y) / TILE + 0.5) * TILE_RES;

const memo = new Map<string, Field>();
function remember(key: string, make: () => Field): Field {
  let f = memo.get(key);
  if (!f) {
    f = make();
    if (memo.size >= 96) memo.delete(memo.keys().next().value as string);
    memo.set(key, f);
  }
  return f;
}

/** A letter of the built-in round lettering: the exact distance to its stroked centre lines, then softened. `thick` scales the stroke. */
export function strokeField(ch: string, thick: number): Field | null {
  const glyph = balloonGlyph(ch);
  if (!glyph) return null;
  return remember(`s|${ch}|${thick.toFixed(3)}`, () => {
    const n = TILE_RES;
    const unit = TILE / n;
    const sdf = new Float32Array(n * n).fill(TILE);
    for (const stroke of glyph.strokes) {
      const half = (stroke.width / 2) * thick;
      for (const [ax, ay, bx, by] of stroke.segs) {
        const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
        for (let j = 0; j < n; j++) {
          const py = (j + 0.5) * unit + TILE_Y - TILE / 2;
          for (let i = 0; i < n; i++) {
            const px = (i + 0.5) * unit + glyph.w / 2 - TILE / 2;
            const h = len > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
            const ex = px - ax - dx * h, ey = py - ay - dy * h;
            const d = Math.sqrt(ex * ex + ey * ey) - half;
            if (d < sdf[j * n + i]) sdf[j * n + i] = d;
          }
        }
      }
    }
    for (let i = 0; i < sdf.length; i++) sdf[i] /= TILE;
    const r = ((BALLOON_STROKE / 2) * thick) / TILE;
    const box = boxOf(sdf, n, n / 2, centreRow());
    soften(sdf, n, r);
    return { sdf, r, box };
  });
}

// ---------- letters drawn by a font (bitmaps) ----------
const INF = 1e12;
function edt(g: Float64Array, n: number): void {
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const one = (off: number, step: number) => {
    for (let q = 0; q < n; q++) f[q] = g[off + q * step];
    let k = 0;
    v[0] = 0;
    z[0] = -1e20;
    z[1] = 1e20;
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      }
      v[++k] = q;
      z[k] = s;
      z[k + 1] = 1e20;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
    for (let q = 0; q < n; q++) g[off + q * step] = d[q];
  };
  for (let x = 0; x < n; x++) one(x, n);
  for (let y = 0; y < n; y++) one(y * n, 1);
}

/**
 * A letter from a rasterised font: `bmp` (white with alpha) placed so that its column `bx` and row `by` land on the letter's centre
 * (x 0, y 50 units), `perUnit` bitmap pixels per letter unit. `grow` fattens thin fonts, in letter units.
 */
export function bitmapField(key: string, bmp: { data: Uint8ClampedArray; width: number; height: number }, bx: number, by: number, perUnit: number, grow: number): Field {
  return remember(`b|${key}|${grow.toFixed(2)}`, () => {
    const n = TILE_RES;
    const big = n * 2;
    const gIn = new Float64Array(big * big), gOut = new Float64Array(big * big);
    const unit = TILE / big;
    const alpha = (x: number, y: number) => (x < 0 || y < 0 || x >= bmp.width || y >= bmp.height ? 0 : bmp.data[(y * bmp.width + x) * 4 + 3]);
    for (let j = 0; j < big; j++) {
      const sy = by + ((j + 0.5) * unit + TILE_Y - TILE / 2 - 50) * perUnit - 0.5;
      const y0 = Math.floor(sy), fy = sy - y0;
      for (let i = 0; i < big; i++) {
        const sx = bx + ((i + 0.5) * unit - TILE / 2) * perUnit - 0.5;
        const x0 = Math.floor(sx), fx = sx - x0;
        const a = (alpha(x0, y0) * (1 - fx) + alpha(x0 + 1, y0) * fx) * (1 - fy) + (alpha(x0, y0 + 1) * (1 - fx) + alpha(x0 + 1, y0 + 1) * fx) * fy;
        const inside = a > 127;
        gIn[j * big + i] = inside ? INF : 0;
        gOut[j * big + i] = inside ? 0 : INF;
      }
    }
    const sdf = downDistances(gIn, gOut, n, grow / TILE);
    let deepest = 0;
    for (const v of sdf) deepest = Math.min(deepest, v);
    // the tube radius is the half stroke width of the font, within what a balloon can be
    const r = Math.min(0.1, Math.max(0.025, -deepest * 0.85));
    const box = boxOf(sdf, n, n / 2, centreRow());
    soften(sdf, n, r);
    return { sdf, r, box };
  });
}

/** A shape given as inside/outside texels (twice the field's resolution), centred in the tile. `r` is the tube radius, tile units. */
export function coverageField(key: string, draw: (n: number) => Uint8Array, r: number): Field {
  return remember(key, () => {
    const n = TILE_RES;
    const big = n * 2;
    const inside = draw(big);
    const gIn = new Float64Array(big * big), gOut = new Float64Array(big * big);
    for (let i = 0; i < inside.length; i++) {
      gIn[i] = inside[i] ? INF : 0;
      gOut[i] = inside[i] ? 0 : INF;
    }
    const sdf = downDistances(gIn, gOut, n, 0);
    const box = boxOf(sdf, n, n / 2, n / 2);
    soften(sdf, n, r);
    return { sdf, r, box };
  });
}

/** Distances in tile units at n x n from seed grids at 2n x 2n, `grow` fattening (tile units). */
function downDistances(gIn: Float64Array, gOut: Float64Array, n: number, grow: number): Float32Array {
  const big = n * 2;
  edt(gIn, big);
  edt(gOut, big);
  const sdf = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let s = 0;
      for (let j = 0; j < 2; j++) {
        for (let i = 0; i < 2; i++) {
          const k = (y * 2 + j) * big + x * 2 + i;
          s += gOut[k] > 0 ? Math.min(big, Math.sqrt(gOut[k])) - 0.5 : 0.5 - Math.min(big, Math.sqrt(gIn[k]));
        }
      }
      sdf[y * n + x] = s / 4 / big - grow;
    }
  }
  return sdf;
}

// ---------- layout ----------
export interface LetterSpec {
  /** advance width in letter units, including the stroke */
  adv: number;
  field: Field;
  /** has a mark above the capital (an accent): its line needs more room */
  tall?: boolean;
  /** identifies the field (letters that look alike share a tile) */
  id: string;
}

export interface Placed {
  x: number;
  y: number;
  /** world size of the tile */
  size: number;
  rz: number;
  letter: LetterSpec;
  row: number;
}

export interface Arrangement {
  letters: Placed[];
  floor: number;
  /** half width of the text, world units */
  halfWidth: number;
  /** letter unit in world units */
  unit: number;
}

/** Space between words, letter units. */
const SPACE = 46;
const LINE = 100 + BALLOON_STROKE + 24;

/**
 * Where the letters stand, in world units (the frame shows about 5.7 x 3.55 when it is wide, 2.75 x 4.7 when it is tall). `lines` holds
 * null for a space. A tall frame breaks a short single line into a diagonal stack or pairs.
 */
export function arrange(lines: (LetterSpec | null)[][], portrait: boolean): Arrangement {
  let rows = lines.filter((l) => l.some(Boolean));
  if (portrait && rows.length === 1) {
    const all = rows[0];
    const n = all.filter(Boolean).length;
    const spaces = all.some((l) => !l);
    if (spaces) {
      const words: LetterSpec[][] = [[]];
      for (const l of all) {
        if (l) words[words.length - 1].push(l);
        else if (words[words.length - 1].length) words.push([]);
      }
      rows = words.filter((w) => w.length);
    } else if (n > 1) {
      const per = n <= 3 ? 1 : n <= 8 ? 2 : 3;
      const letters = all as LetterSpec[];
      rows = [];
      for (let i = 0; i < letters.length; i += per) rows.push(letters.slice(i, i + per));
    }
  }
  const total = letterCount(rows);
  const gap = total > 4 ? 5 : 7;
  const widths = rows.map((row) => row.reduce((s, l) => s + (l ? l.adv : SPACE), 0) + gap * Math.max(0, row.length - 1));
  const widest = Math.max(1, ...widths);
  const stack = rows.length;
  const tall = 100 + BALLOON_STROKE;
  const pitch = LINE + (rows.some((row, r) => r > 0 && row.some((l) => l?.tall)) ? 34 : 0);
  const unit = portrait
    ? Math.min(2.5 / Math.max(widest, 1), 4.1 / (stack * pitch), 1.55 / tall)
    : Math.min(5.15 / widest, (stack > 1 ? 2.7 / (stack * pitch) : 1.66 / tall));
  const out: Placed[] = [];
  let index = 0;
  rows.forEach((row, r) => {
    const shift = portrait && stack > 1 ? (r % 2 ? 0.14 : -0.14) * (row.length < 2 ? 2.6 : 1) : 0;
    let x = -widths[r] / 2;
    const y = ((stack - 1) / 2 - r) * pitch * unit;
    for (const l of row) {
      if (!l) {
        x += SPACE + gap;
        continue;
      }
      const odd = index % 2 === 1;
      out.push({
        letter: l,
        row: r,
        x: (x + l.adv / 2) * unit + shift,
        y: y + (odd ? -0.045 : 0.045) * Math.min(1, unit / 0.012),
        size: TILE * unit,
        rz: (odd ? -1 : 1) * 0.07 * (index === 1 && total === 3 ? 0.6 : 1),
      });
      index++;
      x += l.adv + gap;
    }
  });
  const halfWidth = Math.max(0.2, ...out.map((p) => Math.abs(p.x) + p.letter.field.box[0] * p.size));
  const floor = -((stack - 1) / 2) * pitch * unit - (tall / 2) * unit - (portrait ? 0.24 : 0.3);
  return { letters: out, floor, halfWidth, unit };
}

const letterCount = (rows: (LetterSpec | null)[][]): number => rows.reduce((s, r) => s + r.filter(Boolean).length, 0);

export const balloonAdvance = (w: number, thick: number): number => w + BALLOON_STROKE * thick;

/**
 * One word the way a poster sets it: a row when the picture is wide; when it is tall, up to three letters stacked on a diagonal and
 * more in rows of two. Words with spaces go to `arrange`.
 */
export function arrangeWord(letters: LetterSpec[], tall: boolean): Arrangement {
  const n = letters.length;
  const height = 100 + BALLOON_STROKE;
  const adv = letters.map((l) => l.adv);
  const out: Placed[] = [];
  const put = (i: number, x: number, y: number, u: number, rz: number, row: number) => out.push({ letter: letters[i], x, y, size: TILE * u, rz, row });
  let floor: number, unit: number;
  if (!tall) {
    const gap = n > 4 ? -3 : 3;
    const total = adv.reduce((a, b) => a + b, 0) + gap * (n - 1);
    unit = Math.min(5.15 / total, 1.66 / height);
    let x = -total / 2;
    for (let i = 0; i < n; i++) {
      put(i, (x + adv[i] / 2) * unit, i % 2 ? -0.05 : 0.05, unit, (i % 2 ? -1 : 1) * 0.07 * (i === 1 && n === 3 ? 0.6 : 1), 0);
      x += adv[i] + gap;
    }
    floor = -(height / 2) * unit - 0.3;
  } else if (n <= 3) {
    unit = 1.55 / height;
    const xs = n === 3 ? [-0.47, 0.42, -0.3] : n === 2 ? [-0.4, 0.4] : [0];
    const rz = [0.16, -0.11, 0.1];
    for (let i = 0; i < n; i++) put(i, xs[i], ((n - 1) / 2 - i) * 1.47, unit, rz[i], i);
    floor = (-(n - 1) / 2) * 1.47 - 0.94;
  } else {
    const rows = Math.ceil(n / 2);
    unit = Math.min((rows > 2 ? 1.27 : 1.5) / height, 2.55 / 250, 4.1 / (rows * height * 1.04));
    const rh = height * unit * 1.04;
    for (let r = 0; r < rows; r++) {
      const a = r * 2;
      const pair = adv.slice(a, a + 2);
      const wide = pair.reduce((s, v) => s + v, 0);
      const shift = r % 2 ? 0.12 : -0.12;
      let x = -wide / 2;
      pair.forEach((w, j) => {
        put(a + j, (x + w / 2) * unit + shift, ((rows - 1) / 2 - r) * rh, unit, (r + j) % 2 ? -0.09 : 0.09, r);
        x += w;
      });
    }
    floor = (-(rows - 1) / 2) * rh - rh / 2 - 0.2;
  }
  const halfWidth = Math.max(0.2, ...out.map((p) => Math.abs(p.x) + p.letter.field.box[0] * p.size));
  return { letters: out, floor, halfWidth, unit };
}
