/**
 * Solid things in the gas ("Things in the fire"): turns the 3D models wired into Smoke & Fire 3D `things` into a grid of solid cells.
 *
 * `solidGrid(model, geo)` returns one float per cell of the gas box (index = i + nx * (j + ny * k), 1 = solid, 0 = air), or null when the model
 * touches no cell. For every part (a Liquid 3D / smoke volume / catcher part is skipped) the lightest `lod` mesh is moved by the part's
 * `matrix` and every triangle marks the cells it touches (sampled at half-cell spacing by splitting it until it is small, parts of it outside
 * the box are dropped early; at most MAX_TRIANGLES triangles, thinned evenly). Then a flood fill from the box faces marks what the outside air
 * reaches; a cell that is neither marked nor reached is the inside of a closed shape, so it is solid too. An open sheet stays a shell.
 *
 * Moving things do not drag the air (they only act as walls); thin meshes can leak. The result is kept per model value and box, so a
 * thing that does not move costs nothing after the first frame.
 */
import type { ModelPart, ModelValue, ProcessCtx } from '../../types';
import type { GasGeo } from './looks';

export const MAX_TRIANGLES = 20000;
/** How many wires of the "Things in the fire" input are read. */
export const MAX_THING_WIRES = 8;

type Box = Pick<GasGeo, 'nx' | 'ny' | 'nz' | 'cell' | 'lo'>;

const memo = new WeakMap<ModelValue, Map<string, Float32Array | null>>();
const boxKey = (g: Box): string => `${g.nx}x${g.ny}x${g.nz}|${g.cell}|${g.lo.join(',')}`;

/** Parts that have real triangles and take part in the air's flow. */
const usable = (p: ModelPart): boolean => !p.volume && !p.liquid && !p.light && !p.catcher && !!p.mesh;

function markPart(part: ModelPart, g: Box, marks: Uint8Array): boolean {
  const mesh = part.lod && part.lod.length ? part.lod[part.lod.length - 1] : part.mesh;
  const pos = mesh.positions;
  const idx = mesh.indices;
  const triCount = Math.floor(idx.length / 3);
  if (!triCount) return false;
  const m = part.matrix;
  const { nx, ny, nz, cell } = g;
  const step = Math.max(1, Math.ceil(triCount / MAX_TRIANGLES));
  // the vertices in the box's cell units
  const vc = mesh.vertexCount || Math.floor(pos.length / 3);
  const cv = new Float32Array(vc * 3);
  for (let v = 0; v < vc; v++) {
    const x = pos[v * 3];
    const y = pos[v * 3 + 1];
    const z = pos[v * 3 + 2];
    cv[v * 3] = (m[0] * x + m[4] * y + m[8] * z + m[12] - g.lo[0]) / cell;
    cv[v * 3 + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13] - g.lo[1]) / cell;
    cv[v * 3 + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14] - g.lo[2]) / cell;
  }
  let any = false;
  const mark = (x: number, y: number, z: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const k = Math.floor(z);
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return;
    marks[i + nx * (j + ny * k)] = 1;
    any = true;
  };
  const HALF = 0.5;
  const tri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void => {
    // wholly outside the box: nothing to mark
    if ((ax < 0 && bx < 0 && cx < 0) || (ax >= nx && bx >= nx && cx >= nx)) return;
    if ((ay < 0 && by < 0 && cy < 0) || (ay >= ny && by >= ny && cy >= ny)) return;
    if ((az < 0 && bz < 0 && cz < 0) || (az >= nz && bz >= nz && cz >= nz)) return;
    const ab = Math.max(Math.abs(bx - ax), Math.abs(by - ay), Math.abs(bz - az));
    const bc = Math.max(Math.abs(cx - bx), Math.abs(cy - by), Math.abs(cz - bz));
    const ca = Math.max(Math.abs(ax - cx), Math.abs(ay - cy), Math.abs(az - cz));
    if (Math.max(ab, bc, ca) <= HALF) {
      mark(ax, ay, az);
      mark(bx, by, bz);
      mark(cx, cy, cz);
      mark((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3);
      return;
    }
    const abx = (ax + bx) / 2, aby = (ay + by) / 2, abz = (az + bz) / 2;
    const bcx = (bx + cx) / 2, bcy = (by + cy) / 2, bcz = (bz + cz) / 2;
    const cax = (cx + ax) / 2, cay = (cy + ay) / 2, caz = (cz + az) / 2;
    tri(ax, ay, az, abx, aby, abz, cax, cay, caz);
    tri(abx, aby, abz, bx, by, bz, bcx, bcy, bcz);
    tri(cax, cay, caz, bcx, bcy, bcz, cx, cy, cz);
    tri(abx, aby, abz, bcx, bcy, bcz, cax, cay, caz);
  };
  for (let t = 0; t < triCount; t += step) {
    const a = idx[t * 3] * 3;
    const b = idx[t * 3 + 1] * 3;
    const c = idx[t * 3 + 2] * 3;
    if (!(a + 2 < cv.length && b + 2 < cv.length && c + 2 < cv.length)) continue;
    tri(cv[a], cv[a + 1], cv[a + 2], cv[b], cv[b + 1], cv[b + 2], cv[c], cv[c + 1], cv[c + 2]);
  }
  return any;
}

/** The solid cells of one model in the gas box (1 = solid), or null when it touches none. Kept per model value and box. */
export function solidGrid(model: ModelValue, geo: Box): Float32Array | null {
  let m = memo.get(model);
  if (!m) memo.set(model, (m = new Map()));
  const key = boxKey(geo);
  if (m.has(key)) return m.get(key)!;
  const { nx, ny, nz } = geo;
  const cells = nx * ny * nz;
  const marks = new Uint8Array(cells);
  let any = false;
  for (const part of model.parts) if (usable(part) && markPart(part, geo, marks)) any = true;
  let out: Float32Array | null = null;
  if (any) {
    // the air outside: flood from every unmarked cell on a face of the box, through unmarked cells
    const air = new Uint8Array(cells);
    const stack: number[] = [];
    const seed = (i: number, j: number, k: number) => {
      const id = i + nx * (j + ny * k);
      if (!marks[id] && !air[id]) {
        air[id] = 1;
        stack.push(id);
      }
    };
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) { seed(0, j, k); seed(nx - 1, j, k); }
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { seed(i, 0, k); seed(i, ny - 1, k); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { seed(i, j, 0); seed(i, j, nz - 1); }
    while (stack.length) {
      const id = stack.pop()!;
      const i = id % nx;
      const j = Math.floor(id / nx) % ny;
      const k = Math.floor(id / (nx * ny));
      if (i > 0) seed(i - 1, j, k);
      if (i < nx - 1) seed(i + 1, j, k);
      if (j > 0) seed(i, j - 1, k);
      if (j < ny - 1) seed(i, j + 1, k);
      if (k > 0) seed(i, j, k - 1);
      if (k < nz - 1) seed(i, j, k + 1);
    }
    out = new Float32Array(cells);
    for (let c = 0; c < cells; c++) out[c] = air[c] ? 0 : 1;
  }
  if (m.size > 4) m.clear();
  m.set(key, out);
  return out;
}

/** The solid cells of several models together (null when none touches the box). A single model returns its kept grid itself. */
export function solidGridOf(models: (ModelValue | null | undefined)[], geo: Box): Float32Array | null {
  const grids: Float32Array[] = [];
  for (const mv of models) {
    if (!mv || !Array.isArray(mv.parts)) continue;
    const g = solidGrid(mv, geo);
    if (g) grids.push(g);
  }
  if (!grids.length) return null;
  if (grids.length === 1) return grids[0];
  const cells = grids[0].length;
  const key = grids;
  const hit = merged.get(grids[0]);
  if (hit && hit.parts.length === grids.length && hit.parts.every((g, i) => g === key[i])) return hit.out;
  const out = new Float32Array(cells);
  for (const g of grids) for (let c = 0; c < cells; c++) if (g[c] > 0) out[c] = 1;
  merged.set(grids[0], { parts: grids, out });
  return out;
}
const merged = new WeakMap<Float32Array, { parts: Float32Array[]; out: Float32Array }>();

/** The `things` input of a gas node this frame: undefined when nothing solid is wired (the spec then has no solid cells), else the cells. */
export function liveSolid(input: unknown, geo: Box): Float32Array | null | undefined {
  const things = ([] as (ModelValue | null)[]).concat((input as ModelValue | ModelValue[] | null | undefined) ?? []);
  return things.some((m) => !!m) ? solidGridOf(things, geo) : undefined;
}

/** The same for a "Cache simulation" job: pulls `things` frame by frame. Undefined when nothing is wired. */
export async function jobSolid(job: ProcessCtx, geo: Box): Promise<((frame: number) => Promise<Float32Array | null>) | undefined> {
  const modelsAt = async (frame: number): Promise<(ModelValue | null)[]> => {
    const models: (ModelValue | null)[] = [];
    for (let w = 0; w < MAX_THING_WIRES; w++) {
      const pl = await job.pull('things', { frame, wire: w, quality: 'final' });
      try {
        models.push(pl.value as ModelValue | null);
      } finally {
        pl.release();
      }
    }
    return models;
  };
  if (!(await modelsAt(0)).some((m) => !!m)) return undefined;
  return async (frame) => solidGridOf(await modelsAt(frame), geo);
}
