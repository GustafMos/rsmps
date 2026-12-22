/**
 * Where the copies of Model Array stand (pure, deterministic by seed): a row, a grid, a ring, a scatter or a list, then the variety of each
 * copy, then (with a surface) the drop onto the ground.
 */
import { mulberry32 } from './prng';
import { mul4 } from './path-copies';
import { IDENTITY4, translation, turn4 } from './place-parts';
import type { Ground } from './surface-height';
import type { Vec3 } from '../types';

export const MAX_ARRAY_COPIES = 20_000;

export interface ArrayParams {
  layout: string;
  count: number;
  gridX: number; gridY: number; gridZ: number;
  spacingX: number; spacingY: number; spacingZ: number;
  radius: number; startAngle: number; endAngle: number; faceOutward: boolean;
  areaWidth: number; areaDepth: number; minDistance: number;
  list: string;
  turnVariety: number; sizeVariety: number; colorVariety: number;
  /** Stretches copies along their own up axis (absent = 0). */
  heightVariety?: number;
  seed: number;
  order: string;
  lean: number; steepest: number; lowest: number; highest: number; sink: number;
  /** Stop after this many copies (0 / absent = all). */
  keep?: number;
}

export interface Spot {
  pos: Vec3;
  /** Degrees about the upright. */
  turn: number;
  size: number;
  /** Degrees about x and z too, for a listed copy that is tipped. */
  tip?: [number, number];
}

/** The rows of the List layout: [x, y, z, turn, size], the last two optional; turn may be [x, y, z] degrees. Null when the text is not such a list. */
export function parseList(text: string): Spot[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const out: Spot[] = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 3 || r.length > 5) return null;
    const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
    const tipped = Array.isArray(r[3]) && r[3].length === 3 && r[3].every(number) ? (r[3] as number[]) : null;
    if (!r.every((v, i) => number(v) || (i === 3 && !!tipped))) return null;
    out.push({ pos: [r[0], r[1], r[2]], turn: tipped ? tipped[1] : (r[3] ?? 0), size: r[4] ?? 1, ...(tipped ? { tip: [tipped[0], tipped[2]] as [number, number] } : {}) });
  }
  return out;
}

const int = (v: number) => Math.max(1, Math.round(v));
const rng = (seed: number, i: number) => mulberry32((Math.round(seed) * 1_000_003 + i) >>> 0);
/** The height's own numbers, so Height variety never reshuffles the others. */
const heightRng = (seed: number, i: number) => mulberry32(((Math.round(seed) * 1_000_003 + i) ^ 0x5f356495) >>> 0);

/** The places of a layout, before variety and the surface. At most `max`. */
export function layoutSpots(p: ArrayParams, max = MAX_ARRAY_COPIES): Spot[] {
  const at = (x: number, y: number, z: number, turn = 0, size = 1): Spot => ({ pos: [x, y, z], turn, size });
  if (p.layout === 'list') return (parseList(p.list) ?? []).slice(0, max);
  const n = Math.min(max, int(p.count));
  if (p.layout === 'grid') {
    const nx = int(p.gridX), ny = int(p.gridY), nz = int(p.gridZ);
    const out: Spot[] = [];
    for (let y = 0; y < ny && out.length < max; y++) {
      for (let z = 0; z < nz && out.length < max; z++) {
        for (let x = 0; x < nx && out.length < max; x++) out.push(at((x - (nx - 1) / 2) * p.spacingX, y * p.spacingY, (z - (nz - 1) / 2) * p.spacingZ));
      }
    }
    return out;
  }
  if (p.layout === 'ring') {
    const span = p.endAngle - p.startAngle;
    // a full circle must not put the last copy on the first
    const step = Math.abs(span) >= 360 ? span / n : span / Math.max(1, n - 1);
    return Array.from({ length: n }, (_, i) => {
      const a = p.startAngle + i * step;
      const r = (a * Math.PI) / 180;
      return at(p.radius * Math.sin(r), 0, p.radius * Math.cos(r), p.faceOutward ? a : 0);
    });
  }
  if (p.layout === 'scatter') {
    const rand = rng(p.seed, -1);
    const d = Math.max(0, p.minDistance);
    const taken = new Map<string, Spot[]>();
    const out: Spot[] = [];
    for (let tries = 0; out.length < n && tries < n * 30; tries++) {
      const x = (rand() - 0.5) * p.areaWidth, z = (rand() - 0.5) * p.areaDepth;
      if (d > 0) {
        const cx = Math.floor(x / d), cz = Math.floor(z / d);
        let free = true;
        for (let i = -1; i <= 1 && free; i++) {
          for (let k = -1; k <= 1 && free; k++) free = !(taken.get(`${cx + i},${cz + k}`) ?? []).some((s) => Math.hypot(s.pos[0] - x, s.pos[2] - z) < d);
        }
        if (!free) continue;
        const key = `${cx},${cz}`;
        const list = taken.get(key) ?? [];
        list.push(at(x, 0, z));
        taken.set(key, list);
      }
      out.push(at(x, 0, z));
    }
    return out;
  }
  return Array.from({ length: n }, (_, i) => at((i - (n - 1) / 2) * p.spacingX, 0, 0));
}

export interface Copy {
  /** Which of the shapes. */
  shape: number;
  /** Scene transform for the shape, column-major 4x4. */
  matrix: number[];
  /** Colour multiply, or null when Color variety is 0. */
  vary: Vec3 | null;
  /** The number of its place in the layout (stays when a neighbour is left out). */
  spot: number;
}

export interface ShapeBox { min: Vec3; max: Vec3 }

/** Turn that carries +y toward `n` by the fraction `amount`, as a column-major 4x4. */
function leanMatrix(n: Vec3, amount: number): number[] {
  const s = Math.hypot(n[0], n[2]);
  if (amount <= 0 || s < 1e-9) return [...IDENTITY4];
  const a = Math.atan2(s, n[1]) * amount;
  const [x, z] = [n[2] / s, -n[0] / s]; // the axis: up x n
  const c = Math.cos(a), sn = Math.sin(a), k = 1 - c;
  return [c + x * x * k, z * sn, x * z * k, 0, -z * sn, c, x * sn, 0, x * z * k, -x * sn, c + z * z * k, 0, 0, 0, 0, 1];
}

/**
 * Every copy: its shape, its transform and its tint. Each copy's random numbers depend only on the seed and its number, so turning one
 * variety up (or a copy falling off the surface) does not reshuffle the others. `ground` = the surface's highest point under a spot.
 */
export function placeCopies(p: ArrayParams, boxes: readonly ShapeBox[], ground: ((x: number, z: number) => Ground | null) | null, max = MAX_ARRAY_COPIES): Copy[] {
  const out: Copy[] = [];
  if (!boxes.length) return out;
  const steep = Math.cos((Math.min(90, Math.max(0, p.steepest)) * Math.PI) / 180) - 1e-6;
  layoutSpots(p, max).forEach((spot, i) => {
    if (p.keep && out.length >= p.keep) return;
    const r = rng(p.seed, i);
    const [pick, turn, size, light, red, green, blue] = [r(), r(), r(), r(), r(), r(), r()];
    const shape = boxes.length === 1 ? 0 : p.order === 'random' ? Math.min(boxes.length - 1, Math.floor(pick * boxes.length)) : i % boxes.length;
    const box = boxes[shape];
    const base: Vec3 = [(box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2];
    const s = Math.max(0.01, spot.size * (1 + (size * 2 - 1) * p.sizeVariety * 0.6));
    const yaw = spot.turn + (turn * 2 - 1) * p.turnVariety * 180;
    // -35% to +60% at 1, half of the copies lower and half taller
    const h = heightRng(p.seed, i)() * 2 - 1;
    const tall = 1 + (p.heightVariety ?? 0) * h * (h < 0 ? 0.35 : 0.6);
    let to: Vec3 = [spot.pos[0], spot.pos[1] + base[1], spot.pos[2]];
    let lean = [...IDENTITY4];
    if (ground) {
      const g = ground(spot.pos[0], spot.pos[2]);
      if (!g || g.normal[1] < steep || g.y < p.lowest || g.y > p.highest) return;
      to = [spot.pos[0], g.y - p.sink, spot.pos[2]];
      lean = leanMatrix(g.normal, p.lean);
    }
    const matrix = [translation(to), lean, turn4(spot.tip?.[0] ?? 0, yaw, spot.tip?.[1] ?? 0), [s, 0, 0, 0, 0, s * tall, 0, 0, 0, 0, s, 0, 0, 0, 0, 1], translation([-base[0], -base[1], -base[2]])].reduce<number[]>((a, b) => mul4(a, b), [...IDENTITY4]);
    const v = p.colorVariety;
    const bright = 1 + (light - 0.5) * v * 0.8;
    const vary: Vec3 | null = v > 0 ? [red, green, blue].map((h) => Math.max(0, bright * (1 + (h - 0.5) * v * 0.6))) as Vec3 : null;
    out.push({ shape, matrix, vary, spot: i });
  });
  return out;
}
