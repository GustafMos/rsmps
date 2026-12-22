/**
 * Rest model of the Detailed (neural) cloth solver: everything the energies and the network need that never changes while a run goes on.
 * Pure TypeScript, no GPU. Built from the same grid and triangles `Cloth` uses (lib/cloth/solver.ts), flat in the x-y plane.
 * Ported from the layout of NeDO's `nedo/model.py` (Apache-2.0): rest edges, in-plane frame `DmInv`, areas, masses, hinges and bend weights.
 *
 * Vertex (i, j) = j * nx + i, row 0 on top (as `Cloth`). Triangles are `Cloth.tris`: (a, b, c) and (b, e, c) per cell.
 */
import type { ClothSettings, V3 } from '../types';

/** NeDO's material numbers (see the mapping table in the design, section 4). */
export interface NeuralMaterial {
  /** kg per square metre. Trained range 0.1 to 1. */
  density: number;
  /** Membrane shear stiffness `mu` (N/m). Trained 5 to 25. */
  triKe: number;
  /** Area stiffness; `bulk = triKa + triKe`. Trained 10 to 50. */
  triKa: number;
  /** Bend stiffness per rest length of the hinge. Trained 1e-6 to 5e-3. */
  edgeKe: number;
  /** Trained 0.1 to 1.5. */
  friction: number;
  /** B1 strain limit: stiffness (N/m) of the wall past `STRAIN_ONSET` stretch; 0 or absent = none. */
  strainK?: number;
}

/** NeDO defaults. */
export const NEDO_DEFAULT_MATERIAL: NeuralMaterial = { density: 0.2, triKe: 10, triKa: 20, edgeKe: 1e-3, friction: 0.6 };

/** The four fabrics, as NeDO numbers (design section 4, to be tuned at the look gate). `edgeKe` here is NeDO's; see `NEURAL_BEND_SCALE`. */
export const NEURAL_FABRICS = {
  silk: { density: 0.1, triKe: 5, triKa: 10, edgeKe: 1e-5 },
  cotton: { density: 0.18, triKe: 10, triKa: 20, edgeKe: 1e-3 },
  canvas: { density: 0.4, triKe: 20, triKa: 40, edgeKe: 3e-3 },
  heavy: { density: 0.9, triKe: 25, triKa: 50, edgeKe: 5e-3 },
} as const;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * B1: membrane stiffness is this many times NeDO's trained numbers, for every fabric. NeDO's values are for garments under gravity; our wind
 * pulls on a flag with tens of newtons, and at the trained stiffness the cloth stretched like rubber (up to 73 %). Outside the trained range, but
 * stable (measured). Changing it changes the cloth, so it is part of `NEURAL_MODEL_SUFFIX`.
 */
export const NEURAL_MEMBRANE_SCALE = 10;
/**
 * B2: bend stiffness is this many times NeDO's trained `edgeKe`, per fabric. NeDO's are garment values for fine meshes; on our coarse grids the
 * cloth then creased at one-cell size and pushed through itself. Picked on the gate scenes at the Phone grid (`scripts/nedo/measure.mjs`:
 * folds past 45 degrees, sharpest fold, stretch, self-crossings). x100 gave a few less sharp folds but looked like stiff paper in the clips.
 * Silk takes more because its own value is 100x below cotton's.
 */
export const NEURAL_BEND_SCALE = { silk: 300, cotton: 30, canvas: 30, heavy: 30 } as const;
/** B1: stiffness (N/m) of the wall that stops stretch beyond `STRAIN_ONSET` (3 %). */
export const NEURAL_STRAIN_LIMIT_K = 1500;
/** Added to the model id in the cloth signature: caches made with other numbers go stale. */
export const NEURAL_MODEL_SUFFIX = '+b2-stiff10-bend-limit1500';

/** Material for a weight in kg/m2: stiffnesses interpolated between the fabric rows (clamped to the trained range), membrane x `NEURAL_MEMBRANE_SCALE`, bend x `NEURAL_BEND_SCALE` (`bendScale` overrides the table: tuning). */
export function neuralMaterialFor(density: number, friction = NEDO_DEFAULT_MATERIAL.friction, bendScale?: number): NeuralMaterial {
  const names = ['silk', 'cotton', 'canvas', 'heavy'] as const;
  const rows = names.map((name) => NEURAL_FABRICS[name]);
  const bend = (i: number) => rows[i].edgeKe * (bendScale ?? NEURAL_BEND_SCALE[names[i]]);
  const d = clamp(Number.isFinite(density) ? density : 0.2, rows[0].density, rows[3].density);
  let k = 0;
  while (k < 2 && d > rows[k + 1].density) k++;
  const a = rows[k], b = rows[k + 1];
  const t = (d - a.density) / (b.density - a.density);
  return {
    density: d,
    triKe: lerp(a.triKe, b.triKe, t) * NEURAL_MEMBRANE_SCALE,
    triKa: lerp(a.triKa, b.triKa, t) * NEURAL_MEMBRANE_SCALE,
    edgeKe: lerp(bend(k), bend(k + 1), t),
    friction: clamp(Number.isFinite(friction) ? friction : 0.6, 0.1, 1.5),
    strainK: NEURAL_STRAIN_LIMIT_K,
  };
}

/**
 * Small steps per project frame at 30 fps, by quality (`High` keeps NeDO's trained dt of 1/300 s). Phone takes more than Normal: with 3 the step
 * was 3x the trained one and the cloth stayed crumpled; 7 passes the gate numbers at the Phone grid (scripts/nedo/measure.mjs). Normal is not yet measured.
 */
export const NEURAL_SUBSTEPS_AT_30: Record<'phone' | 'normal' | 'high', number> = { phone: 7, normal: 5, high: 10 };
const SUBSTEPS_MIN: Record<'phone' | 'normal' | 'high', number> = { phone: 4, normal: 3, high: 5 };

/** Small steps per project frame and their length for a quality (default `high`, the trained `dt` of about 1/300 s). Scales with the frame rate. */
export function neuralSubsteps(fps: number, quality: 'phone' | 'normal' | 'high' = 'high'): { substeps: number; dt: number } {
  const f = Math.max(1, Number.isFinite(fps) ? fps : 30);
  const q = NEURAL_SUBSTEPS_AT_30[quality] ? quality : 'high';
  const substeps = clamp(Math.round((NEURAL_SUBSTEPS_AT_30[q] * 30) / f), SUBSTEPS_MIN[q], 13);
  return { substeps, dt: 1 / (f * substeps) };
}

export interface NeuralModel {
  /** Vertices, triangles, edges, hinges. */
  readonly count: number;
  readonly nx: number;
  readonly ny: number;
  readonly material: NeuralMaterial;
  /** `bulk = triKa + triKe` and the slope of the linear extension below det 1e-20 (NeDO `_stretching_coefficients`). */
  readonly bulk: number;
  readonly slope: number;
  readonly substeps: number;
  readonly dt: number;
  /** Rest positions, 3 per vertex (flat sheet in the x-y plane, y up, row 0 on top). */
  readonly rest: Float64Array;
  /** 3 vertex ids per triangle. */
  readonly faces: Uint32Array;
  /** Unique edges, 2 vertex ids each (smaller first), sorted. */
  readonly edges: Uint32Array;
  readonly restEdgeLength: Float64Array;
  /** Per hinge (interior edge): [opposite0, opposite1, edge0, edge1]. */
  readonly hinges: Uint32Array;
  /** `edgeKe * rest length of the shared edge`, per hinge. */
  readonly bendWeight: Float64Array;
  /** Per triangle the inverse of the 2x2 `Dm`, row-major (4 numbers: d00 d01 d10 d11). */
  readonly dmInv: Float64Array;
  readonly area: Float64Array;
  /** `density * (sum of incident areas) / 3`. */
  readonly mass: Float64Array;
  /** 1 = pinned (the gradient of a pinned vertex is zero). */
  readonly pinned: Uint8Array;
  /** Gravity as a vector (m/s2). */
  readonly gravity: V3;
  /** Body contact radius (the cloth thickness) and stiffness; self contact radius is min(thickness, 0.25 * shortest rest edge). */
  readonly bodyRadius: number;
  readonly bodyStiffness: number;
  readonly selfRadius: number;
  readonly damping: number;
  /** CSR of the mesh neighbours of each vertex, always including the vertex itself first: `nbrStart` has count + 1 entries. */
  readonly nbrStart: Uint32Array;
  readonly nbrIdx: Uint32Array;
  /** CSR of the triangles (`triStart`/`triIdx`) and hinges (`hingeStart`/`hingeIdx`) touching each vertex. */
  readonly triStart: Uint32Array;
  readonly triIdx: Uint32Array;
  readonly hingeStart: Uint32Array;
  readonly hingeIdx: Uint32Array;
  /** Grid coordinates (i across, j down) of each vertex. */
  readonly gridI: Uint16Array;
  readonly gridJ: Uint16Array;
}

function csr(n: number, pairs: ArrayLike<number>, width: number, self = false): { start: Uint32Array; idx: Uint32Array } {
  // pairs: entries [owner, item] repeated (width = 2)
  void width;
  const counts = new Uint32Array(n + 1);
  for (let k = 0; k < pairs.length; k += 2) counts[pairs[k] + 1]++;
  if (self) for (let v = 0; v < n; v++) counts[v + 1]++;
  for (let v = 0; v < n; v++) counts[v + 1] += counts[v];
  const start = counts.slice();
  const idx = new Uint32Array(start[n]);
  const fill = start.slice(0, n);
  if (self) for (let v = 0; v < n; v++) idx[fill[v]++] = v;
  for (let k = 0; k < pairs.length; k += 2) idx[fill[pairs[k]]++] = pairs[k + 1];
  return { start, idx };
}

/**
 * Build the rest model from cloth settings. `material` defaults to `neuralMaterialFor(settings.density, settings.friction)`.
 * Rest lengths come from `width` / `height`, never from a start pose.
 */
export function buildNeuralModel(settings: ClothSettings, material?: NeuralMaterial): NeuralModel {
  const nx = Math.max(2, Math.round(settings.nx)), ny = Math.max(2, Math.round(settings.ny));
  const n = nx * ny;
  const mat = material ?? neuralMaterialFor(settings.density, settings.friction);
  const rest = new Float64Array(n * 3);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3;
      rest[k] = (i / (nx - 1)) * settings.width;
      rest[k + 1] = settings.height - (j / (ny - 1)) * settings.height;
      rest[k + 2] = 0;
    }
  }
  const faces: number[] = [];
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, e = c + 1;
      faces.push(a, b, c, b, e, c); // the same triangles as Cloth.tris
    }
  }
  const nf = faces.length / 3;
  const F = Uint32Array.from(faces);

  const area = new Float64Array(nf);
  const dmInv = new Float64Array(nf * 4);
  const vertexArea = new Float64Array(n);
  for (let f = 0; f < nf; f++) {
    const i = F[f * 3] * 3, j = F[f * 3 + 1] * 3, k = F[f * 3 + 2] * 3;
    const e1 = [rest[j] - rest[i], rest[j + 1] - rest[i + 1], rest[j + 2] - rest[i + 2]];
    const e2 = [rest[k] - rest[i], rest[k + 1] - rest[i + 1], rest[k + 2] - rest[i + 2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    const cl = Math.hypot(cx, cy, cz);
    area[f] = 0.5 * cl;
    // in-plane frame: b0 = e1/|e1|, b1 = (normal x b0), as nedo/model.py
    const l1 = Math.hypot(e1[0], e1[1], e1[2]);
    const b0 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
    const nn = [cx / cl, cy / cl, cz / cl];
    let b1 = [nn[1] * b0[2] - nn[2] * b0[1], nn[2] * b0[0] - nn[0] * b0[2], nn[0] * b0[1] - nn[1] * b0[0]];
    const l2 = Math.hypot(b1[0], b1[1], b1[2]);
    b1 = [b1[0] / l2, b1[1] / l2, b1[2] / l2];
    // Dm = [b0; b1] @ [e1 e2]  (rows: frame axes; columns: the two edges)
    const d00 = b0[0] * e1[0] + b0[1] * e1[1] + b0[2] * e1[2];
    const d01 = b0[0] * e2[0] + b0[1] * e2[1] + b0[2] * e2[2];
    const d10 = b1[0] * e1[0] + b1[1] * e1[1] + b1[2] * e1[2];
    const d11 = b1[0] * e2[0] + b1[1] * e2[1] + b1[2] * e2[2];
    const det = d00 * d11 - d01 * d10;
    dmInv[f * 4] = d11 / det;
    dmInv[f * 4 + 1] = -d01 / det;
    dmInv[f * 4 + 2] = -d10 / det;
    dmInv[f * 4 + 3] = d00 / det;
    for (let c = 0; c < 3; c++) vertexArea[F[f * 3 + c]] += area[f] / 3;
  }
  const mass = new Float64Array(n);
  for (let v = 0; v < n; v++) mass[v] = vertexArea[v] * mat.density;

  // edges and hinges (sorted by key, like mesh_topology)
  const edgeMap = new Map<number, number[]>(); // key -> face ids
  for (let f = 0; f < nf; f++) {
    for (let c = 0; c < 3; c++) {
      const p = F[f * 3 + c], q = F[f * 3 + ((c + 1) % 3)];
      const key = Math.min(p, q) * n + Math.max(p, q);
      const l = edgeMap.get(key);
      if (l) l.push(f); else edgeMap.set(key, [f]);
    }
  }
  const keys = [...edgeMap.keys()].sort((a, b) => a - b);
  const edges = new Uint32Array(keys.length * 2);
  const restEdgeLength = new Float64Array(keys.length);
  const hinges: number[] = [];
  const bendW: number[] = [];
  keys.forEach((key, e) => {
    const u = Math.floor(key / n), v = key % n;
    edges[e * 2] = u;
    edges[e * 2 + 1] = v;
    const len = Math.hypot(rest[u * 3] - rest[v * 3], rest[u * 3 + 1] - rest[v * 3 + 1], rest[u * 3 + 2] - rest[v * 3 + 2]);
    restEdgeLength[e] = len;
    const fs = edgeMap.get(key)!;
    if (fs.length === 2) {
      const opp = fs.map((f) => {
        for (let c = 0; c < 3; c++) {
          const w = F[f * 3 + c];
          if (w !== u && w !== v) return w;
        }
        return -1;
      });
      hinges.push(opp[0], opp[1], u, v);
      bendW.push(mat.edgeKe * len);
    }
  });

  const pinned = new Uint8Array(n);
  for (const p of settings.pins) if (p >= 0 && p < n) pinned[p] = 1;

  // neighbours (both directions, plus self first)
  const nbrPairs: number[] = [];
  for (let e = 0; e < edges.length; e += 2) nbrPairs.push(edges[e], edges[e + 1], edges[e + 1], edges[e]);
  const nbr = csr(n, nbrPairs, 2, true);
  const triPairs: number[] = [];
  for (let f = 0; f < nf; f++) for (let c = 0; c < 3; c++) triPairs.push(F[f * 3 + c], f);
  const tri = csr(n, triPairs, 2);
  const hingePairs: number[] = [];
  for (let h = 0; h < hinges.length / 4; h++) for (let c = 0; c < 4; c++) hingePairs.push(hinges[h * 4 + c], h);
  const hg = csr(n, hingePairs, 2);

  const gridI = new Uint16Array(n), gridJ = new Uint16Array(n);
  for (let v = 0; v < n; v++) {
    gridI[v] = v % nx;
    gridJ[v] = Math.floor(v / nx);
  }
  let shortest = Infinity;
  for (const l of restEdgeLength) shortest = Math.min(shortest, l);
  const { substeps, dt } = settings.neural?.substeps ? { substeps: settings.neural.substeps, dt: 1 / (Math.max(1, settings.fps) * settings.neural.substeps) } : neuralSubsteps(settings.fps);
  return {
    count: n, nx, ny, material: mat,
    bulk: mat.triKa + mat.triKe,
    slope: ((mat.triKa + mat.triKe) * (1e-10 - 1) - mat.triKe) / 2e-10,
    substeps, dt, rest, faces: F, edges, restEdgeLength,
    hinges: Uint32Array.from(hinges), bendWeight: Float64Array.from(bendW), dmInv, area, mass, pinned,
    gravity: settings.gravity,
    bodyRadius: Math.max(1e-4, settings.thickness), bodyStiffness: 1000,
    selfRadius: Math.min(Math.max(1e-4, settings.thickness), 0.25 * shortest),
    damping: Math.max(0, settings.damping),
    nbrStart: nbr.start, nbrIdx: nbr.idx,
    triStart: tri.start, triIdx: tri.idx, hingeStart: hg.start, hingeIdx: hg.idx,
    gridI, gridJ,
  };
}
