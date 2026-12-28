/**
 * Picture points pushed in depth (To Points with a Depth picture wired). Seen straight from the front they are still the picture; from the
 * side they are a relief. A depth picture only knows what the camera saw, so turning it opens holes; two fills close them:
 *  - sides: points between neighbours that are far apart in depth (object edges and steep slopes);
 *  - behind: the background carries on a little way under the things in front of it, coloured by mirroring the background beside them.
 * Pure (no GPU): reads plain RGBA8 pixels.
 */
import { makePoints, PICTURE_WIDTH } from './points';
import type { PointsValue } from '../types';

export type DepthFill = 'both' | 'sides' | 'behind' | 'off';

export interface DepthLiftOptions {
  /** How far near sits from far, as a part of the picture's width. */
  amount: number;
  /** True when black means near. */
  invert: boolean;
  fill: DepthFill;
}

export interface DepthPixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A difference in depth (0..1) between neighbours that counts as the edge of a thing, not a slope. */
const EDGE = 0.06;
/** How far behind a thing the background carries on, as a part of the points across. */
const REACH = 0.35;
/** How thick a thing's side is, as a part of the whole depth: the rest of the way to the background stays open (it is not a tube). */
const THICKNESS = 0.12;
/** Dots are a little bigger in depth, so a turned surface does not show pin holes. */
const GROW = 1.8;
/** Steps of depth the background fill goes through, far to near. */
const BANDS = 8;
/** Most points a side gets between two neighbours. */
const MAX_SIDE_STEPS = 48;
/** Most points the fills add, as a multiple of the picture's own points. */
const MAX_EXTRA = 2;
/** Sides are a little darker so they read as sides. */
const SIDE_SHADE = 0.85;

/** Depth 0..1 (1 = near) at a picture position 0..1. */
function depthAt(d: DepthPixels, u: number, v: number, invert: boolean): number {
  const x = Math.min(d.width - 1, Math.max(0, Math.floor(u * d.width)));
  const y = Math.min(d.height - 1, Math.max(0, Math.floor(v * d.height)));
  const g = d.data[(y * d.width + x) * 4] / 255;
  return invert ? 1 - g : g;
}

/**
 * The soft ramp a depth model puts on an object's edge would leave points floating half way between the object and the background:
 * where the neighbourhood spans an edge, each cell takes whichever side it is closer to.
 */
function sharpen(grid: Float32Array, cols: number, rows: number): Float32Array {
  const out = grid.slice();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      if (Number.isNaN(grid[k])) continue;
      let lo = grid[k];
      let hi = grid[k];
      for (let y = Math.max(0, r - 2); y <= Math.min(rows - 1, r + 2); y++) {
        for (let x = Math.max(0, c - 2); x <= Math.min(cols - 1, c + 2); x++) {
          const g = grid[y * cols + x];
          if (g < lo) lo = g;
          else if (g > hi) hi = g;
        }
      }
      // only a real jump, not a long slope: the middle of the neighbourhood must be thinly populated
      if (hi - lo > EDGE * 2) out[k] = grid[k] - lo < hi - grid[k] ? lo : hi;
    }
  }
  return out;
}

/** Picture points (from `pointsFromPixels`) moved into depth, with the gaps filled. `all` = the points are a full grid, so they can be filled. */
export function liftByDepth(pts: PointsValue, depth: DepthPixels, o: DepthLiftOptions, all: boolean): PointsValue {
  const n = pts.count;
  const from = pts.from;
  const uv = pts.attrs.uv?.data;
  if (!n || !from || from.kind !== 'picture' || !uv) return pts;
  const unit = PICTURE_WIDTH / from.width;
  const st = Math.max(1, from.step);
  const cols = Math.ceil(from.width / st);
  const rows = Math.ceil(from.height / st);
  const zRange = o.amount * PICTURE_WIDTH;
  const zOf = (d: number) => (0.5 - d) * zRange; // the camera looks along +z: near is smaller

  const P = pts.P.slice();
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = depthAt(depth, uv[i * 2], uv[i * 2 + 1], o.invert);

  // the grid of points: cell -> point, and the cell depths
  const cell = new Int32Array(cols * rows).fill(-1);
  if (all) {
    for (let i = 0; i < n; i++) {
      const c = Math.min(cols - 1, Math.floor((uv[i * 2] * from.width) / st));
      const r = Math.min(rows - 1, Math.floor((uv[i * 2 + 1] * from.height) / st));
      cell[r * cols + c] = i;
    }
    const soft = new Float32Array(cols * rows).fill(NaN);
    for (let k = 0; k < cell.length; k++) if (cell[k] >= 0) soft[k] = d[cell[k]];
    // twice: an edge ramp a few points wide ends up wholly on one side or the other
    const grid = sharpen(sharpen(soft, cols, rows), cols, rows);
    for (let k = 0; k < cell.length; k++) if (cell[k] >= 0) d[cell[k]] = grid[k];
  }
  for (let i = 0; i < n; i++) P[i * 3 + 2] = zOf(d[i]);

  const Cd = pts.attrs.Cd.data;
  const size = pts.attrs.size.data;
  const addP: number[] = [];
  const addCd: number[] = [];
  const addUv: number[] = [];
  const addSize: number[] = [];
  const room = n * MAX_EXTRA;
  const add = (x: number, y: number, z: number, r: number, g: number, b: number, a: number, u: number, v: number, s: number) => {
    if (addSize.length >= room) return;
    addP.push(x, y, z);
    addCd.push(r, g, b, a);
    addUv.push(u, v);
    addSize.push(s);
  };

  if (all && zRange > 0 && (o.fill === 'both' || o.fill === 'behind')) behind();
  if (all && zRange > 0 && (o.fill === 'both' || o.fill === 'sides')) sides();

  function sides(): void {
    const gap = st * unit;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = cell[r * cols + c];
        if (i < 0) continue;
        for (const j of [c + 1 < cols ? cell[r * cols + c + 1] : -1, r + 1 < rows ? cell[(r + 1) * cols + c] : -1]) {
          if (j < 0) continue;
          const dz = Math.abs(P[i * 3 + 2] - P[j * 3 + 2]);
          if (dz <= gap * 1.5) continue;
          const edge = Math.abs(d[i] - d[j]) > EDGE;
          const near = d[i] >= d[j] ? i : j;
          // a slope is closed all the way; the side of a thing only goes back as far as the thing is thick
          const span = edge ? Math.min(1, (zRange * THICKNESS) / dz) : 1;
          const steps = Math.min(MAX_SIDE_STEPS, Math.ceil((dz * span) / gap) - (span < 1 ? 0 : 1));
          for (let s = 1; s <= steps; s++) {
            const k = span < 1 ? (s / steps) * span : s / (steps + 1);
            // from the near point toward the far one
            const t = near === i ? k : 1 - k;
            const mix = (a: number, b: number) => a + (b - a) * t;
            // the side of a thing has the thing's colour; a slope blends from one point to the other
            const col = (ch: number) => (edge ? Cd[near * 4 + ch] * SIDE_SHADE : mix(Cd[i * 4 + ch], Cd[j * 4 + ch]));
            add(
              mix(P[i * 3], P[j * 3]), mix(P[i * 3 + 1], P[j * 3 + 1]), mix(P[i * 3 + 2], P[j * 3 + 2]),
              col(0), col(1), col(2), Cd[near * 4 + 3],
              uv![near * 2], uv![near * 2 + 1], size[near] * GROW,
            );
          }
        }
      }
    }
  }

  function behind(): void {
    const reach = Math.max(2, Math.round(cols * REACH));
    // for each cell under a thing: the background cell it continues from (grown outward from the edges)
    const source = new Int32Array(cols * rows).fill(-1);
    // edge cells by how far their background is: the farthest goes first, so a step inside a thing cannot claim what the wall behind should
    const seeds: [number, number][][] = Array.from({ length: BANDS }, () => []);
    const around = (k: number): number[] => {
      const c = k % cols;
      const r = (k - c) / cols;
      return [c > 0 ? k - 1 : -1, c + 1 < cols ? k + 1 : -1, r > 0 ? k - cols : -1, r + 1 < rows ? k + cols : -1];
    };
    const inFront = (k: number, src: number) => cell[k] >= 0 && d[cell[k]] - d[cell[src]] > EDGE;
    for (let k = 0; k < cell.length; k++) {
      if (cell[k] < 0) continue;
      for (const m of around(k)) {
        if (m >= 0 && inFront(m, k)) seeds[Math.min(BANDS - 1, Math.floor(d[cell[k]] * BANDS))].push([m, k]);
      }
    }
    const painted = new Float32Array(cols * rows * 4);
    for (const band of seeds) {
    let front: number[] = [];
    for (const [m, k] of band) {
      if (source[m] >= 0) continue;
      source[m] = k;
      front.push(m);
    }
      for (let step = 1; step <= reach && front.length; step++) {
        const next: number[] = [];
        for (const k of front) {
          const src = source[k];
          const c = k % cols;
          const r = (k - c) / cols;
          const sc = src % cols;
          const sr = (src - sc) / cols;
          // mirror across the edge so the texture of the background goes on; where the mirror is not background, smear what is beside it
          const mc = 2 * sc - c;
          const mr = 2 * sr - r;
          const m = mc >= 0 && mc < cols && mr >= 0 && mr < rows ? mr * cols + mc : -1;
          if (m >= 0 && cell[m] >= 0 && Math.abs(d[cell[m]] - d[cell[src]]) <= EDGE) {
            painted.set(Cd.subarray(cell[m] * 4, cell[m] * 4 + 4), k * 4);
          } else {
            let count = 0;
            const sum = [0, 0, 0, 0];
            for (const b of around(k)) {
              if (b < 0) continue;
              // painted earlier, or the background itself
              const from = painted[b * 4 + 3] > 0 ? painted : cell[b] >= 0 && !inFront(b, src) ? Cd : null;
              if (!from) continue;
              const at = from === painted ? b * 4 : cell[b] * 4;
              for (let ch = 0; ch < 4; ch++) sum[ch] += from[at + ch];
              count++;
            }
            for (let ch = 0; ch < 4; ch++) painted[k * 4 + ch] = count ? sum[ch] / count : Cd[cell[src] * 4 + ch];
          }
          const i = cell[k];
          add(P[i * 3], P[i * 3 + 1], zOf(d[cell[src]]), painted[k * 4], painted[k * 4 + 1], painted[k * 4 + 2], painted[k * 4 + 3], uv![cell[src] * 2], uv![cell[src] * 2 + 1], size[i] * GROW);
          for (const to of around(k)) {
            if (to >= 0 && source[to] < 0 && inFront(to, src)) {
              source[to] = src;
              next.push(to);
            }
          }
        }
        front = next;
      }
    }
  }

  const total = n + addSize.length;
  // the fills go first: a picture rebuilt from the points lets later points cover earlier ones
  const join = (a: number[], b: Float32Array) => {
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  const attrs: PointsValue['attrs'] = {
    Cd: { size: 4, data: join(addCd, Cd.subarray(0, n * 4)) },
    size: { size: 1, data: join(addSize, size.slice(0, n).map((v) => v * GROW)) },
    uv: { size: 2, data: join(addUv, uv.subarray(0, n * 2)) },
  };
  // N (edge points only, so never filled)
  if (pts.attrs.N && total === n) attrs.N = pts.attrs.N;
  // still `from` the picture, so Draw Points keeps looking straight at it (no zoom that follows the depth)
  return makePoints(join(addP, P.subarray(0, n * 3)), attrs, { from });
}
